import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, toAppError, upstreamBadResponse } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeBatch } from '../lib/ai.ts';
import { normalizeFacebookComment, type FacebookComment, type FacebookPost } from '../lib/normalize.ts';
import { boolParam, intParam, readParams } from '../lib/params.ts';
import { persistFeedback } from '../lib/sink.ts';
import { createIntegrationSyncRun, finishIntegrationSyncRun, getIntegration, getIntegrationSecret, isIntegrationId, setIntegrationStatus, type IntegrationSyncRunInput } from '../lib/integrations.ts';
import { startSync } from '../lib/sync.ts';
import type { NormalizedFeedback } from '../lib/types.ts';

interface FeedResponse { data?: Array<FacebookPost & { comments?: { data?: FacebookComment[] } }>; paging?: { cursors?: { after?: string }; next?: string }; }
const GRAPH_BASE = 'https://graph.facebook.com/v27.0';
const CURSOR = /^[A-Za-z0-9._-]{1,500}$/;

export default createHandler({
  name: 'connector.facebook',
  methods: ['GET','POST'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log, deadlineAt }) {
    const identity = await requireSourcesAuth(req);
    if (identity.role !== 'admin' && identity.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can run connector synchronization.', { retryable: false });
    const integrationId = url.searchParams.get('integrationId') ?? req.headers.get('x-integration-id');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
    const integration = await getIntegration(identity.orgId, integrationId);
    if (!integration || integration.provider !== 'facebook' || !integration.external_account_id || !/^\d{5,30}$/.test(integration.external_account_id)) throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Facebook Page integration was not found.', { retryable: false });
    const accessToken = await getIntegrationSecret(identity.orgId, integrationId, 'access_token');
    if (!accessToken) throw new AppError(400, 'INTEGRATION_CREDENTIALS_MISSING', 'Facebook Page access token is missing.', { retryable: false });
    const params = await readParams(req, url);
    const limit = intParam(params, 'limit', 10, 1, 25);
    const dryRun = boolParam(params, 'dryRun');
    const after = typeof params.after === 'string' && CURSOR.test(params.after) ? params.after : undefined;
    const pageId = integration.external_account_id;
    const tracker = startSync('facebook', log, { pageId, limit, dryRun, mode: after ? 'page' : 'latest' });
    const syncRun: IntegrationSyncRunInput = { organizationId: identity.orgId, integrationId, runId: tracker.runId, startedAt: new Date().toISOString() };
    let durableRunCreated = false;
    try {
      if (!dryRun) { await createIntegrationSyncRun(syncRun); durableRunCreated = true; }
      const query = new URLSearchParams({ fields: 'id,message,created_time,permalink_url,comments.limit(100){id,message,created_time,from,permalink_url}', limit: String(limit) });
      if (after) query.set('after', after);
      const response = await fetchJson<FeedResponse>({
        upstream: 'Facebook Graph API',
        url: `${GRAPH_BASE}/${encodeURIComponent(pageId)}/feed?${query}`,
        headers: { authorization: `Bearer ${accessToken}` }, deadlineAt, log,
        hints: { unauthorized: 'Reconnect this Facebook Page; its Page access token may have expired.', forbidden: 'Check pages_read_engagement and pages_read_user_content permissions and the Page tasks granted to the app.' },
      });
      if (!response.data || !Array.isArray(response.data.data)) throw upstreamBadResponse('Facebook Graph API');
      tracker.counts.fetched = response.data.data.reduce((n, post) => n + (post.comments?.data?.length ?? 0), 0);
      const receivedAt = new Date().toISOString();
      const normalized: NormalizedFeedback[] = [];
      for (const post of response.data.data) {
        for (const comment of post.comments?.data ?? []) {
          const item = await normalizeFacebookComment(comment, post, { pageId, receivedAt });
          if ('skip' in item) tracker.skip(item.skip); else normalized.push(item);
        }
      }
      tracker.counts.normalized = normalized.length;
      const processed = await analyzeBatch(normalized);
      tracker.counts.analyzed = processed.length;
      let persistTarget: 'supabase' | 'none' = 'none';
      if (!dryRun) {
        try {
          const persisted = await persistFeedback(processed, { log, deadlineAt, organizationId: identity.orgId });
          tracker.counts.persisted = persisted.persisted; persistTarget = persisted.target;
        } catch (error) {
          const appError = toAppError(error);
          throw new AppError(502, 'PERSISTENCE_FAILED', 'Facebook comments were fetched but could not be stored. Retry the synchronization.', { retryable: true, details: { cause: appError.code } });
        }
      }
      const nextAfter = response.data.paging?.cursors?.after ?? null;
      const report = tracker.finish({ hasMore: Boolean(nextAfter), cursor: { after: nextAfter } });
      if (!dryRun && durableRunCreated) await finishIntegrationSyncRun(syncRun, { status: report.status, finishedAt: report.finishedAt, recordsFetched: tracker.counts.fetched, recordsPersisted: tracker.counts.persisted, metadata: { normalized: tracker.counts.normalized, analyzed: tracker.counts.analyzed, skipped: tracker.counts.skipped, hasMore: Boolean(nextAfter) } });
      if (!dryRun) await setIntegrationStatus(identity.orgId, integrationId, 'connected');
      return { body: { connector: 'facebook', sync: report, cursor: { after: nextAfter }, hasMore: Boolean(nextAfter), persistedTo: persistTarget, items: processed } };
    } catch (error) {
      const appError = toAppError(error);
      tracker.error(appError.code, appError.expose ? appError.message : 'internal error');
      if (!dryRun && durableRunCreated) await finishIntegrationSyncRun(syncRun, { status: 'failed', finishedAt: new Date().toISOString(), recordsFetched: tracker.counts.fetched, recordsPersisted: tracker.counts.persisted, errorCode: appError.code, errorMessage: appError.expose ? appError.message : 'Facebook synchronization failed.' }).catch(() => log.error('sync.run_finalization_failed', { runId: tracker.runId, integrationId }));
      tracker.finish(); throw error;
    }
  },
});
