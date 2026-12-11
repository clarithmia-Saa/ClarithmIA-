import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildInboxStageFailurePatch, evaluateInboxReplyEligibility, shouldGenerateInboxReplyDraft } from '../../server/lib/inbox-stage-state.ts';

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

describe('Inbox reply plan and urgency eligibility', () => {
  const evaluate = (planCode: string, urgency: 'low' | 'medium' | 'high' | 'critical', intent: 'complaint' | 'question' | 'praise' | 'feature_request' | 'cancellation' | 'other' = 'complaint') =>
    evaluateInboxReplyEligibility({ planCode, subscriptionStatus: 'active', planActive: true, urgency, intent });
  it('allows Free only for low and medium', () => {
    assert.equal(evaluate('free', 'low').eligible, true);
    assert.equal(evaluate('free', 'medium').eligible, true);
    assert.equal(evaluate('free', 'high').reason, 'urgency_not_covered');
    assert.equal(evaluate('free', 'critical').reason, 'urgency_not_covered');
  });
  it('allows Pro through high but blocks critical', () => {
    assert.equal(evaluate('pro', 'low').eligible, true);
    assert.equal(evaluate('pro', 'medium').eligible, true);
    assert.equal(evaluate('pro', 'high').eligible, true);
    assert.equal(evaluate('pro', 'critical').reason, 'urgency_not_covered');
  });
  it('allows Business for every urgency level', () => {
    for (const urgency of ['low', 'medium', 'high', 'critical'] as const) assert.equal(evaluate('business', urgency).eligible, true);
  });
  it('fails closed for legacy Ultra pending its Business mapping', () => {
    assert.equal(evaluate('ultra', 'critical').reason, 'plan_mapping_pending');
  });
  it('fails closed for unknown or inactive subscriptions', () => {
    assert.equal(evaluate('enterprise', 'low').reason, 'unknown_plan');
    assert.equal(evaluateInboxReplyEligibility({ planCode: 'pro', subscriptionStatus: 'past_due', planActive: true, urgency: 'low', intent: 'complaint' }).reason, 'subscription_inactive');
    assert.equal(evaluateInboxReplyEligibility({ planCode: 'pro', subscriptionStatus: 'active', planActive: false, urgency: 'low', intent: 'complaint' }).reason, 'unknown_plan');
  });
  it('skips praise and other intents unless a reply is explicitly recommended', () => {
    assert.equal(evaluate('business', 'critical', 'praise').reason, 'not_required');
    assert.equal(evaluate('business', 'critical', 'other').reason, 'not_required');
    assert.equal(evaluateInboxReplyEligibility({ planCode: 'pro', subscriptionStatus: 'active', planActive: true, urgency: 'high', intent: 'other', explicitDraftReplyRecommendation: true }).eligible, true);
  });
});
