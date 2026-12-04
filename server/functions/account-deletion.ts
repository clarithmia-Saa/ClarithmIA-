import { AppError, badRequest, configError, unauthorized } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { optionalEnv } from '../lib/env.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json();
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

export default createHandler({
  name: 'account.delete',
  methods: ['POST'],
  auth: 'none',
  async handle({ req, log }) {
    const authorization = req.headers.get('authorization')?.trim() ?? '';
    const token = /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim();
    if (!token || token.split('.').length !== 3) throw unauthorized('A valid account session is required.');

    let body: unknown;
    try { body = await req.json(); } catch { throw badRequest('INVALID_JSON', 'Request body must be valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('INVALID_BODY', 'Request body must be a JSON object.');
    const input = body as Record<string, unknown>;
    if (typeof input.password !== 'string' || input.password.length < 1 || input.password.length > 1024) {
      throw badRequest('PASSWORD_REQUIRED', 'Enter your current password to confirm account deletion.');
    }
    if (input.confirmation !== 'EXCLUIR') {
      throw badRequest('CONFIRMATION_REQUIRED', 'Type EXCLUIR to confirm permanent account deletion.');
    }
    const deleteWorkspaceIds = input.deleteWorkspaceIds === undefined ? [] : input.deleteWorkspaceIds;
    if (!Array.isArray(deleteWorkspaceIds) || deleteWorkspaceIds.length > 50 ||
        deleteWorkspaceIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 128) ||
        new Set(deleteWorkspaceIds).size !== deleteWorkspaceIds.length) {
      throw badRequest('INVALID_WORKSPACE_SELECTION', 'Workspace deletion selection is invalid.');
    }

    const supabaseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const anonKey = optionalEnv('SUPABASE_ANON_KEY') ?? optionalEnv('VITE_SUPABASE_ANON_KEY');
    const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl) throw configError('SUPABASE_URL');
    if (!anonKey) throw configError('SUPABASE_ANON_KEY');
    if (!serviceKey) throw configError('SUPABASE_SERVICE_ROLE_KEY');

    const userResponse = await fetch(supabaseUrl + '/auth/v1/user', {
      headers: { apikey: anonKey, authorization: 'Bearer ' + token, accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    }).catch(() => { throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Could not verify the current account.', { retryable: true }); });
    if (userResponse.status === 401 || userResponse.status === 403) throw unauthorized('Your session expired. Sign in again.');
    if (!userResponse.ok) throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Could not verify the current account.', { retryable: true });
    const user = await readJson(userResponse);
    if (typeof user.id !== 'string' || !UUID.test(user.id) || typeof user.email !== 'string' || !user.email) {
      throw new AppError(502, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid account.', { retryable: true });
    }

    const reauthResponse = await fetch(supabaseUrl + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ email: user.email, password: input.password }),
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Could not re-confirm your identity. Try again.', { retryable: true }); });
    if (reauthResponse.status === 400 || reauthResponse.status === 401 || reauthResponse.status === 422) {
      throw unauthorized('The current password is incorrect.');
    }
    if (!reauthResponse.ok) throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Could not re-confirm your identity.', { retryable: true });
    const reauthenticated = await readJson(reauthResponse);
    if (!reauthenticated.user || typeof reauthenticated.user !== 'object' ||
        (reauthenticated.user as Record<string, unknown>).id !== user.id ||
        typeof reauthenticated.access_token !== 'string' || !reauthenticated.access_token) {
      // Password-only MFA challenges do not include a session token. Require a
      // completed Auth session so account deletion cannot bypass a second factor.
      throw unauthorized('Identity confirmation was incomplete. Complete any required second-factor verification and try again.');
    }

    const checkResponse = await fetch(supabaseUrl + '/rest/v1/rpc/check_account_deletion', {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ p_user_id: user.id, p_delete_workspace_ids: deleteWorkspaceIds }),
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new AppError(503, 'DELETION_CHECK_UNAVAILABLE', 'Could not verify Workspace ownership. No account data was changed.', { retryable: true }); });
    const check = await readJson(checkResponse);
    if (!checkResponse.ok) throw new AppError(503, 'DELETION_CHECK_FAILED', 'Could not verify Workspace ownership. No account data was changed.', { retryable: true });
    if (check.ok !== true) {
      if (check.code === 'WORKSPACE_ADMIN_TRANSFER_REQUIRED') {
        throw new AppError(409, 'WORKSPACE_ADMIN_TRANSFER_REQUIRED', 'Transfer administrator responsibility in every listed Workspace before deleting this account.', { retryable: false, details: { organizations: check.organizations } });
      }
      if (check.code === 'DELETION_REQUEST_REQUIRED') throw new AppError(409, 'DELETION_REQUEST_REQUIRED', 'Submit an account deletion request before confirming deletion.', { retryable: false });
      if (check.code === 'INVALID_WORKSPACE_SELECTION') throw new AppError(409, 'INVALID_WORKSPACE_SELECTION', 'Your Workspace selection is no longer valid. Refresh the page and try again.', { retryable: false });
      throw new AppError(409, 'DELETION_NOT_READY', 'This account is not ready for deletion.', { retryable: false });
    }

    const rpcResponse = await fetch(supabaseUrl + '/rest/v1/rpc/prepare_account_deletion', {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ p_user_id: user.id, p_delete_workspace_ids: deleteWorkspaceIds }),
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new AppError(503, 'DELETION_PREPARATION_UNAVAILABLE', 'Could not prepare account deletion. No account was deleted.', { retryable: true }); });
    const preparation = await readJson(rpcResponse);
    if (!rpcResponse.ok) {
      log.error('account_deletion.prepare_failed', { status: rpcResponse.status, upstreamCode: preparation.code ?? null });
      throw new AppError(503, 'DELETION_PREPARATION_FAILED', 'Could not safely prepare account deletion. No account was deleted.', { retryable: true });
    }
    if (preparation.ok !== true) {
      if (preparation.code === 'WORKSPACE_ADMIN_TRANSFER_REQUIRED') {
        throw new AppError(409, 'WORKSPACE_ADMIN_TRANSFER_REQUIRED', 'Transfer administrator responsibility in every listed Workspace before deleting this account.', {
          retryable: false,
          details: { organizations: preparation.organizations },
        });
      }
      if (preparation.code === 'INVALID_WORKSPACE_SELECTION') {
        throw new AppError(409, 'INVALID_WORKSPACE_SELECTION', 'Your Workspace selection is no longer valid. Refresh the page and try again.', { retryable: false });
      }
      if (preparation.code === 'DELETION_REQUEST_REQUIRED') {
        throw new AppError(409, 'DELETION_REQUEST_REQUIRED', 'Submit an account deletion request before confirming deletion.', { retryable: false });
      }
      throw new AppError(409, 'DELETION_NOT_READY', 'This account is not ready for deletion.', { retryable: false });
    }

    // Revoke every active session immediately before deleting the Auth user.
    // Doing this after database preparation prevents a failed cleanup from
    // looking like a successful account deletion (logout-only).
    const revokeResponse = await fetch(supabaseUrl + '/auth/v1/logout?scope=global', {
      method: 'POST',
      headers: { apikey: anonKey, authorization: 'Bearer ' + token, accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new AppError(503, 'SESSION_REVOCATION_UNAVAILABLE', 'Could not revoke active sessions. The account was not deleted.', { retryable: true }); });
    if (!revokeResponse.ok) {
      log.error('account_deletion.session_revocation_failed', { status: revokeResponse.status });
      throw new AppError(503, 'SESSION_REVOCATION_FAILED', 'Could not safely revoke active sessions. The account was not deleted.', { retryable: true });
    }

    const deleteResponse = await fetch(supabaseUrl + '/auth/v1/admin/users/' + encodeURIComponent(user.id), {
      method: 'DELETE',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    }).catch(() => { throw new AppError(503, 'ACCOUNT_DELETE_UNCERTAIN', 'The account deletion result could not be confirmed. Sign in again before retrying.', { retryable: true }); });
    if (!deleteResponse.ok && deleteResponse.status !== 404) {
      const failure = await readJson(deleteResponse);
      log.error('account_deletion.auth_delete_failed', { status: deleteResponse.status, upstreamCode: failure.code ?? null });
      throw new AppError(503, 'ACCOUNT_DELETE_FAILED', 'Supabase could not complete account deletion. Contact support before retrying.', { retryable: true });
    }

    log.info('account_deletion.completed', { userId: user.id, alreadyAbsent: deleteResponse.status === 404 });
    return { body: {
      deleted: true,
      signOutRequired: true,
      deletedWorkspaceCount: typeof preparation.deleted_workspaces === 'number' ? preparation.deleted_workspaces : 0,
      preservedOrganizationData: deleteWorkspaceIds.length === 0,
      preservedOtherWorkspaceData: true,
    } };
  },
});
