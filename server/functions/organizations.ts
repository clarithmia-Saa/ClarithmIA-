import { AppError, badRequest, configError, unauthorized } from '../../server/lib/errors.ts';
import { createHandler } from '../../server/lib/http.ts';
import { optionalEnv } from '../../server/lib/env.ts';
import { fetchJson } from '../../server/lib/http-client.ts';

export const config = { path: '/api/organizations' };

export default createHandler({
  name: 'organizations.provision', methods: ['POST'], auth: 'none',
  async handle({ req, deadlineAt, log }) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
    const token = match?.[1]?.trim();
    if (!token) throw unauthorized('A valid Supabase access token is required.');
    const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const anonKey = optionalEnv('SUPABASE_ANON_KEY');
    if (!url) throw configError('SUPABASE_URL');
    if (!anonKey) throw configError('SUPABASE_ANON_KEY');
    let authResponse: Response;
    try { authResponse = await fetch(url + '/auth/v1/user', { headers: { apikey: anonKey, authorization: 'Bearer ' + token, accept: 'application/json' } }); }
    catch { throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication provider is unavailable.', { retryable: true }); }
    if (authResponse.status === 401 || authResponse.status === 403) throw unauthorized('Invalid or expired Supabase access token.');
    if (!authResponse.ok) throw new AppError(503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication provider is unavailable.', { retryable: true });
    let user: { id?: unknown };
    try {
      user = await authResponse.json() as { id?: unknown };
    } catch {
      throw new AppError(503, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid user response.', { retryable: true });
    }
    if (!user || typeof user !== 'object' || typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) {
      throw new AppError(503, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid user response.', { retryable: true });
    }
    let body: unknown;
    try { body = await req.json(); } catch { throw badRequest('INVALID_JSON', 'Request body must be valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw badRequest('INVALID_ORGANIZATION', 'Request body must be a JSON object.');
    }
    const organizationInput = body as Record<string, unknown>;
    if (typeof organizationInput.name !== 'string' || typeof organizationInput.slug !== 'string') {
      throw badRequest('INVALID_ORGANIZATION', 'Organization name and slug are required.');
    }
    const name = organizationInput.name.trim();
    const slug = organizationInput.slug.trim().toLowerCase();
    if (name.length < 2 || name.length > 80) throw badRequest('INVALID_ORGANIZATION_NAME', 'Organization name must contain 2 to 80 characters.');
    if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug)) throw badRequest('INVALID_ORGANIZATION_SLUG', 'Organization slug is invalid.');
    let rpc: Awaited<ReturnType<typeof fetchJson<Array<{ organization_id: string; organization_name: string; organization_slug: string; membership_role: string; created: boolean }>>>>;
    try {
      rpc = await fetchJson<Array<{ organization_id: string; organization_name: string; organization_slug: string; membership_role: string; created: boolean }>>({
      upstream: 'Supabase', url: url + '/rest/v1/rpc/provision_organization', method: 'POST',
      headers: { apikey: anonKey, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: { p_name: name, p_slug: slug }, deadlineAt, log,
      });
    } catch (error) {
      if (error instanceof AppError && error.details?.upstreamCode === '23505') {
        throw new AppError(409, 'ORGANIZATION_SLUG_TAKEN', 'This organization slug is already in use. Choose another slug.', { retryable: false });
      }
      throw error;
    }
    const row = rpc.data?.[0];
    if (!row || typeof row.organization_id !== 'string') throw new AppError(502, 'INVALID_PROVISIONING_RESPONSE', 'Organization provisioning returned an invalid response.', { retryable: true });
    return { body: { organization: { id: row.organization_id, name: row.organization_name, slug: row.organization_slug, role: row.membership_role }, created: row.created } };
  },
});
