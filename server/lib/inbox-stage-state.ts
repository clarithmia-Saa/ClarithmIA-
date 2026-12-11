export type InboxJobMode = 'full' | 'analysis_only';

export type InboxStageFailurePatch = {
  analysis_status?: 'completed' | 'retryable_failed' | 'terminal_failed';
  reply_status?: 'retryable_failed' | 'terminal_failed';
};

/**
 * Builds the stage-state update for a failed job without crossing stage
 * boundaries. A completed analysis stays completed when reply generation fails.
 */
export function buildInboxStageFailurePatch(
  jobMode: InboxJobMode,
  analysisComplete: boolean,
  terminal: boolean,
): InboxStageFailurePatch {
  const failure = terminal ? 'terminal_failed' : 'retryable_failed';
  if (jobMode === 'analysis_only') {
    return { analysis_status: analysisComplete ? 'completed' : failure };
  }
  return analysisComplete
    ? { analysis_status: 'completed', reply_status: failure }
    : { analysis_status: failure, reply_status: failure };
}

/** Existing AI drafts are authoritative: do not replace potentially human-edited text. */
export function shouldGenerateInboxReplyDraft(
  existingDraft: { id: string; body: string } | null | undefined,
): boolean {
  return !existingDraft?.id;
}

export type InboxReplyUrgency = 'low' | 'medium' | 'high' | 'critical';
export type InboxReplyIntent = 'complaint' | 'question' | 'praise' | 'feature_request' | 'cancellation' | 'other' | null | undefined;
export type InboxReplyEligibilityReason = 'eligible' | 'not_required' | 'subscription_inactive' | 'unknown_plan' | 'plan_mapping_pending' | 'urgency_not_covered';
export interface InboxReplyEligibility { eligible: boolean; reason: InboxReplyEligibilityReason; }

/** Server-side plan/urgency gate. Legacy Ultra stays blocked until its Business mapping is approved. */
export function evaluateInboxReplyEligibility(input: {
  planCode: string | null | undefined;
  subscriptionStatus: string | null | undefined;
  planActive: boolean;
  urgency: InboxReplyUrgency;
  intent: InboxReplyIntent;
  explicitDraftReplyRecommendation?: boolean;
}): InboxReplyEligibility {
  const needsReply = input.explicitDraftReplyRecommendation === true ||
    input.intent === 'complaint' || input.intent === 'question' ||
    input.intent === 'feature_request' || input.intent === 'cancellation';
  if (!needsReply) return { eligible: false, reason: 'not_required' };
  if (input.subscriptionStatus !== 'active' && input.subscriptionStatus !== 'trialing') return { eligible: false, reason: 'subscription_inactive' };
  if (!input.planCode || !input.planActive) return { eligible: false, reason: 'unknown_plan' };
  if (input.planCode === 'ultra') return { eligible: false, reason: 'plan_mapping_pending' };
  const allowed: Record<string, InboxReplyUrgency[]> = {
    free: ['low', 'medium'], pro: ['low', 'medium', 'high'], business: ['low', 'medium', 'high', 'critical'],
  };
  const levels = allowed[input.planCode];
  if (!levels) return { eligible: false, reason: 'unknown_plan' };
  if (!levels.includes(input.urgency)) return { eligible: false, reason: 'urgency_not_covered' };
  return { eligible: true, reason: 'eligible' };
}
