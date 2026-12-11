import { requireSourcesAuth } from '../lib/auth.ts';
import { optionalEnv } from '../lib/env.ts';
import { AppError, badRequest, configError } from '../lib/errors.ts';
import { createHandler, readRequestBody } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeFeedbackWithAI, getFeedbackAnalysisCacheIdentity, answerWorkspaceQuestion, answerWorkspaceQuestionWithArtifact, getAIProviderStatus, inferChatArtifactFormat, isDirectTextBatch, isWorkspaceFeedbackIntent } from '../lib/ai-engine.ts';
import type { AiAnalysis, AiAnalysisDetails, NormalizedFeedback } from '../lib/types.ts';
import { retrieveKnowledgeEvidence } from '../lib/knowledge.ts';

type FeedbackRow = {
  id: number; organization_id: string; source: string; channel: string; external_id: string;
  author_name: string; author_handle: string | null; subject: string | null; text: string;
  rating: number | null; url: string | null; language: string | null; metadata: Record<string, unknown> | null;
  created_at: string; received_at: string; synced_at?: string;
  topics?: string[] | null;
  sentiment_label?: string | null; sentiment_score?: number | null; category?: string | null;
  urgency_level?: string | null; summary?: string | null; urgency_score?: number | null; urgency_reasons?: unknown;
  confidence?: number | null; analysis_details?: unknown; analysis_model?: string | null;
  analysis_schema_version?: string | null;
};

function backendConfig() {
  const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url) throw configError('SUPABASE_URL');
  if (!key) throw configError('SUPABASE_SERVICE_ROLE_KEY');
  return { url, key };
}

function postgrestExactFilter(value: string): string {
  // PostgREST reserves commas, parentheses, quotes and backslashes in filter grammar.
  // Quote the value and escape embedded quotes/backslashes before URLSearchParams encodes it.
  return 'eq."' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function feedbackSelect() {
  return ['id','organization_id','source','channel','external_id','author_name','author_handle','subject','text','rating','url','language','metadata','created_at','received_at','synced_at','topics','sentiment_label','sentiment_score','category','urgency_level','summary','urgency_score','urgency_reasons','confidence','analysis_details','analysis_model','analysis_schema_version'].join(',');
}

function requestedFeedbackId(message: string): number | null {
  const match = message.match(/\bfeedback\s*(?:id|#)\s*[:#-]?\s*(\d+)\b|\bid\s*[:#-]?\s*(\d+)\b/i);
  const value = match?.[1] ?? match?.[2];
  if (!value) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function suppliedOriginalText(message: string): string | null {
  const match = message.match(/(?:texto\s+original|original\s+text)\s*:\s*[“"]([^”"]{1,4000})[”"]/i);
  return match?.[1]?.trim() || null;
}

export function sanitizeAIAnalysisDetails(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return undefined;
  if (typeof value === 'string') return redactAIText(value, 500);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 20)
    .map((item) => sanitizeAIAnalysisDetails(item, depth + 1))
    .filter((item) => item !== undefined);
  if (typeof value !== 'object') return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
    if (/author|email|phone|url|handle|user.?id|organization.?id/i.test(key)) continue;
    const safe = sanitizeAIAnalysisDetails(item, depth + 1);
    if (safe !== undefined) output[key] = safe;
  }
  return output;
}

export function mapFeedbackContext(item: Record<string, unknown>): Record<string, unknown> {
  return {
    id: item.id, source: item.source, channel: item.channel, subject: redactAIText(item.subject),
    text: redactAIText(item.text), rating: item.rating, sentiment: item.sentiment_label,
    category: item.category, urgency: item.urgency_level, urgencyScore: item.urgency_score,
    urgencyReasons: sanitizeAIAnalysisDetails(item.urgency_reasons), sentimentScore: item.sentiment_score,
    confidence: item.confidence, summary: redactAIText(item.summary), createdAt: item.created_at,
    analysisDetails: sanitizeAIAnalysisDetails(item.analysis_details), analysisModel: item.analysis_model,
    analysisSchemaVersion: item.analysis_schema_version,
    ...(typeof item.recordVerified === 'boolean' ? { recordVerified: item.recordVerified } : {}),
    ...(typeof item.evidenceOrigin === 'string' ? { evidenceOrigin: item.evidenceOrigin } : {}),
  };
}

export function redactAIText(value: unknown, maxLength: number | null = 900): string {
  const redacted = (typeof value === 'string' ? value : '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email redacted]')
    .replace(/https?:\/\/\S+/gi, '[link redacted]')
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[phone redacted]');
  return maxLength === null ? redacted : redacted.slice(0, maxLength);
}

function normalize(row: FeedbackRow): NormalizedFeedback {
  return {
    id: String(row.id), dedupeKey: row.source + ':' + row.external_id, source: row.source, channel: row.channel,
    externalId: row.external_id, author: { name: row.author_name, ...(row.author_handle ? { handle: row.author_handle } : {}) },
    ...(row.subject ? { subject: row.subject } : {}), text: row.text, ...(row.rating !== null ? { rating: Number(row.rating) } : {}),
    ...(row.url ? { url: row.url } : {}), ...(row.language ? { language: row.language } : {}),
    createdAt: row.created_at, receivedAt: row.received_at, metadata: row.metadata ?? {},
  };
}

async function loadFeedback(orgId: string, id: number, deadlineAt: number, log: Parameters<Parameters<typeof createHandler>[0]['handle']>[0]['log']): Promise<FeedbackRow> {
  const { url, key } = backendConfig();
  const query = new URLSearchParams({
    organization_id: 'eq.' + orgId, id: 'eq.' + id, select: feedbackSelect(), limit: '1',
  });
  const result = await fetchJson<FeedbackRow[]>({
    upstream: 'Supabase', url: url + '/rest/v1/feedback?' + query.toString(),
    headers: { apikey: key, authorization: 'Bearer ' + key }, deadlineAt, log,
  });
  const row = result.data?.[0];
  if (!row) throw new AppError(404, 'FEEDBACK_NOT_FOUND', 'Feedback was not found in this workspace.', { retryable: false });
  return row;
}

export default createHandler({
  name: 'ai.engine',
  methods: ['GET', 'POST'],
  auth: 'none',
  async handle({ req, deadlineAt, log }) {
    if (req.method === 'GET') {
      const identity = await requireSourcesAuth(req);
      return { body: { providers: getAIProviderStatus(), organizationId: identity.orgId } };
    }

    // Chat is read-only and may be used by viewers; authorization is enforced per action below.
    const identity = await requireSourcesAuth(new Request(req.url, { method: 'GET', headers: req.headers }));
    const raw = await readRequestBody(req, 32_768);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw badRequest('INVALID_JSON', 'Request body must be valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('INVALID_REQUEST', 'Request body must be a JSON object.');
    const input = body as Record<string, unknown>;
    const action = input.action;

    if (action === 'analyze') {
      if (identity.role === 'viewer') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Viewer role cannot trigger AI processing.', { retryable: false });
      const id = typeof input.feedbackId === 'string' ? Number(input.feedbackId) : input.feedbackId;
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw badRequest('INVALID_FEEDBACK_ID', 'A valid feedbackId is required.');
      const row = await loadFeedback(identity.orgId, Number(id), deadlineAt, log);
      const normalized = normalize(row);
      const cacheIdentity = getFeedbackAnalysisCacheIdentity(normalized, identity.orgId);
      const detailsRecord = row.analysis_details && typeof row.analysis_details === 'object' && !Array.isArray(row.analysis_details)
        ? row.analysis_details as Record<string, unknown> : {};
      const cacheRecord = detailsRecord.processingCache && typeof detailsRecord.processingCache === 'object'
        ? detailsRecord.processingCache as Record<string, unknown> : null;
      const cacheAgeMs = cacheRecord && typeof cacheRecord.cachedAt === 'string'
        ? Date.now() - Date.parse(cacheRecord.cachedAt) : Number.POSITIVE_INFINITY;
      const cacheValid = Boolean(
        input.forceReanalysis !== true && cacheRecord && cacheRecord.fingerprint === cacheIdentity.fingerprint &&
        cacheRecord.model === cacheIdentity.model && cacheRecord.schemaVersion === cacheIdentity.schemaVersion &&
        cacheRecord.promptVersion === cacheIdentity.promptVersion && Number.isFinite(cacheAgeMs) &&
        cacheAgeMs >= 0 && cacheAgeMs <= 7 * 24 * 60 * 60 * 1000 &&
        row.analysis_schema_version === cacheIdentity.schemaVersion &&
        row.analysis_model?.endsWith('/' + cacheIdentity.model) &&
        row.sentiment_label && row.category && row.urgency_level && row.summary &&
        typeof row.urgency_score === 'number' && typeof row.confidence === 'number'
      );
      let analysis: AiAnalysis;
      if (cacheValid) {
        const analysisDetails = { ...detailsRecord };
        delete analysisDetails.processingRouting;
        delete analysisDetails.processingTelemetry;
        delete analysisDetails.processingCache;
        analysis = {
          model: row.analysis_model!,
          schemaVersion: row.analysis_schema_version!,
          sentiment: { label: row.sentiment_label as AiAnalysis['sentiment']['label'], score: Number(row.sentiment_score ?? 0) },
          category: row.category!,
          topics: Array.isArray(row.topics) ? row.topics : [],
          urgency: {
            score: Number(row.urgency_score),
            level: row.urgency_level as AiAnalysis['urgency']['level'],
            inboxLevel: row.urgency_level === 'critical' || row.urgency_level === 'high' ? 'high' : row.urgency_level === 'medium' ? 'medium' : 'low',
            reasons: Array.isArray(row.urgency_reasons) ? row.urgency_reasons.filter((v): v is string => typeof v === 'string') : [],
          },
          confidence: Number(row.confidence),
          summary: row.summary!,
          processedAt: typeof cacheRecord?.cachedAt === 'string' ? cacheRecord.cachedAt : new Date().toISOString(),
          processingMs: 0,
          ...(Object.keys(analysisDetails).length ? { details: analysisDetails as AiAnalysisDetails } : {}),
          ...(detailsRecord.processingRouting && typeof detailsRecord.processingRouting === 'object' ? { routing: detailsRecord.processingRouting as AiAnalysis['routing'] } : {}),
          ...(detailsRecord.processingTelemetry && typeof detailsRecord.processingTelemetry === 'object' ? { telemetry: detailsRecord.processingTelemetry as AiAnalysis['telemetry'] } : {}),
        };
      } else {
        analysis = await analyzeFeedbackWithAI(normalized, deadlineAt, identity.orgId);
      }
      if (!cacheValid) {
        const { url, key } = backendConfig();
        const query = new URLSearchParams({ id: 'eq.' + row.id, organization_id: 'eq.' + identity.orgId });
        // Compare every field used to construct the analysis prompt. If feedback changed
        // while the provider was running, do not persist a stale result over the edit.
        for (const [field, value] of Object.entries({
          source: row.source, channel: row.channel, subject: row.subject, text: row.text,
          rating: row.rating, language: row.language,
        })) query.set(field, value === null || value === undefined ? 'is.null' : postgrestExactFilter(String(value)));
        const persisted = await fetchJson<FeedbackRow[]>({
          upstream: 'Supabase', url: url + '/rest/v1/feedback?' + query.toString(), method: 'PATCH',
          headers: { apikey: key, authorization: 'Bearer ' + key, prefer: 'return=representation' },
          body: {
            sentiment_label: analysis.sentiment.label, sentiment_score: analysis.sentiment.score,
            category: analysis.category, topics: analysis.topics, urgency_score: analysis.urgency.score,
            urgency_level: analysis.urgency.level, urgency_reasons: analysis.urgency.reasons,
            confidence: analysis.confidence, summary: analysis.summary, analysis_model: analysis.model,
            analysis_schema_version: analysis.schemaVersion, analysis_details: { ...(analysis.details ?? {}), ...(analysis.routing ? { processingRouting: analysis.routing } : {}), ...(analysis.telemetry ? { processingTelemetry: analysis.telemetry } : {}), processingCache: { fingerprint: cacheIdentity.fingerprint, model: cacheIdentity.model, schemaVersion: cacheIdentity.schemaVersion, promptVersion: cacheIdentity.promptVersion, cachedAt: new Date().toISOString(), ttlSeconds: 604800 } },
            synced_at: new Date().toISOString(),
          },
          deadlineAt, log,
        });
        if (!Array.isArray(persisted.data) || persisted.data.length !== 1) {
          throw new AppError(409, 'FEEDBACK_CHANGED_DURING_ANALYSIS', 'This feedback changed while its analysis was running. Please run the analysis again.', { retryable: true });
        }
      }
      return { body: { analysis, feedbackId: String(row.id), persisted: true, cache: { hit: cacheValid, ttlSeconds: 604800 } } };
    }

    if (action === 'chat') {
      const message = typeof input.message === 'string' ? input.message.trim() : '';
      if (!message || message.length > 12000) throw badRequest('INVALID_MESSAGE', 'Message must contain 1–12,000 characters.');
      const history = Array.isArray(input.history) ? input.history.slice(-8).flatMap((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
        const item = entry as Record<string, unknown>;
        if ((item.role !== 'user' && item.role !== 'ai') || typeof item.content !== 'string') return [];
        const content = redactAIText(item.content, 1200).trim();
        return content ? [{ role: item.role, content }] : [];
      }) : [];
      const requestedFormat = input.requestedFormat;
      if (requestedFormat !== undefined && requestedFormat !== 'csv' && requestedFormat !== 'xlsx' && requestedFormat !== 'pdf' && requestedFormat !== 'pptx') {
        throw badRequest('INVALID_ARTIFACT_FORMAT', 'Chat export format must be csv, xlsx, pdf or pptx.');
      }
      // The plus control is optional: natural-language file requests infer a safe default.
      const historyText = history.map((item) => item.content).join('\n');
      const artifactFormat = (requestedFormat as 'csv' | 'xlsx' | 'pdf' | 'pptx' | undefined) ?? inferChatArtifactFormat(message) ?? inferChatArtifactFormat(historyText && /\b(isso|este|esse|this|that|it|arquivo|documento|relatorio|apresentacao)\b/i.test(message) ? historyText + '\n' + message : '');
      // General conversations should not be biased by, or needlessly load, workspace feedback.
      const feedbacks: Array<Record<string, unknown>> = [];
      let totalFeedbackCount: number | null = null;
      const workspaceQuery = !isDirectTextBatch(message) && (Boolean(artifactFormat) || isWorkspaceFeedbackIntent(message));
      const targetFeedbackId = requestedFeedbackId(message);
      if (targetFeedbackId !== null) {
        try {
          const row = await loadFeedback(identity.orgId, targetFeedbackId, deadlineAt, log);
          feedbacks.push({
            id: row.id, source: row.source, channel: row.channel, subject: redactAIText(row.subject),
            text: redactAIText(row.text), rating: row.rating, created_at: row.created_at,
            sentiment_label: row.sentiment_label, sentiment_score: row.sentiment_score,
            category: row.category, urgency_level: row.urgency_level, urgency_score: row.urgency_score,
            urgency_reasons: sanitizeAIAnalysisDetails(row.urgency_reasons), confidence: row.confidence,
            summary: row.summary, analysis_details: sanitizeAIAnalysisDetails(row.analysis_details),
            analysis_model: row.analysis_model, analysis_schema_version: row.analysis_schema_version,
            recordVerified: true,
          });
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'FEEDBACK_NOT_FOUND') throw error;
          const originalText = suppliedOriginalText(message);
          if (!originalText) throw error;
          feedbacks.push({
            id: targetFeedbackId, text: redactAIText(originalText),
            recordVerified: false, evidenceOrigin: 'user_supplied_text',
          });
        }
      } else if (workspaceQuery) {
        const { url, key } = backendConfig();
        const query = new URLSearchParams({
          organization_id: 'eq.' + identity.orgId, select: 'id,source,channel,subject,text,rating,sentiment_label,sentiment_score,category,urgency_level,urgency_score,urgency_reasons,confidence,summary,analysis_details,analysis_model,analysis_schema_version,created_at',
          order: 'created_at.desc', limit: '50',
        });
        const result = await fetchJson<Array<Record<string, unknown>>>({
          upstream: 'Supabase', url: url + '/rest/v1/feedback?' + query.toString(),
          headers: { apikey: key, authorization: 'Bearer ' + key, prefer: 'count=exact' }, deadlineAt, log,
        });
        feedbacks.push(...(Array.isArray(result.data) ? result.data : []));
        const contentRange = result.headers.get('content-range');
        const totalMatch = contentRange?.match(/\/(\d+|\*)$/);
        totalFeedbackCount = totalMatch?.[1] && totalMatch[1] !== '*' ? Number(totalMatch[1]) : null;
      }
      const sampleDates = feedbacks
        .map((item) => typeof item.created_at === 'string' ? item.created_at : null)
        .filter((value): value is string => Boolean(value))
        .sort();
      const verifiedSingleRecord = targetFeedbackId !== null && feedbacks[0]?.recordVerified === true;
      const userSuppliedSingleRecord = targetFeedbackId !== null && feedbacks[0]?.recordVerified === false;
      const scope = verifiedSingleRecord ? 'single_verified_record'
        : userSuppliedSingleRecord ? 'single_user_supplied_text'
        : workspaceQuery ? 'recent_sample' : 'none';
      const knowledgeEvidence = await retrieveKnowledgeEvidence(message, identity.orgId, deadlineAt, log);
      const context = {
        workspaceId: identity.orgId,
        knowledgeEvidence,
        conversationHistory: history,
        scope,
        feedbackCountInContext: feedbacks.length,
        totalFeedbackCount: workspaceQuery ? totalFeedbackCount : null,
        sampleIsComplete: workspaceQuery && totalFeedbackCount !== null ? totalFeedbackCount <= feedbacks.length : false,
        sampleLimit: workspaceQuery ? 50 : null,
        sampleDateRange: sampleDates.length ? { oldest: sampleDates[0], newest: sampleDates[sampleDates.length - 1] } : null,
        note: verifiedSingleRecord
          ? 'Exactly one record was retrieved from this organization by ID and is verified. No other records or history are included.'
          : userSuppliedSingleRecord
            ? 'The ID was not found in this organization. The accompanying text was supplied by the user and is not a verified workspace record.'
            : workspaceQuery
              ? 'The supplied records are up to 50 most recent feedbacks. totalFeedbackCount is the exact organization-wide count when available. Content analysis applies only to this recent sample unless sampleIsComplete is true.'
              : 'No workspace feedback was loaded; answer general questions without implying workspace evidence.',
        feedbacks: feedbacks.map(mapFeedbackContext),
      };
      if (artifactFormat) {
        if (identity.role === 'viewer') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Viewer role can use chat but cannot create files.', { retryable: false });
        const response = await answerWorkspaceQuestionWithArtifact(redactAIText(message, null), context, deadlineAt, artifactFormat);
        return { body: {
          answer: response.answer, model: response.model, evidenceCount: feedbacks.length, evidenceScope: scope,
          evidenceMeta: { totalFeedbackCount: context.totalFeedbackCount, sampleIsComplete: context.sampleIsComplete, sampleDateRange: context.sampleDateRange },
          artifact: { format: artifactFormat, title: response.document.title, summary: response.summary, document: response.document },
        } };
      }
      const response = await answerWorkspaceQuestion(redactAIText(message, null), context, deadlineAt);
      return { body: { answer: response.answer, model: response.model, evidenceCount: feedbacks.length, evidenceScope: scope, evidenceMeta: { totalFeedbackCount: context.totalFeedbackCount, sampleIsComplete: context.sampleIsComplete, sampleDateRange: context.sampleDateRange } } };
    }

    throw badRequest('UNKNOWN_AI_ACTION', 'Supported actions are analyze and chat.');
  },
});
