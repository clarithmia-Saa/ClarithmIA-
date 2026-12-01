import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AppError } from '../../server/lib/errors.ts';
import { fetchJson } from '../../server/lib/http-client.ts';

describe('X API credits depleted handling', () => {
  it('returns a non-retryable actionable error for X 402 credits-depleted', async () => {
    let calls = 0;
    let sleeps = 0;
    const log = {
      debug() {}, info() {}, warn() {}, error() {},
      child() { return log; },
    };

    await assert.rejects(
      fetchJson({
        upstream: 'X API mentions',
        url: 'https://api.x.com/2/users/123/mentions',
        deadlineAt: Date.now() + 10_000,
        log,
        retries: 3,
        sleep: async () => { sleeps += 1; },
        fetchImpl: async () => {
          calls += 1;
          return new Response(JSON.stringify({
            detail: 'credits depleted',
            status: 402,
            title: 'Payment Required',
            type: 'https://api.x.com/2/problems/credits-depleted',
          }), {
            status: 402,
            headers: { 'content-type': 'application/problem+json' },
          });
        },
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.status, 402);
        assert.equal(error.code, 'X_API_CREDITS_DEPLETED');
        assert.equal(error.retryable, false);
        assert.match(error.message, /X Developer app has run out of API credits/i);
        assert.equal((error.details as Record<string, unknown>)?.reason, 'credits_depleted');
        return true;
      },
    );

    assert.equal(calls, 1, 'credit-depleted responses must not be retried');
    assert.equal(sleeps, 0, 'credit-depleted responses must not enter backoff');
  });

  it('does not classify unrelated provider 402 responses as X credit depletion', async () => {
    await assert.rejects(
      fetchJson({
        upstream: 'Other API',
        url: 'https://example.com',
        deadlineAt: Date.now() + 10_000,
        log: (() => {
          const log = {
            debug() {}, info() {}, warn() {}, error() {},
            child() { return log; },
          };
          return log;
        })(),
        retries: 0,
        fetchImpl: async () => new Response(JSON.stringify({ detail: 'credits depleted' }), { status: 402 }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'UPSTREAM_ERROR');
        return true;
      },
    );
  });
});
