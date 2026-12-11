import type { AiAnalysis, AiAnalysisDetails, Sentiment, UrgencyLevel } from './types.ts';

const CURRENT_ANALYSIS_SCHEMA = 'clarithmia.feedback.v1';

type PersistedAnalysisRow = {
  sentiment_label: Sentiment | null;
  sentiment_score: number | null;
  category: string | null;
  topics: string[] | null;
  urgency_score: number | null;
  urgency_level: UrgencyLevel | null;
  urgency_reasons: string[] | null;
  confidence: number | null;
  summary: string | null;
  analysis_model: string | null;
  analysis_schema_version: string | null;
  analysis_details: Record<string, unknown> | null;
  synced_at: string | null;
  received_at: string;
};

/**
 * Restores only a complete analysis written by the current schema version.
 * Returning null deliberately falls back to a fresh analysis when any required
 * field is missing, malformed, or stale.
 */
export function restorePersistedAnalysis(row: PersistedAnalysisRow): AiAnalysis | null {
  const sentimentLabels: Sentiment[] = ['positive', 'neutral', 'negative', 'mixed'];
  const urgencyLevels: UrgencyLevel[] = ['low', 'medium', 'high', 'critical'];
  if (row.analysis_schema_version !== CURRENT_ANALYSIS_SCHEMA || !row.analysis_model?.trim()) return null;
  if (!row.sentiment_label || !sentimentLabels.includes(row.sentiment_label)) return null;
  if (typeof row.sentiment_score !== 'number' || !Number.isFinite(row.sentiment_score)) return null;
  if (!row.category?.trim() || !Array.isArray(row.topics) || !row.topics.every((item) => typeof item === 'string')) return null;
  if (typeof row.urgency_score !== 'number' || !Number.isFinite(row.urgency_score)) return null;
  if (!row.urgency_level || !urgencyLevels.includes(row.urgency_level)) return null;
  if (!Array.isArray(row.urgency_reasons) || !row.urgency_reasons.every((item) => typeof item === 'string')) return null;
  if (typeof row.confidence !== 'number' || !Number.isFinite(row.confidence) || !row.summary?.trim()) return null;

  const details = row.analysis_details && typeof row.analysis_details === 'object' && !Array.isArray(row.analysis_details)
    ? row.analysis_details as AiAnalysisDetails
    : undefined;
  const level = row.urgency_level;
  return {
    model: row.analysis_model,
    schemaVersion: CURRENT_ANALYSIS_SCHEMA,
    ...(details ? { details } : {}),
    sentiment: { label: row.sentiment_label, score: row.sentiment_score },
    category: row.category,
    topics: row.topics,
    urgency: {
      score: row.urgency_score,
      level,
      inboxLevel: level === 'critical' || level === 'high' ? 'high' : level === 'medium' ? 'medium' : 'low',
      reasons: row.urgency_reasons,
    },
    confidence: row.confidence,
    summary: row.summary,
    processedAt: row.synced_at ?? row.received_at,
    processingMs: 0,
  };
}
