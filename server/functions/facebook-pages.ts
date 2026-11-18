import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { optionalEnv } from '../lib/env.ts';
import { encryptIntegrationSecret } from '../lib/integration-crypto.ts';
import { createIntegration, getIntegration, getIntegrationSecret, isIntegrationId, listIntegrations, setIntegrationStatus, updateIntegration } from '../lib/integrations.ts';

type MetaPage = { id?: string; name?: string; access_token?: string; category?: string; tasks?: string[]; picture?: { data?: { url?: string } } };
const VERSION = () => {
  const version = optionalEnv('META_GRAPH_API_VERSION') ?? 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) throw new AppError(503, 'META_GRAPH_VERSION_INVALID', 'Meta Graph API version is invalid.', { retryable: false });
  return version;
};
async function graphPages(token: string): Promise<MetaPage[]> {
  const url = new URL(`https://graph.facebook.com/${VERSION()}/me/accounts`);
  url.searchParams.set('fields', 'id,name,access_token,category,tasks,picture{url}');
  url.searchParams.set('limit', '100');
  const pages: MetaPage[] = [];
  let next: string | null = url.toString();
  for (let page = 0; next && page < 5; page++) {
    const response = await fetch(next, { headers: { accept: 'application/json', authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    const payload = await response.json().catch(() => null) as { data?: MetaPage[]; paging?: { next?: string }; error?: { message?: string } } | null;
    if (!response.ok || !Array.isArray(payload?.data)) throw new AppError(502, 'FACEBOOK_PAGES_LOOKUP_FAILED', 'Meta could not list the Pages available to this account. Check pages_show_list access and Page permissions.', { retryable: true });
    pages.push(...payload.data.filter((p) => /^\d{5,30}$/.test(p.id ?? '') && typeof p.access_token === 'string'));
    const candidate = payload.paging?.next;
    if (candidate) {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'graph.facebook.com') throw new AppError(502, 'FACEBOOK_PAGING_INVALID', 'Meta returned an invalid Page pagination URL.', { retryable: false });
      next = candidate;
    } else next = null;
  }
  return pages;
}
async function identity(req: Request) {
  const auth = await requireSourcesAuth(req);
  if (auth.source !== 'supabase_token') throw unauthorized('A Supabase user session is required.');
  if (auth.role !== 'admin' && auth.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can select Facebook Pages.', { retryable: false });
  return auth;
}
async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch { throw badRequest('INVALID_BODY', 'A valid JSON body is required.'); }
}
export default createHandler({
  name: 'integrations.facebook.pages',
  methods: ['GET','POST'],
  auth: 'none',
  async handle({ req, url, log }) {
    const auth = await identity(req);
    const integrationId = url.searchParams.get('integrationId');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid Meta authorization integrationId is required.');
    const parent = await getIntegration(auth.orgId, integrationId);
    if (!parent || parent.provider !== 'facebook' || parent.config?.facebook_page_selection_required !== true) throw new AppError(404, 'FACEBOOK_AUTH_NOT_FOUND', 'Pending Meta authorization was not found.', { retryable: false });
    const userToken = await getIntegrationSecret(auth.orgId, parent.id, 'access_token');
    if (!userToken) throw new AppError(400, 'FACEBOOK_AUTH_TOKEN_MISSING', 'Reconnect the Meta account before selecting Pages.', { retryable: false });
    const pages = await graphPages(userToken);
    if (req.method === 'GET') {
      const existing = await listIntegrations(auth.orgId, log);
      const connected = new Set(existing.filter((item) => item.provider === 'facebook' && item.id !== parent.id).map((item) => item.external_account_id));
      return { body: { pages: pages.map((page) => ({
        id: page.id, name: page.name ?? 'Facebook Page', category: page.category ?? null,
        tasks: Array.isArray(page.tasks) ? page.tasks : [],
        pictureUrl: page.picture?.data?.url ?? null,
        connected: connected.has(page.id ?? ''),
      })) } };
    }
    const body = await readBody(req);
    if (!Array.isArray(body.pageIds) || body.pageIds.length < 1 || body.pageIds.length > 25 || body.pageIds.some((id) => typeof id !== 'string' || !/^\d{5,30}$/.test(id))) {
      throw badRequest('FACEBOOK_PAGE_SELECTION_INVALID', 'Select between 1 and 25 valid Pages.');
    }
    const selected = [...new Set(body.pageIds as string[])];
    const available = new Map(pages.map((page) => [page.id!, page]));
    const current = await listIntegrations(auth.orgId, log);
    const byPage = new Map(current.filter((item) => item.provider === 'facebook' && item.id !== parent.id).map((item) => [item.external_account_id, item]));
    const saved = [];
    for (const pageId of selected) {
      const page = available.get(pageId);
      if (!page?.access_token) throw badRequest('FACEBOOK_PAGE_NOT_AUTHORIZED', 'One or more selected Pages are no longer available to this Meta account.');
      const existing = byPage.get(pageId);
      const id = existing?.id ?? crypto.randomUUID();
      const encrypted = await encryptIntegrationSecret(page.access_token, { organizationId: auth.orgId, integrationId: id, secretType: 'access_token' });
      const config = {
        facebook_page_id: pageId,
        facebook_category: page.category ?? null,
        facebook_tasks: Array.isArray(page.tasks) ? page.tasks : [],
        auth_method: 'meta_oauth',
        parent_meta_integration_id: parent.id,
      };
      const row = existing
        ? await updateIntegration(auth.orgId, id, {
            displayName: (page.name ?? 'Facebook Page').slice(0, 100),
            externalAccountId: pageId, config, secrets: [{ type: 'access_token', ...encrypted }],
          })
        : await createIntegration({
            id, organizationId: auth.orgId, provider: 'facebook',
            displayName: (page.name ?? 'Facebook Page').slice(0, 100),
            externalAccountId: pageId, config, secrets: [{ type: 'access_token', ...encrypted }],
          });
      if (!row) throw new AppError(502, 'FACEBOOK_PAGE_SAVE_FAILED', 'A selected Facebook Page could not be saved.', { retryable: true });
      await setIntegrationStatus(auth.orgId, row.id, 'connected');
      saved.push({ id: row.id, pageId, name: row.display_name });
    }
    return { body: { connected: saved } };
  },
});
