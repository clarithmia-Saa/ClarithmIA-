import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import webhookVerify from '../../server/functions/webhooks-verify.ts';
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

async function setup() {
  const context = { organizationId: ORG, integrationId: ID, secretType: 'webhook_secret' };
  const encrypted = await encryptIntegrationSecret(SECRET, context);
  assert.equal(await decryptIntegrationSecret(encrypted.ciphertext, encrypted.keyVersion, context), SECRET);
  const mock = mockFetch((url) => {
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
      return jsonResponse([]);
    }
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
