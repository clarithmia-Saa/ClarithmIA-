import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeXPost } from '../../server/lib/normalize.ts';

describe('X post normalization', () => {
  it('includes the connected account own posts for content analytics', async () => {
    const result = await normalizeXPost({
      id: '1900000000000000001',
      text: 'Our latest product update',
      author_id: '123456789',
      created_at: '2026-11-19T12:00:00.000Z',
      public_metrics: { like_count: 12, reply_count: 3, repost_count: 4 },
    }, new Map([['123456789', {
      id: '123456789', username: 'clarithmia', name: 'ClarithmIA',
      public_metrics: { followers_count: 250 },
    }]]), {
      ownUserId: '123456789',
      receivedAt: '2026-11-19T12:05:00.000Z',
    });

    assert.ok(!('skip' in result));
    if ('skip' in result) return;
    assert.equal(result.source, 'x');
    assert.equal(result.externalId, '1900000000000000001');
    assert.equal(result.author.handle, '@clarithmia');
    assert.equal(result.url, 'https://x.com/clarithmia/status/1900000000000000001');
    assert.equal(result.metadata.isOwnPost, true);
    assert.deepEqual(result.metadata.publicMetrics, {
      like_count: 12, reply_count: 3, repost_count: 4,
    });
  });

  it('still skips records without IDs, text, or valid timestamps', async () => {
    const users = new Map();
    const ctx = { ownUserId: '123456789', receivedAt: '2026-11-19T12:05:00.000Z' };
    assert.deepEqual(await normalizeXPost({ text: 'missing id' }, users, ctx), { skip: 'missing_id' });
    assert.deepEqual(await normalizeXPost({ id: '1', text: ' ' }, users, ctx), { skip: 'empty_text' });
    assert.deepEqual(await normalizeXPost({ id: '2', text: 'valid text', created_at: 'not-a-date' }, users, ctx), { skip: 'invalid_date' });
  });
});
