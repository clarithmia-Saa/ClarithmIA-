import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, toAppError, upstreamBadResponse } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeBatch } from '../lib/ai.ts';
import { normalizeYouTubeComment, type YouTubeCommentThread } from '../lib/normalize.ts';
import { boolParam, intParam, readParams, strParam } from '../lib/params.ts';
import { persistFeedback } from '../lib/sink.ts';
import { createIntegrationSyncRun, finishIntegrationSyncRun, getIntegration, getIntegrationSecret, isIntegrationId, setIntegrationStatus, updateIntegration, type IntegrationSyncRunInput } from '../lib/integrations.ts';
import { startSync } from '../lib/sync.ts';
import type { NormalizedFeedback } from '../lib/types.ts';

interface YouTubeThreadsResponse {
  items?: YouTubeCommentThread[];
  nextPageToken?: string;
  pageInfo?: { totalResults?: number; resultsPerPage?: number };
  error?: { message?: string; errors?: Array<{ reason?: string }> };
}
const PAGE_TOKEN = /^[A-Za-z0-9_-]{1,500}$/;

export default createHandler({
  name: 'connector.youtube',
  methods: ['GET', 'POST'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log, deadlineAt }) {
    const identity = await requireSourcesAuth(req);
    if (identity.role !== 'admin' && identity.role !== 'editor') {
      throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can run connector synchronization.', { retryable: false });
    }
    const integrationId = url.searchParams.get('integrationId') ?? req.headers.get('x-integration-id');
    if (!isIntegrationId(integrationId)) throw badRequest('INVALID_INTEGRATION_ID', 'A valid integrationId is required.');
    const integration = await getIntegration(identity.orgId, integrationId);
    if (!integration || integration.provider !== 'youtube') throw new AppError(404, 'INTEGRATION_NOT_FOUND', 'YouTube integration was not found.', { retryable: false });

    const accessToken = await getIntegrationSecret(identity.orgId, integrationId, 'access_token');
    if (!accessToken) throw new AppError(400, 'INTEGRATION_CREDENTIALS_MISSING', 'Reconnect this YouTube account to authorize comment access.', { retryable: false });
    const config = integration.config ?? {};
    const channelId = typeof config.youtube_channel_id === 'string' ? config.youtube_channel_id : integration.external_account_id;
    if (!channelId) throw new AppError(409, 'YOUTUBE_CHANNEL_ID_MISSING', 'The authorized YouTube channel identity is missing. Reconnect the account.', { retryable: false });

    const params = await readParams(req, url);
    const limit = intParam(params, 'limit', 100, 1, 100);
    const requestedPageToken = strParam(params, 'pageToken', PAGE_TOKEN, 500);
    const restartHistory = boolParam(params, 'restartHistory');
    const savedCursor = config.youtube_sync_cursor && typeof config.youtube_sync_cursor === 'object'
      ? config.youtube_sync_cursor as Record<string, unknown>
      : {};
    const savedPageToken = typeof savedCursor.pageToken === 'string' && PAGE_TOKEN.test(savedCursor.pageToken)
      ? savedCursor.pageToken
      : undefined;
    // Resume the last historical page by default. Explicit pageToken wins;
    // restartHistory deliberately starts again from the newest page.
    const pageToken = requestedPageToken ?? (restartHistory ? undefined : savedPageToken);
    const dryRun = boolParam(params, 'dryRun');
    const tracker = startSync('youtube', log, { channelId, limit, dryRun, mode: pageToken ? 'page' : 'latest' });
    const syncRun: IntegrationSyncRunInput = {
      organizationId: identity.orgId,
      integrationId,
      runId: tracker.runId,
      startedAt: new Date().toISOString(),
    };
    let durableRunCreated = false;

    try {
      if (!dryRun) {
        await createIntegrationSyncRun(syncRun);
        durableRunCreated = true;
      }
      const query = new URLSearchParams({
        part: 'snippet,replies',
        allThreadsRelatedToChannelId: channelId,
        order: 'time',
        maxResults: String(limit),
        textFormat: 'plainText',
      });
      if (pageToken) query.set('pageToken', pageToken);
      const response = await fetchJson<YouTubeThreadsResponse>({
        upstream: 'YouTube Data API',
        url: `https://www.googleapis.com/youtube/v3/commentThreads?${query.toString()}`,
        headers: { authorization: `Bearer ${accessToken}` },
        deadlineAt,
        log,
        hints: {
          unauthorized: 'Reconnect the YouTube account; its access token may have expired.',
          forbidden: 'Reconnect the YouTube account and grant the requested YouTube comment-access permission (youtube.force-ssl). The channel may also have comments disabled.',
        },
      });
      if (!response.data || !Array.isArray(response.data.items)) throw upstreamBadResponse('YouTube Data API');

      tracker.counts.fetched = response.data.items.length;
      const receivedAt = new Date().toISOString();
      const normalized: NormalizedFeedback[] = [];
      for (const thread of response.data.items) {
        const topLevel = await normalizeYouTubeComment(thread, { channelId, receivedAt });
        if ('skip' in topLevel) tracker.skip(topLevel.skip);
        else normalized.push(topLevel);

        // The replies collection can be truncated by YouTube. Preserve every
        // reply included in this page and identify its parent thread.
        for (const reply of thread.replies?.comments ?? []) {
          const normalizedReply = await normalizeYouTubeComment(thread, { channelId, receivedAt }, reply, 'reply');
          if ('skip' in normalizedReply) tracker.skip(normalizedReply.skip);
          else normalized.push(normalizedReply);
        }
      }
      // Enrich YouTube feedback with the originating video's title and thumbnail.
      // This is best-effort: comments remain usable and retain their direct URL if
      // video metadata is unavailable or the API request fails.
      const videoIds = [...new Set(normalized
        .map((item) => typeof item.metadata.videoId === 'string' ? item.metadata.videoId : '')
        .filter(Boolean))];
      if (videoIds.length > 0) {
        try {
          const byId = new Map<string, { title?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> }>();
          for (let offset = 0; offset < videoIds.length; offset += 50) {
            const batch = videoIds.slice(offset, offset + 50);
            const videoDetails = await fetchJson<{
              items?: Array<{ id: string; snippet?: {
                title?: string;
                publishedAt?: string;
                thumbnails?: Record<string, { url?: string }>;
              } }>;
            }>({
              upstream: 'YouTube Data API',
              url: `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${batch.map(encodeURIComponent).join(',')}`,
              headers: { authorization: `Bearer ${accessToken}` },
              deadlineAt,
              log,
            });
            for (const video of videoDetails.data.items ?? []) {
              if (video.snippet) byId.set(video.id, video.snippet);
            }
          }
          for (const item of normalized) {
            const videoId = typeof item.metadata.videoId === 'string' ? item.metadata.videoId : '';
            const snippet = videoId ? byId.get(videoId) : undefined;
            if (!snippet) continue;
            const thumbnails = snippet.thumbnails ?? {};
            const thumbnailUrl = thumbnails.maxres?.url ?? thumbnails.standard?.url ?? thumbnails.high?.url ?? thumbnails.medium?.url ?? thumbnails.default?.url;
            item.metadata = {
              ...item.metadata,
              ...(snippet.title ? { contentTitle: snippet.title } : {}),
              contentType: 'Vídeo',
              ...(snippet.publishedAt ? { contentPublishedAt: snippet.publishedAt } : {}),
              ...(thumbnailUrl ? { thumbnailUrl } : {}),
            };
          }
        } catch (error) {
          log.warn('youtube.video_metadata_unavailable', {
            videoCount: videoIds.length,
            reason: error instanceof Error ? error.message : 'unknown',
          });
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
          throw new AppError(502, 'PERSISTENCE_FAILED', 'YouTube comments were fetched but could not be stored. Retry the same page.', {
            retryable: true,
            details: { cause: appError.code },
          });
        }
      }

      const nextPageToken = response.data.nextPageToken ?? null;
      const report = tracker.finish({
        hasMore: Boolean(nextPageToken),
        cursor: { pageToken: nextPageToken },
      });
      if (!dryRun) {
        const nextConfig: Record<string, unknown> = { ...config };
        if (nextPageToken) {
          nextConfig.youtube_sync_cursor = { pageToken: nextPageToken, updatedAt: report.finishedAt };
        } else {
          delete nextConfig.youtube_sync_cursor;
        }
        await updateIntegration(identity.orgId, integrationId, { config: nextConfig });
      }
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
            hasMore: Boolean(nextPageToken),
          },
        });
      }
      if (!dryRun) await setIntegrationStatus(identity.orgId, integrationId, 'connected');
      return {
        body: {
          connector: 'youtube',
          sync: report,
          nextPageToken,
          hasMore: Boolean(nextPageToken),
          persistedTo: persistTarget,
          items: processed,
        },
      };
    } catch (error) {
      const appError = toAppError(error);
      tracker.error(appError.code, appError.expose ? appError.message : 'internal error');
      if (!dryRun && durableRunCreated) {
        await finishIntegrationSyncRun(syncRun, {
          status: 'failed',
          finishedAt: new Date().toISOString(),
          recordsFetched: tracker.counts.fetched,
          recordsPersisted: tracker.counts.persisted,
          errorCode: appError.code,
          errorMessage: appError.expose ? appError.message : 'YouTube synchronization failed.',
          metadata: { normalized: tracker.counts.normalized, analyzed: tracker.counts.analyzed, skipped: tracker.counts.skipped },
        }).catch(() => log.error('sync.run_finalization_failed', { runId: tracker.runId, integrationId }));
      }
      tracker.finish();
      throw error;
    }
  },
});
