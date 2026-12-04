import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInstagramComment } from '../../server/lib/normalize.ts';

test('normalizes Instagram comments with content origin metadata', async () => {
  const result = await normalizeInstagramComment(
    { id: 'comment-1', text: 'Ótimo conteúdo!', timestamp: '2026-11-17T12:00:00Z', username: 'cliente' },
    {
      id: 'media-1',
      caption: 'Legenda da publicação',
      media_type: 'VIDEO',
      media_product_type: 'REELS',
      thumbnail_url: 'https://cdn.example.com/thumb.jpg',
      permalink: 'https://www.instagram.com/reel/ABC123/',
      timestamp: '2026-11-16T12:00:00Z',
    },
    { accountId: '1234567890', receivedAt: '2026-11-17T12:01:00Z' },
  );
  assert.ok(!('skip' in result));
  if ('skip' in result) return;
  assert.equal(result.source, 'instagram');
  assert.equal(result.url, 'https://www.instagram.com/reel/ABC123/');
  assert.equal(result.metadata.contentTitle, 'Legenda da publicação');
  assert.equal(result.metadata.contentType, 'Reel');
  assert.equal(result.metadata.thumbnailUrl, 'https://cdn.example.com/thumb.jpg');
  assert.equal(result.metadata.contentId, 'media-1');
});

test('rejects Instagram comments without valid content', async () => {
  const result = await normalizeInstagramComment(
    { id: 'comment-2', text: 'x', timestamp: '2026-11-17T12:00:00Z' },
    { id: 'media-2', permalink: 'javascript:alert(1)' },
    { accountId: '1234567890', receivedAt: '2026-11-17T12:01:00Z' },
  );
  assert.deepEqual(result, { skip: 'empty_text' });
});