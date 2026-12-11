import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildInboxStageFailurePatch, shouldGenerateInboxReplyDraft } from '../../server/lib/inbox-stage-state.ts';

describe('Inbox AI stage failure transitions', () => {
  it('keeps completed analysis when reply generation fails and can retry', () => {
    assert.deepEqual(buildInboxStageFailurePatch('full', true, false), {
      analysis_status: 'completed', reply_status: 'retryable_failed',
    });
  });

  it('keeps completed analysis when reply generation reaches terminal failure', () => {
    assert.deepEqual(buildInboxStageFailurePatch('full', true, true), {
      analysis_status: 'completed', reply_status: 'terminal_failed',
    });
  });

  it('marks both stages retryable when analysis itself fails', () => {
    assert.deepEqual(buildInboxStageFailurePatch('full', false, false), {
      analysis_status: 'retryable_failed', reply_status: 'retryable_failed',
    });
  });

  it('marks both stages terminal when analysis fails permanently', () => {
    assert.deepEqual(buildInboxStageFailurePatch('full', false, true), {
      analysis_status: 'terminal_failed', reply_status: 'terminal_failed',
    });
  });

  it('never changes reply state for analysis-only jobs', () => {
    assert.deepEqual(buildInboxStageFailurePatch('analysis_only', false, false), {
      analysis_status: 'retryable_failed',
    });
    assert.deepEqual(buildInboxStageFailurePatch('analysis_only', true, true), {
      analysis_status: 'completed',
    });
  });
});

describe('Inbox AI draft reuse', () => {
  it('reuses an existing draft rather than generating and overwriting it', () => {
    assert.equal(shouldGenerateInboxReplyDraft({ id: 'draft-1', body: 'human-edited draft' }), false);
  });

  it('generates only when no draft exists', () => {
    assert.equal(shouldGenerateInboxReplyDraft(null), true);
    assert.equal(shouldGenerateInboxReplyDraft(undefined), true);
  });
});
