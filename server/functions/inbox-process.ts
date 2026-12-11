import { optionalEnv } from '../lib/env.ts';
import { AppError, configError } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { analyzeFeedbackWithAI, generateInboxReply } from '../lib/ai-engine.ts';
import type { NormalizedFeedback } from '../lib/types.ts';
import { restorePersistedAnalysis } from '../lib/inbox-analysis.ts';
import { buildInboxStageFailurePatch, evaluateInboxReplyEligibility, shouldGenerateInboxReplyDraft } from '../lib/inbox-stage-state.ts';

type Job = { id: string; organization_id: string; feedback_id: number; attempt_count: number; job_mode: 'full' | 'analysis_only' };
type FeedbackRow = {
  id: number; organization_id: string; source: string; channel: string; external_id: string;
  author_name: string; author_handle: string | null; subject: string | null; text: string;
  rating: number | null; url: string | null; language: string | null; metadata: Record<string, unknown> | null;
  created_at: string; received_at: string;
  sentiment_label: 'positive' | 'neutral' | 'negative' | 'mixed' | null;
  sentiment_score: number | null; category: string | null; topics: string[] | null;
  urgency_score: number | null; urgency_level: 'low' | 'medium' | 'high' | 'critical' | null;
  urgency_reasons: string[] | null; confidence: number | null; summary: string | null;
  analysis_model: string | null; analysis_schema_version: string | null;
  analysis_details: Record<string, unknown> | null; synced_at: string | null;
  analysis_status: 'pending' | 'processing' | 'completed' | 'retryable_failed' | 'terminal_failed';
  reply_status: 'not_required' | 'not_eligible' | 'pending' | 'processing' | 'draft_available' | 'retryable_failed' | 'terminal_failed';
};

function backendConfig() {
  const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw configError('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  return { url, key };
}

function normalize(row: FeedbackRow): NormalizedFeedback {
  return {
    id: String(row.id), dedupeKey: row.source + ':' + row.external_id, source: row.source, channel: row.channel,
    externalId: row.external_id, author: { name: row.author_name, ...(row.author_handle ? { handle: row.author_handle } : {}) },
    ...(row.subject ? { subject: row.subject } : {}), text: row.text,
    ...(row.rating !== null ? { rating: Number(row.rating) } : {}),
    ...(row.url ? { url: row.url } : {}), ...(row.language ? { language: row.language } : {}),
    createdAt: row.created_at, receivedAt: row.received_at, metadata: row.metadata ?? {},
  };
}

export default createHandler({
  name: 'inbox.ai.process',
  methods: ['POST'],
  auth: 'none',
  cors: false,
  async handle({ req, deadlineAt, log }) {
    const secret = optionalEnv('INBOX_WORKER_SECRET');
    if (!secret) throw new AppError(503, 'INBOX_WORKER_NOT_CONFIGURED', 'Inbox worker authentication is not configured.', { retryable: true });
    if (req.headers.get('authorization') !== 'Bearer ' + secret) {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid worker credential is required.', { retryable: false });
    }
    const { url, key } = backendConfig();
    const headers = { apikey: key, authorization: 'Bearer ' + key };
    const claimed = await fetchJson<Job[]>({
      upstream: 'Supabase', url: url + '/rest/v1/rpc/claim_inbox_ai_jobs',
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: { p_limit: 1 }, deadlineAt, log,
    });
    const jobs = Array.isArray(claimed.data) ? claimed.data : [];
    let completed = 0;
    let failed = 0;
    for (const job of jobs) {
      let analysisComplete = false;
      try {
        const query = new URLSearchParams({
          id: 'eq.' + job.feedback_id, organization_id: 'eq.' + job.organization_id,
          select: 'id,organization_id,source,channel,external_id,author_name,author_handle,subject,text,rating,url,language,metadata,created_at,received_at,sentiment_label,sentiment_score,category,topics,urgency_score,urgency_level,urgency_reasons,confidence,summary,analysis_model,analysis_schema_version,analysis_details,synced_at,analysis_status,reply_status',
          limit: '1',
        });
        const loaded = await fetchJson<FeedbackRow[]>({
          upstream: 'Supabase', url: url + '/rest/v1/feedback?' + query.toString(), headers, deadlineAt, log,
        });
        const row = loaded.data?.[0];
        if (!row) {
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_jobs?id=eq.' + job.id, method: 'PATCH',
            headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { status: 'completed', completed_at: new Date().toISOString(), locked_at: null, lease_expires_at: null }, deadlineAt, log });
          completed += 1;
          continue;
        }
        const item = normalize(row);
        const settingsQuery = new URLSearchParams({ organization_id: 'eq.' + job.organization_id, select: 'language', limit: '1' });
        const workspaceSettings = await fetchJson<Array<{ language?: string }>>({
          upstream: 'Supabase', url: url + '/rest/v1/organization_settings?' + settingsQuery.toString(), headers, deadlineAt, log,
        });
        const outputLanguage = workspaceSettings.data?.[0]?.language === 'pt' ? 'pt' : 'en';
        // Analysis and reply generation are separate logical stages. A reply-stage retry
        // reuses a complete analysis persisted with the current schema instead of calling Gemini again.
        const persistedAnalysis = restorePersistedAnalysis(row);
        if (!persistedAnalysis) {
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: job.job_mode === 'full' ? { analysis_status: 'processing', reply_status: 'pending' } : { analysis_status: 'processing' }, deadlineAt, log });
        }
        const analysis = persistedAnalysis ?? await analyzeFeedbackWithAI(item, deadlineAt, job.organization_id, outputLanguage);
        if (persistedAnalysis) {
          analysisComplete = true;
          if (row.analysis_status !== 'completed') {
            await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
              method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
              body: { analysis_status: 'completed' }, deadlineAt, log });
          }
          log.info('inbox.ai.analysis_reused', { jobId: job.id, organizationId: job.organization_id, feedbackId: row.id, model: analysis.model });
        } else {
          await fetchJson({
            upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: {
              sentiment_label: analysis.sentiment.label, sentiment_score: analysis.sentiment.score,
              category: analysis.category, topics: analysis.topics, urgency_score: analysis.urgency.score,
              urgency_level: analysis.urgency.level, urgency_reasons: analysis.urgency.reasons,
              confidence: analysis.confidence, summary: analysis.summary, analysis_model: analysis.model,
              analysis_schema_version: analysis.schemaVersion, analysis_details: analysis.details ?? {},
              analysis_status: 'completed', synced_at: new Date().toISOString(),
            }, deadlineAt, log,
          });
          analysisComplete = true;
        }
        if (job.job_mode === 'analysis_only') {
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_jobs?id=eq.' + job.id, method: 'PATCH',
            headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { status: 'completed', completed_at: new Date().toISOString(), locked_at: null, lease_expires_at: null, last_error: null }, deadlineAt, log });
          completed += 1;
          continue;
        }
        // Resolve subscription from the job tenant on the server; never trust browser plan state.
        const subscriptionQuery = new URLSearchParams({
          organization_id: 'eq.' + job.organization_id, select: 'plan_code,status', limit: '1',
        });
        const subscriptionResult = await fetchJson<Array<{ plan_code: string; status: string }>>({
          upstream: 'Supabase', url: url + '/rest/v1/organization_subscriptions?' + subscriptionQuery.toString(),
          headers, deadlineAt, log,
        });
        const subscription = subscriptionResult.data?.[0] ?? null;
        let planActive = false;
        if (subscription?.plan_code) {
          const planQuery = new URLSearchParams({ code: 'eq.' + subscription.plan_code, select: 'is_active', limit: '1' });
          const planResult = await fetchJson<Array<{ is_active: boolean }>>({
            upstream: 'Supabase', url: url + '/rest/v1/billing_plans?' + planQuery.toString(), headers, deadlineAt, log,
          });
          planActive = planResult.data?.[0]?.is_active === true;
        }
        const intent = analysis.details?.intent?.label ?? null;
        const explicitDraftReplyRecommendation = analysis.details?.recommendations?.some((recommendation) => recommendation.action === 'draft_reply') === true;
        const eligibility = evaluateInboxReplyEligibility({
          planCode: subscription?.plan_code, subscriptionStatus: subscription?.status, planActive,
          urgency: analysis.urgency.level, intent, explicitDraftReplyRecommendation,
        });
        if (!eligibility.eligible) {
          const replyStatus = eligibility.reason === 'not_required' ? 'not_required' : 'not_eligible';
          await fetchJson({
            upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { reply_status: replyStatus }, deadlineAt, log,
          });
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_jobs?id=eq.' + job.id, method: 'PATCH',
            headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { status: 'completed', completed_at: new Date().toISOString(), locked_at: null, lease_expires_at: null, last_error: null }, deadlineAt, log });
          log.info('inbox.ai.reply_skipped', {
            jobId: job.id, organizationId: job.organization_id, feedbackId: row.id,
            planCode: subscription?.plan_code ?? 'missing', urgency: analysis.urgency.level, reason: eligibility.reason,
          });
          completed += 1;
          continue;
        }
        const draftQuery = new URLSearchParams({
          organization_id: 'eq.' + job.organization_id, feedback_id: 'eq.' + row.id,
          reply_type: 'eq.ai_recommended', status: 'eq.draft', select: 'id,body,context_snapshot', limit: '1',
        });
        const existingDraft = await fetchJson<Array<{ id: string; body: string; context_snapshot: Record<string, unknown> }>>({
          upstream: 'Supabase', url: url + '/rest/v1/inbox_replies?' + draftQuery.toString(), headers, deadlineAt, log,
        });
        let draftBody: string;
        let draftModel: string;
        const existingDraftRow = existingDraft.data?.[0];
        if (existingDraftRow && !shouldGenerateInboxReplyDraft(existingDraftRow)) {
          // Preserve any existing AI draft: it may already have been reviewed or edited.
          draftBody = existingDraftRow.body;
          const existingModel = existingDraftRow.context_snapshot?.model;
          draftModel = typeof existingModel === 'string' ? existingModel : 'previously-generated';
          log.info('inbox.ai.reply_draft_reused', { jobId: job.id, organizationId: job.organization_id, feedbackId: row.id });
        } else {
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { reply_status: 'processing' }, deadlineAt, log });
          const draft = await generateInboxReply(item, analysis, deadlineAt, job.organization_id);
          draftBody = draft.body;
          draftModel = draft.model;
          const contextSnapshot = { model: draft.model, analysis_model: analysis.model, generated_at: new Date().toISOString() };
          try {
            await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_replies',
              method: 'POST', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
              body: { organization_id: job.organization_id, feedback_id: row.id, reply_type: 'ai_recommended', status: 'draft', body: draftBody, context_snapshot: contextSnapshot }, deadlineAt, log });
          } catch (insertError) {
            // A concurrent worker may have inserted the authoritative draft first.
            // The unique partial index rejects our duplicate; read and reuse the winner.
            const winner = await fetchJson<Array<{ id: string; body: string; context_snapshot: Record<string, unknown> }>>({
              upstream: 'Supabase', url: url + '/rest/v1/inbox_replies?' + draftQuery.toString(), headers, deadlineAt, log,
            });
            const winningDraft = winner.data?.[0];
            if (!winningDraft) throw insertError;
            draftBody = winningDraft.body;
            const winningModel = winningDraft.context_snapshot?.model;
            draftModel = typeof winningModel === 'string' ? winningModel : 'previously-generated';
            log.info('inbox.ai.reply_draft_race_reused', { jobId: job.id, organizationId: job.organization_id, feedbackId: row.id });
          }
        }
        const suggestionQuery = new URLSearchParams({
          organization_id: 'eq.' + job.organization_id, feedback_id: 'eq.' + row.id,
          suggestion_type: 'eq.reply', status: 'eq.pending', select: 'id', limit: '1',
        });
        const existingSuggestion = await fetchJson<Array<{ id: string }>>({
          upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_suggestions?' + suggestionQuery.toString(), headers, deadlineAt, log,
        });
        const suggestionPayload = { reply: draftBody, analysis_summary: analysis.summary, analysis_model: analysis.model };
        if (existingSuggestion.data?.[0]?.id) {
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_suggestions?id=eq.' + existingSuggestion.data[0].id,
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: { payload: suggestionPayload, model_name: draftModel }, deadlineAt, log });
        } else {
          try {
            await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_suggestions',
              method: 'POST', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
              body: { organization_id: job.organization_id, feedback_id: row.id, suggestion_type: 'reply', status: 'pending', payload: suggestionPayload, model_name: draftModel }, deadlineAt, log });
          } catch (insertError) {
            // A concurrent worker may have persisted the unique pending suggestion first.
            const winner = await fetchJson<Array<{ id: string }>>({
              upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_suggestions?' + suggestionQuery.toString(), headers, deadlineAt, log,
            });
            const winningSuggestion = winner.data?.[0];
            if (!winningSuggestion?.id) throw insertError;
            await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_suggestions?id=eq.' + winningSuggestion.id,
              method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
              body: { payload: suggestionPayload, model_name: draftModel }, deadlineAt, log });
            log.info('inbox.ai.reply_suggestion_race_reused', { jobId: job.id, organizationId: job.organization_id, feedbackId: row.id });
          }
        }
        await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + row.id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
          method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: { reply_status: 'draft_available' }, deadlineAt, log });
        await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/inbox_ai_jobs?id=eq.' + job.id, method: 'PATCH',
          headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: { status: 'completed', completed_at: new Date().toISOString(), locked_at: null, lease_expires_at: null, last_error: null }, deadlineAt, log });
        completed += 1;
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message.slice(0, 500) : 'Unknown AI processing error';
        try {
          const terminal = job.attempt_count >= 5;
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/feedback?id=eq.' + job.feedback_id + '&organization_id=eq.' + encodeURIComponent(job.organization_id),
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json', prefer: 'return=minimal' },
            body: buildInboxStageFailurePatch(job.job_mode, analysisComplete, terminal),
            deadlineAt: Date.now() + 5000, log });
        } catch (stageError) {
          log.error('inbox.ai.stage_failure_persist_failed', { jobId: job.id, error: stageError instanceof Error ? stageError.message : 'unknown' });
        }
        try {
          // Failure bookkeeping must still run when the AI request consumed the
          // handler's main deadline; otherwise the job remains locked until its
          // four-minute lease expires and the retry is unnecessarily delayed.
          const recoveryDeadlineAt = Date.now() + 5000;
          await fetchJson({ upstream: 'Supabase', url: url + '/rest/v1/rpc/fail_inbox_ai_job',
            method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
            body: { p_job_id: job.id, p_error: message }, deadlineAt: recoveryDeadlineAt, log });
        } catch (retryError) {
          log.error('inbox.ai.job_retry_schedule_failed', { jobId: job.id, error: retryError instanceof Error ? retryError.message : 'unknown' });
        }
        log.warn('inbox.ai.job_failed', { jobId: job.id, organizationId: job.organization_id, error: message });
      }
    }
    log.info('inbox.ai.batch_finished', { claimed: jobs.length, completed, failed });
    return { body: { claimed: jobs.length, completed, failed } };
  },
});
