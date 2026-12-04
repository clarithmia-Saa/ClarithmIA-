import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');

test('knowledge collector is routed through the centralized API function', async () => {
  const api = await read('api/index.ts');
  assert.match(api, /knowledgeIngestHandler/);
  assert.match(api, /\/api\/knowledge\/ingest/);
});

test('knowledge retrieval queries shared and tenant scopes independently', async () => {
  const source = await read('server/lib/knowledge.ts');
  assert.match(source, /buildQuery\('shared'\)/);
  assert.match(source, /buildQuery\('tenant'\)/);
  assert.match(source, /organization_id/);
  assert.match(source, /scope', 'in\.\(global,operational\)/);
  assert.match(source, /scope', 'eq\.tenant/);
});

test('knowledge collector is internal-authenticated and metadata-only', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /requireInternalAuth\(req\)/);
  assert.match(source, /reuse_policy: 'metadata_only'/);
  assert.match(source, /abstract: null, full_text: null/);
  assert.match(source, /provider of \['openalex', 'crossref'\]/);
});

test('chat receives external references without modifying provider routing', async () => {
  const handler = await read('server/functions/ai.ts');
  const engine = await read('server/lib/ai-engine.ts');
  assert.match(handler, /retrieveKnowledgeEvidence\(message, identity\.orgId/);
  assert.match(engine, /External knowledge evidence:/);
  assert.match(engine, /Never use external literature as evidence/);
});
