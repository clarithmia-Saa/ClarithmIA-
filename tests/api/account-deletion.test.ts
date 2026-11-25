import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import accountDeletion from '../../server/functions/account-deletion.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};
const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.signature';
const userId = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  restoreEnv = setEnv({
    ...BASE_ENV,
    SUPABASE_URL: 'https://mock.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret',
  });
});
afterEach(() => { restoreFetch(); restoreFetch = () => {}; restoreEnv(); });

describe('Permanent account deletion endpoint', () => {
  it('requires an authenticated session and explicit confirmation', async () => {
    const noSession = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'EXCLUIR' }),
    }));
    assert.equal(noSession.status, 401);

    const noConfirmation = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'DELETE' }),
    }));
    assert.equal(noConfirmation.status, 400);
  });

  it('rejects malformed Workspace deletion selections before contacting Supabase', async () => {
    const response = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'EXCLUIR', deleteWorkspaceIds: ['bad', 'bad'] }),
    }));
    assert.equal(response.status, 400);
  });

  it('rejects an incorrect current password without changing account data', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId, email: 'user@example.test' });
      if (url.pathname === '/auth/v1/token') return jsonResponse({ msg: 'Invalid login credentials' }, 400);
      throw new Error('Unexpected destructive request: ' + url.pathname);
    });
    restoreFetch = mock.restore;
    const response = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password', confirmation: 'EXCLUIR' }),
    }));
    assert.equal(response.status, 401);
    assert.equal(mock.calls.length, 2);
  });

  it('does not bypass MFA when password sign-in returns a challenge without a session', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId, email: 'user@example.test' });
      if (url.pathname === '/auth/v1/token') return jsonResponse({ user: { id: userId }, mfa: { factor_id: 'factor-1' } });
      throw new Error('Unexpected destructive request: ' + url.pathname);
    });
    restoreFetch = mock.restore;
    const response = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'EXCLUIR' }),
    }));
    assert.equal(response.status, 401);
    assert.equal(mock.calls.length, 2);
  });

  it('blocks the last Workspace administrator before revoking sessions or removing memberships', async () => {
    const mock = mockFetch((url) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId, email: 'user@example.test' });
      if (url.pathname === '/auth/v1/token') return jsonResponse({ user: { id: userId }, access_token: 'reauth-token' });
      if (url.pathname === '/rest/v1/rpc/check_account_deletion') {
        return jsonResponse({ ok: false, code: 'WORKSPACE_ADMIN_TRANSFER_REQUIRED', organizations: [{ organization_name: 'Workspace A' }] });
      }
      throw new Error('Unexpected destructive request: ' + url.pathname);
    });
    restoreFetch = mock.restore;
    const response = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'EXCLUIR' }),
    }));
    assert.equal(response.status, 409);
    const body = await response.json() as { error?: { code?: string } };
    assert.equal(body.error?.code, 'WORKSPACE_ADMIN_TRANSFER_REQUIRED');
    assert.equal(mock.calls.length, 3);
  });

  it('revokes sessions, prepares personal data cleanup, and deletes only the authenticated Auth user', async () => {
    const mock = mockFetch((url, init) => {
      if (url.pathname === '/auth/v1/user') return jsonResponse({ id: userId, email: 'user@example.test' });
      if (url.pathname === '/auth/v1/token') return jsonResponse({ user: { id: userId }, access_token: 'reauth-token' });
      if (url.pathname === '/rest/v1/rpc/check_account_deletion') {\n        const payload = JSON.parse(String(init.body));\n        assert.deepEqual(payload.p_delete_workspace_ids, ['workspace-1']);\n        return jsonResponse({ ok: true });\n      }
      if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 });
      if (url.pathname === '/rest/v1/rpc/prepare_account_deletion') {\n        const payload = JSON.parse(String(init.body));\n        assert.deepEqual(payload.p_delete_workspace_ids, ['workspace-1']);\n        return jsonResponse({ ok: true, removed: {}, deleted_workspaces: 1 });\n      }
      if (url.pathname === '/auth/v1/admin/users/' + userId) {
        assert.equal(init.method, 'DELETE');
        assert.equal(new Headers(init.headers).get('authorization'), 'Bearer service-role-secret');
        return new Response(null, { status: 204 });
      }
      throw new Error('Unexpected request: ' + url.pathname);
    });
    restoreFetch = mock.restore;
    const response = await accountDeletion(new Request('https://app.test/api/account/delete', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'current-password', confirmation: 'EXCLUIR', deleteWorkspaceIds: ['workspace-1'] }),
    }));
    assert.equal(response.status, 200);
    const body = await response.json() as { deleted?: boolean; preservedOrganizationData?: boolean; preservedOtherWorkspaceData?: boolean; deletedWorkspaceCount?: number };
    assert.equal(body.deleted, true);
    assert.equal(body.preservedOrganizationData, false);\n    assert.equal(body.preservedOtherWorkspaceData, true);\n    assert.equal(body.deletedWorkspaceCount, 1);
    assert.deepEqual(mock.calls.map(call => new URL(call.url).pathname), [
      '/auth/v1/user',
      '/auth/v1/token',
      '/rest/v1/rpc/check_account_deletion',
      '/auth/v1/logout',
      '/rest/v1/rpc/prepare_account_deletion',
      '/auth/v1/admin/users/' + userId,
    ]);
  });
});
