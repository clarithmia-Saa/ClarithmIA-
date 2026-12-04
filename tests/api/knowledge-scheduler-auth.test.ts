import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { requireKnowledgeSchedulerAuth } from '../../server/lib/knowledge-scheduler-auth.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function base64url(value: Uint8Array | string): string {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function signedToken(overrides: Record<string, unknown> = {}) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = base64url(JSON.stringify({
    iss: 'https://token.actions.githubusercontent.com',
    aud: 'clarithmia-knowledge-scheduler',
    exp: now + 300,
    nbf: now - 5,
    iat: now,
    repository: 'clarithmia-Saa/ClarithmIA-',
    repository_owner: 'clarithmia-Saa',
    ref: 'refs/heads/main',
    workflow_ref: 'clarithmia-Saa/ClarithmIA-/.github/workflows/knowledge-scheduler.yml@refs/heads/main',
    event_name: 'workflow_dispatch',
    ...overrides,
  }));
  const content = header + '.' + payload;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(content)));
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'test-key', alg: 'RS256', use: 'sig' }] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  })) as typeof fetch;
  return content + '.' + base64url(signature);
}

describe('Knowledge scheduler GitHub OIDC authentication', () => {
  it('accepts a correctly signed token from the pinned workflow', async () => {
    const token = await signedToken();
    await assert.doesNotReject(() => requireKnowledgeSchedulerAuth(new Request('https://api.test/api/knowledge/ingest', {
      method: 'POST', headers: { authorization: 'Bearer ' + token },
    })));
  });

  it('rejects tokens from other repositories, branches, workflows, and events', async () => {
    for (const override of [
      { repository: 'attacker/other' },
      { ref: 'refs/heads/test/vercel-multitenant' },
      { workflow_ref: 'attacker/other/.github/workflows/knowledge-scheduler.yml@refs/heads/main' },
      { event_name: 'pull_request' },
      { aud: 'another-service' },
    ]) {
      const token = await signedToken(override);
      await assert.rejects(() => requireKnowledgeSchedulerAuth(new Request('https://api.test/api/knowledge/ingest', {
        method: 'POST', headers: { authorization: 'Bearer ' + token },
      })), (error: any) => error.status === 401);
    }
  });

  it('rejects a token with an invalid signature', async () => {
    const token = await signedToken();
    const parts = token.split('.');
    parts[2] = base64url(new Uint8Array(256));
    await assert.rejects(() => requireKnowledgeSchedulerAuth(new Request('https://api.test/api/knowledge/ingest', {
      method: 'POST', headers: { authorization: 'Bearer ' + parts.join('.') },
    })), (error: any) => error.status === 401);
  });

  it('rejects a missing bearer token without bypassing authentication', async () => {
    await assert.rejects(() => requireKnowledgeSchedulerAuth(new Request('https://api.test/api/knowledge/ingest', {
      method: 'POST',
    })), (error: any) => error.status === 500 || error.status === 401);
  });
});
