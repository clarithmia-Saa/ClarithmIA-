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
