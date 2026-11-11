import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import webhookVerify from '../../server/functions/webhooks-verify.ts';
import webhookIncoming from '../../server/functions/webhooks-incoming.ts';
import { decryptIntegrationSecret, encryptIntegrationSecret } from '../../server/lib/integration-crypto.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';
import { getIntegrationSecret } from '../../server/lib/integrations.ts';

const ORG = 'org_webhook_a';
const ID = '123e4567-e89b-42d3-a456-426614174001';
const SECRET = 'tenant-webhook-secret-123456';
let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({
    ...BASE_ENV,
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    INTEGRATION_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    INTEGRATION_ENCRYPTION_KEY_VERSION: '1',
  });
});
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

async function setup(signingSecret?: string) {
  const context = { organizationId: ORG, integrationId: ID, secretType: 'webhook_secret' };
  const encrypted = await encryptIntegrationSecret(SECRET, context);
  assert.equal(await decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, context), SECRET);
  const signing = signingSecret ? await encryptIntegrationSecret(signingSecret, { organizationId: ORG, integrationId: ID, secretType: 'webhook_signing_secret' }) : null;
  const mock = mockFetch((url, init) => {
    if (url.pathname === '/rest/v1/organization_integrations') {
      return jsonResponse([{
        id: ID, organization_id: ORG, provider: 'webhook', display_name: 'Inbound',
        status: 'connected', external_account_id: null, config: {}, last_sync_at: null,
        created_at: '', updated_at: '',
      }]);
    }
    if (url.pathname === '/rest/v1/integration_secrets') {
      if (url.searchParams.get('secret_type') === 'eq.webhook_secret') {
        return jsonResponse([{ encrypted_value: encrypted.ciphertext, key_version: encrypted.keyVersion }]);
      }
      if (url.searchParams.get('secret_type') === 'eq.webhook_signing_secret' && signing) {
        return jsonResponse([{ encrypted_value: signing.ciphertext, key_version: signing.keyVersion }]);
      }
      return jsonResponse([]);
    }
    if (url.pathname === '/rest/v1/feedback' && init.method === 'POST') return new Response(null, { status: 201 });
    return jsonResponse([], 404);
  });
  restoreFetch = mock.restore;
  return { mock, encrypted };
}

describe('Tenant-scoped webhook verification', () => {
  it('rejects missing integration identity and credentials', async () => {
    const response = await webhookVerify(new Request('https://app.test/api/webhooks/verify', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    }));
    assert.equal(response.status, 401);
  });

  it('accepts a token only when its integration UUID resolves to the encrypted tenant secret', async () => {
    await setup();
    assert.equal(await getIntegrationSecret(ORG, ID, 'webhook_secret'), SECRET);
    const response = await webhookVerify(new Request(`https://app.test/api/webhooks/verify?integration_id=${ID}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET },
      body: '{}',
    }));
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.verified, true);
    assert.equal(result.integrationId, ID);
    assert.equal(result.endpoint, `/api/webhooks/incoming?integration_id=${ID}`);
  });

  it('rejects a token belonging to a different tenant integration', async () => {
    await setup();
    const response = await webhookVerify(new Request(`https://app.test/api/webhooks/verify?integration_id=${ID}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-token': 'another-tenant-secret' },
      body: '{}',
    }));
    assert.equal(response.status, 401);
  });
});



  it('rejects oversized verification payloads before buffering the full body', async () => {
    const restore = setEnv({ WEBHOOK_MAX_BODY_BYTES: '1024' });
    try {
      await setup();
      const response = await webhookVerify(new Request(`https://app.test/api/webhooks/verify?integration_id=${ID}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET },
        body: 'x'.repeat(2048),
      }));
      assert.equal(response.status, 413);
      const result = await response.json() as any;
      assert.equal(result.error.code, 'PAYLOAD_TOO_LARGE');
    } finally {
      restore();
    }
  });

describe('Tenant-scoped incoming webhooks', () => {
  it('rejects requests without a valid integration identity and token', async () => {
    const missing = await webhookIncoming(new Request('https://app.test/api/webhooks/incoming', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET }, body: JSON.stringify({ text: 'valid feedback' }),
    }));
    assert.equal(missing.status, 401);
    await setup();
    const wrong = await webhookIncoming(new Request(`https://app.test/api/webhooks/incoming?integration_id=${ID}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-token': 'wrong-token' }, body: JSON.stringify({ text: 'valid feedback' }),
    }));
    assert.equal(wrong.status, 401);
  });

  it('persists accepted feedback only to the organization resolved from the integration record', async () => {
    const { mock } = await setup();
    const response = await webhookIncoming(new Request(`https://app.test/api/webhooks/incoming?integration_id=${ID}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET, 'x-organization-id': 'org_attacker' },
      body: JSON.stringify({ id: 'feedback-1', text: 'The product works very well, thank you' }),
    }));
    assert.equal(response.status, 200);
    const result = await response.json() as any;
    assert.equal(result.persistedTo, 'supabase');
    const feedbackCall = mock.calls.find(call => call.url.includes('/rest/v1/feedback'));
    assert.ok(feedbackCall);
    const row = JSON.parse(feedbackCall.body ?? '[]')[0];
    assert.equal(row.organization_id, ORG);
    assert.notEqual(row.organization_id, 'org_attacker');
  });

  it('requires a valid per-integration HMAC when a signing secret is configured', async () => {
    const signingSecret = 'tenant-signing-secret-987654';
    await setup(signingSecret);
    const payload = JSON.stringify({ text: 'Good quality and fast delivery' });
    const missing = await webhookIncoming(new Request(`https://app.test/api/webhooks/incoming?integration_id=${ID}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET }, body: payload,
    }));
    assert.equal(missing.status, 401);
    const { hmacSha256Hex } = await import('../../server/lib/auth.ts');
    const signature = await hmacSha256Hex(signingSecret, payload);
    const valid = await webhookIncoming(new Request(`https://app.test/api/webhooks/incoming?integration_id=${ID}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-webhook-token': SECRET, 'x-signature': `sha256=${signature}` }, body: payload,
    }));
    assert.equal(valid.status, 200);
  });
});
