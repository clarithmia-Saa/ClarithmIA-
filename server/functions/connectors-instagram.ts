import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, toAppError, upstreamBadResponse } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeBatch } from '../lib/ai.ts';
import { normalizeInstagramComment, type InstagramComment, type InstagramMedia } from '../lib/normalize.ts';
import { boolParam, intParam, readParams, strParam } from '../lib/params.ts';
import { persistFeedback } from '../lib/sink.ts';
import { createIntegrationSyncRun, finishIntegrationSyncRun, getIntegration, getIntegrationSecret, isIntegrationId, setIntegrationStatus, type IntegrationSyncRunInput } from '../lib/integrations.ts';
import { startSync } from '../lib/sync.ts';
import type { NormalizedFeedback } from '../lib/types.ts';

interface InstagramMediaResponse {
  data?: InstagramMedia[];
  paging?: { cursors?: { after?: string }; next?: string };
}
interface InstagramCommentsResponse {
  data?: InstagramComment[];
  paging?: { next?: string };
}
const CURSOR = /^[A-Za-z0-9._-]{1,500}$/;
const GRAPH_BASE = 'https://graph.facebook.com/v27.0';

export default createHandler({
  name: 'connector.instagram',
  methods: ['GET', 'POST'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log, deadlineAt }) {
    const identity = await requireSourcesAuth(req);
    if (identity.role !== 'admin' && identity.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can run connector synchronization.', { retryable: false });
    const integrationId = url.searchParams.get('integrationId') ?? req.headers.get('x-integration-id');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
    const integration = await getIntegration(identity.orgId, integrationId);
    if (!integration || integration.provider !== 'instagram') throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'Instagram integration was not found.', { retryable: false });
    const accessToken = await getIntegrationSecret(identity.orgId, integrationId, 'access_token');
    if (!accessToken) throw new AppError(400, 'INTEGRATION_CREDENTIALS_MISSING', 'Instagram access token is missing.', { retryable: false });
    const accountId = integration.external_account_id;
    if (!accountId || !/^\d{5,30}$/.test(accountId)) throw new AppError(400, 'INSTAGRAM_ACCOUNT_ID_INVALID', 'Configure a valid Instagram professional account ID.', { retryable: false });
    const params = await readParams(req, url);
    const mediaLimit = intParam(params, 'limit', 10, 1, 25);
    const after = strParam(params, 'after', CURSOR, 500);
    const dryRun = boolParam(params, 'dryRun');
    const tracker = startSync('instagram', log, { accountId, limit: mediaLimit, dryRun, mode: after ? 'page' : 'latest' });
    const syncRun: IntegrationSyncRunInput = { organizationId: identity.orgId, integrationId, runId: tracker.runId, startedAt: new Date().toISOString() };
    let durableRunCreated = false;
    try {
      if (!dryRun) { await createIntegrationSyncRun(syncRun); durableRunCreated = true; }
      const mediaQuery = new URLSearchParams({
        fields: 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp',
        limit: String(mediaLimit),
      });
      if (after) mediaQuery.set('after', after);
      const mediaResponse = await fetchJson<InstagramMediaResponse>({
        upstream: 'Instagram Graph API',
        url: `${GRAPH_BASE}/${encodeURIComponent(accountId)}/media?${mediaQuery.toString()}`,
        headers: { authorization: `Bearer ${accessToken}` },
        deadlineAt, log,
        hints: { unauthorized: 'Reconnect the Instagram account; its access token may have expired.', forbidden: 'Check that the Instagram professional account and app have permission to read comments.' },
      });
      if (!mediaResponse.data || !Array.isArray(mediaResponse.data.data)) throw upstreamBadResponse('Instagram Graph API');
      tracker.counts.fetched = mediaResponse.data.data.length;
      const receivedAt = new Date().toISOString();
      const normalized: NormalizedFeedback[] = [];
      for (const media of mediaResponse.data.data) {
        if (!media.id) { tracker.skip('media_missing_id'); continue; }
        const commentsQuery = new URLSearchParams({ fields: 'id,text,timestamp,username,from', limit: '50', access_token: accessToken });
        const commentsResponse = await fetchJson<InstagramCommentsResponse>({
          upstream: 'Instagram Graph API',
          url: `${GRAPH_BASE}/${encodeURIComponent(media.id)}/comments?${commentsQuery.toString()}`,
          headers: { authorization: `Bearer ${accessToken}` },
          deadlineAt, log,
          hints: { unauthorized: 'Reconnect the Instagram account; its access token may have expired.', forbidden: 'The app may be missing instagram_business_manage_comments permission or access to this media.' },
        });
        if (!commentsResponse.data || !Array.isArray(commentsResponse.data.data)) throw upstreamBadResponse('Instagram Graph API');
        for (const comment of commentsResponse.data.data) {
          const item = await normalizeInstagramComment(comment, media, { accountId, receivedAt });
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
          tracker.counts.persisted = persisted.persisted;
          persistTarget = persisted.target;
        } catch (error) {
          const appError = toAppError(error);
          throw new AppError(502, 'PERSISTENCE_FAILED', 'Instagram comments were fetched but could not be stored. Retry the same page.', { retryable: true, details: { cause: appError.code } });
        }
      }
      const nextAfter = mediaResponse.data.paging?.cursors?.after ?? null;
      const report = tracker.finish({ hasMore: Boolean(nextAfter), cursor: { after: nextAfter } });
      if (!dryRun && durableRunCreated) await finishIntegrationSyncRun(syncRun, { status: report.status, finishedAt: report.finishedAt, recordsFetched: tracker.counts.fetched, recordsPersisted: tracker.counts.persisted, metadata: { normalized: tracker.counts.normalized, analyzed: tracker.counts.analyzed, skipped: tracker.counts.skipped, hasMore: Boolean(nextAfter) } });
      if (!dryRun) await setIntegrationStatus(identity.orgId, integrationId, 'connected');
      return { body: { connector: 'instagram', sync: report, cursor: { after: nextAfter }, hasMore: Boolean(nextAfter), persistedTo: persistTarget, items: processed } };
    } catch (error) {
      const appError = toAppError(error);
      tracker.error(appError.code, appError.expose ? appError.message : 'internal error');
      if (!dryRun && durableRunCreated) await finishIntegrationSyncRun(syncRun, { status: 'failed', finishedAt: new Date().toISOString(), recordsFetched: tracker.counts.fetched, recordsPersisted: tracker.counts.persisted, errorCode: appError.code, errorMessage: appError.expose ? appError.message : 'Instagram synchronization failed.', metadata: { normalized: tracker.counts.normalized, analyzed: tracker.counts.analyzed, skipped: tracker.counts.skipped } }).catch(() => log.error('sync.run_finalization_failed', { runId: tracker.runId, integrationId }));
      tracker.finish();
      throw error;
    }
  },
});
