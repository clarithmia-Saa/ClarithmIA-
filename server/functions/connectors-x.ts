import { optionalEnv } from '../lib/env.ts';
import { requireSourcesAuth } from '../lib/auth.ts';
import { createIntegrationSyncRun, finishIntegrationSyncRun, getIntegration, getIntegrationSecret, isIntegrationId, type IntegrationSyncRunInput, setIntegrationStatus, updateIntegration, sanitizeIntegrationConfig } from '../lib/integrations.ts';
import { AppError, badRequest, toAppError, upstreamBadResponse } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeBatch } from '../lib/ai.ts';
import { normalizeXPost, toIso, type XPostV2, type XUserV2 } from '../lib/normalize.ts';
import { boolParam, intParam, readParams, strParam } from '../lib/params.ts';
import { persistFeedback } from '../lib/sink.ts';
import { startSync } from '../lib/sync.ts';
import type { NormalizedFeedback, SyncReport } from '../lib/types.ts';


interface MentionsResponse {
  data?: XPostV2[];
  includes?: { users?: XUserV2[] };
  meta?: { newest_id?: string; oldest_id?: string; result_count?: number; next_token?: string };
  errors?: { title?: string; detail?: string; type?: string }[];
}

const NUMERIC_ID = /^\d{1,25}$/;
const PAGINATION_TOKEN = /^[A-Za-z0-9_-]{1,200}$/;

function apiBase(): string {
  return (optionalEnv('X_API_BASE') ?? 'https://api.x.com/2').replace(/\/+$/, '');
}

function readRateLimit(headers: Headers): SyncReport['rateLimit'] | undefined {
  const out: NonNullable<SyncReport['rateLimit']> = {};
  const limit = Number(headers.get('x-rate-limit-limit'));
  const remaining = Number(headers.get('x-rate-limit-remaining'));
  const reset = Number(headers.get('x-rate-limit-reset'));
  if (headers.get('x-rate-limit-limit') && Number.isFinite(limit)) out.limit = limit;
  if (headers.get('x-rate-limit-remaining') && Number.isFinite(remaining)) out.remaining = remaining;
  if (headers.get('x-rate-limit-reset') && Number.isFinite(reset)) out.resetAt = new Date(reset * 1000).toISOString();
  return Object.keys(out).length > 0 ? out : undefined;
}

const HINTS = {
  unauthorized: 'Reconnect the X account to renew its user authorization.',
  forbidden: 'Your X API plan or app permissions may not include reading mentions.',
} as const;

export default createHandler({
  name: 'connector.x',
  methods: ['GET', 'POST'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log, deadlineAt }) {
    const identity = await requireSourcesAuth(req);
    if (identity.role !== 'admin' && identity.role !== 'editor') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can run connector synchronization.', { retryable: false });
    const integrationId = url.searchParams.get('integrationId') ?? req.headers.get('x-integration-id');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
    const integration = await getIntegration(identity.orgId, integrationId);
    if (!integration || integration.provider !== 'x') throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'X integration was not found.', { retryable: false });
    const accessToken = await getIntegrationSecret(identity.orgId, integrationId, 'access_token');
    if (!accessToken) throw new AppError(400, 'INTEGRATION_CREDENTIALS_MISSING', 'X OAuth access token is missing. Reconnect this account.', { retryable: false });
    const params = await readParams(req, url);
    const limit = intParam(params, 'limit', 50, 5, 100);
    // Keep independent cursors for the two X endpoints. Legacy aliases are accepted
    // for existing callers, but new clients should send endpoint-specific values.
    const legacySinceId = strParam(params, 'sinceId', NUMERIC_ID);
    const legacyPaginationToken = strParam(params, 'paginationToken', PAGINATION_TOKEN);
    const savedCursor = integration.config?.x_sync_cursor && typeof integration.config.x_sync_cursor === 'object'
      ? integration.config.x_sync_cursor as Record<string, unknown> : {};
    const savedMentions = savedCursor.mentions && typeof savedCursor.mentions === 'object' ? savedCursor.mentions as Record<string, unknown> : {};
    const savedPosts = savedCursor.posts && typeof savedCursor.posts === 'object' ? savedCursor.posts as Record<string, unknown> : {};
    const explicitMentionsToken = strParam(params, 'mentionsPaginationToken', PAGINATION_TOKEN) ?? legacyPaginationToken;
    const explicitPostsToken = strParam(params, 'postsPaginationToken', PAGINATION_TOKEN);
    const mentionsPaginationToken = explicitMentionsToken ?? (typeof savedMentions.paginationToken === 'string' && PAGINATION_TOKEN.test(savedMentions.paginationToken) ? savedMentions.paginationToken : undefined);
    const postsPaginationToken = explicitPostsToken ?? (typeof savedPosts.paginationToken === 'string' && PAGINATION_TOKEN.test(savedPosts.paginationToken) ? savedPosts.paginationToken : undefined);
    const mentionsSinceId = strParam(params, 'mentionsSinceId', NUMERIC_ID) ?? legacySinceId ??
      (mentionsPaginationToken && typeof savedMentions.sinceId === 'string' && NUMERIC_ID.test(savedMentions.sinceId) ? savedMentions.sinceId : undefined);
    const postsSinceId = strParam(params, 'postsSinceId', NUMERIC_ID) ?? legacySinceId ??
      (postsPaginationToken && typeof savedPosts.sinceId === 'string' && NUMERIC_ID.test(savedPosts.sinceId) ? savedPosts.sinceId : undefined);
    const startTimeRaw = params.startTime;
    const dryRun = boolParam(params, 'dryRun');

    let startTime: string | undefined;
    if (startTimeRaw !== undefined && startTimeRaw !== '') {
      const iso = toIso(startTimeRaw);
      if (!iso) throw badRequest('INVALID_PARAMETER', 'Parameter "startTime" must be an ISO date or epoch timestamp.', { parameter: 'startTime' });
      startTime = iso.replace(/\.\d{3}Z$/, 'Z');
    }
    const mentionsStartTime = startTime ?? (mentionsPaginationToken && typeof savedMentions.startTime === 'string' ? savedMentions.startTime : undefined);
    const postsStartTime = startTime ?? (postsPaginationToken && typeof savedPosts.startTime === 'string' ? savedPosts.startTime : undefined);
    if ((mentionsSinceId || postsSinceId) && startTime) throw badRequest('CONFLICTING_PARAMETERS', 'Use either endpoint since IDs or startTime, not both.');

    const headers = { authorization: `Bearer ${accessToken}` };
    const base = apiBase();
    const tracker = startSync('x', log, { limit, dryRun, mode: (mentionsSinceId || postsSinceId) ? 'since_id' : startTime ? 'start_time' : 'latest' });
    const syncRun: IntegrationSyncRunInput = { organizationId: identity.orgId, integrationId, runId: tracker.runId, startedAt: new Date().toISOString() };
    let durableRunCreated = false;

    try {
      if (!dryRun) {
        await createIntegrationSyncRun(syncRun);
        durableRunCreated = true;
      }
      const userId = integration.external_account_id;
      if (!userId || !NUMERIC_ID.test(userId)) {
        throw new AppError(400, 'X_ACCOUNT_ID_MISSING', 'The authorized X profile is missing. Reconnect this account.', { retryable: false });
      }

      const query = new URLSearchParams({
        max_results: String(limit),
        'tweet.fields': 'created_at,public_metrics,lang,conversation_id,author_id,referenced_tweets,in_reply_to_user_id',
        expansions: 'author_id',
        'user.fields': 'username,name,verified,public_metrics',
      });
      if (mentionsSinceId && !mentionsPaginationToken) query.set('since_id', mentionsSinceId);
      if (mentionsStartTime && !mentionsPaginationToken) query.set('start_time', mentionsStartTime);
      if (mentionsPaginationToken) query.set('pagination_token', mentionsPaginationToken);

      const mentionsResponse = await fetchJson<MentionsResponse>({
        upstream: 'X API mentions',
        url: `${base}/users/${encodeURIComponent(userId)}/mentions?${query.toString()}`,
        headers, deadlineAt, log, hints: HINTS,
      });
      const mentionsBody = mentionsResponse.data;
      if (!mentionsBody || typeof mentionsBody !== 'object' || (mentionsBody.data !== undefined && !Array.isArray(mentionsBody.data))) throw upstreamBadResponse('X API mentions');

      const postsQuery = new URLSearchParams({
        max_results: String(limit),
        'tweet.fields': 'created_at,public_metrics,lang,conversation_id,author_id,referenced_tweets,in_reply_to_user_id',
        expansions: 'author_id',
        'user.fields': 'username,name,verified,public_metrics',
      });
      if (postsSinceId && !postsPaginationToken) postsQuery.set('since_id', postsSinceId);
      if (postsStartTime && !postsPaginationToken) postsQuery.set('start_time', postsStartTime);
      if (postsPaginationToken) postsQuery.set('pagination_token', postsPaginationToken);
      const postsResponse = await fetchJson<MentionsResponse>({
        upstream: 'X API user posts',
        url: `${base}/users/${encodeURIComponent(userId)}/tweets?${postsQuery.toString()}`,
        headers, deadlineAt, log, hints: HINTS,
      });
      const postsBody = postsResponse.data;
      if (!postsBody || typeof postsBody !== 'object' || (postsBody.data !== undefined && !Array.isArray(postsBody.data))) throw upstreamBadResponse('X API user posts');
      for (const issue of [...(mentionsBody.errors ?? []), ...(postsBody.errors ?? [])]) {
        tracker.warn(`X API: ${issue.title ?? issue.type ?? 'partial error'}${issue.detail ? ` - ${issue.detail.slice(0, 120)}` : ''}`);
      }
      const tweetMap = new Map<string, XPostV2>();
      for (const tweet of [...(mentionsBody.data ?? []), ...(postsBody.data ?? [])]) if (tweet.id) tweetMap.set(tweet.id, tweet);
      const tweets = [...tweetMap.values()];
      tracker.counts.fetched = tweets.length;
      const users = new Map<string, XUserV2>();
      for (const user of [...(mentionsBody.includes?.users ?? []), ...(postsBody.includes?.users ?? [])]) if (user.id) users.set(user.id, user);

      const receivedAt = new Date().toISOString();
      const normalized: NormalizedFeedback[] = [];
      for (const tweet of tweets) {
        const result = await normalizeXPost(tweet, users, { ownUserId: userId, receivedAt });
        if ('skip' in result) tracker.skip(result.skip);
        else normalized.push(result);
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
        } catch (err) {
          const appError = toAppError(err);
          throw new AppError(502, 'PERSISTENCE_FAILED', 'Mentions were fetched but could not be stored. Retry the same request.', {
            retryable: true,
            details: { cause: appError.code },
          });
        }
      }

      const mentionsNextToken = mentionsBody.meta?.next_token ?? null;
      const postsNextToken = postsBody.meta?.next_token ?? null;
      const mentionsNewestId = mentionsBody.meta?.newest_id && NUMERIC_ID.test(mentionsBody.meta.newest_id) ? mentionsBody.meta.newest_id : mentionsSinceId ?? null;
      const postsNewestId = postsBody.meta?.newest_id && NUMERIC_ID.test(postsBody.meta.newest_id) ? postsBody.meta.newest_id : postsSinceId ?? null;
      const hasMore = Boolean(mentionsNextToken || postsNextToken);
      const nextMentionsCursor = {
        sinceId: mentionsNextToken ? mentionsSinceId ?? null : mentionsNewestId,
        paginationToken: mentionsNextToken,
        startTime: mentionsNextToken ? mentionsStartTime ?? null : null,
      };
      const nextPostsCursor = {
        sinceId: postsNextToken ? postsSinceId ?? null : postsNewestId,
        paginationToken: postsNextToken,
        startTime: postsNextToken ? postsStartTime ?? null : null,
      };
      if (!dryRun) {
        const safeConfig = sanitizeIntegrationConfig(integration.config);
        const updated = await updateIntegration(identity.orgId, integrationId, {
          config: { ...safeConfig, x_sync_cursor: { mentions: nextMentionsCursor, posts: nextPostsCursor } },
        });
        if (!updated || updated.id !== integrationId) throw new AppError(502, 'X_CURSOR_STORAGE_FAILED', 'X pagination cursors could not be saved.', { retryable: true });
      }
      const rateLimit = readRateLimit(mentionsResponse.headers);
      const report = tracker.finish({
        hasMore,
        cursor: {
          mentionsSinceId: nextMentionsCursor.sinceId,
          mentionsPaginationToken: nextMentionsCursor.paginationToken,
          mentionsStartTime: nextMentionsCursor.startTime,
          postsSinceId: nextPostsCursor.sinceId,
          postsPaginationToken: nextPostsCursor.paginationToken,
          postsStartTime: nextPostsCursor.startTime,
        },
        ...(rateLimit ? { rateLimit } : {}),
      });
      if (!dryRun && durableRunCreated) {
        await finishIntegrationSyncRun(syncRun, {
          status: report.status,
          finishedAt: report.finishedAt,
          recordsFetched: tracker.counts.fetched,
          recordsPersisted: tracker.counts.persisted,
          metadata: {
            normalized: tracker.counts.normalized,
            analyzed: tracker.counts.analyzed,
            skipped: tracker.counts.skipped,
            hasMore,
            warnings: report.warnings.length,
            errors: report.errors.length,
          },
        });
      }

      if (!dryRun) await setIntegrationStatus(identity.orgId, integrationId, 'connected');
      return {
        body: {
          connector: 'x',
          sync: report,
          cursor: { mentions: nextMentionsCursor, posts: nextPostsCursor },
          hasMore,
          persistedTo: persistTarget,
          items: processed,
        },
      };
    } catch (err) {
      const appError = toAppError(err);
      tracker.error(appError.code, appError.expose ? appError.message : 'internal error');
      if (!dryRun && durableRunCreated) {
        try {
          await finishIntegrationSyncRun(syncRun, {
            status: 'failed',
            finishedAt: new Date().toISOString(),
            recordsFetched: tracker.counts.fetched,
            recordsPersisted: tracker.counts.persisted,
            errorCode: appError.code,
            errorMessage: appError.expose ? appError.message : 'Synchronization failed.',
            metadata: { normalized: tracker.counts.normalized, analyzed: tracker.counts.analyzed, skipped: tracker.counts.skipped },
          });
        } catch {
          log.error('sync.run_finalization_failed', { runId: tracker.runId, organizationId: identity.orgId });
        }
      }
      tracker.finish();
      throw err;
    }
  },
});
