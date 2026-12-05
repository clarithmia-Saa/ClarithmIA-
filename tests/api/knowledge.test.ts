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

test('knowledge retrieval uses the ranked PostgreSQL full-text RPC with tenant context', async () => {
  const source = await read('server/lib/knowledge.ts');
  assert.match(source, /\/rpc\/search_knowledge_evidence/);
  assert.match(source, /p_query: queryText/);
  assert.match(source, /p_organization_id: organizationId/);
  assert.match(source, /p_limit: 8/);
  assert.match(source, /postgres_full_text/);
  assert.doesNotMatch(source, /buildQuery\('shared'\)|buildQuery\('tenant'\)/);
});

test('full-text RPC is service-role-only and enforces explicit scope filtering', async () => {
  const migration = await read('supabase/migrations/20261204170000_knowledge_metadata_full_text_search.sql');
  assert.match(migration, /security invoker/i);
  assert.match(migration, /d\.scope in \('global', 'operational'\)/);
  assert.match(migration, /d\.organization_id = p_organization_id/);
  assert.match(migration, /revoke all on function public\.search_knowledge_evidence/);
  assert.match(migration, /to service_role/);
  assert.match(migration, /using gin \(search_vector\)/i);
});

test('knowledge collector is internal-authenticated and metadata-only', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /requireKnowledgeSchedulerAuth\(req\)/);
  assert.match(source, /reuse_policy: item\.reusePolicy/);
  assert.match(source, /full_text: null/);
  assert.match(source, /reusePolicy: 'metadata_only'/);
  assert.match(source, /provider of \['openalex', 'crossref', 'europepmc'\]/);
  const schedulerAuth = await read('server/lib/knowledge-scheduler-auth.ts');
  assert.match(schedulerAuth, /requireInternalAuth/);
  assert.match(schedulerAuth, /verifyGitHubActionsToken/);
});

test('chat receives external references without modifying provider routing', async () => {
  const handler = await read('server/functions/ai.ts');
  const engine = await read('server/lib/ai-engine.ts');
  assert.match(handler, /retrieveKnowledgeEvidence\(message, identity\.orgId/);
  assert.match(engine, /External knowledge evidence:/);
  assert.match(engine, /Never use external literature as evidence/);
});

test('knowledge ingestion tracks inserts, updates, next checks and retry failures', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /select=id,provider,external_source_id,fetch_interval_hours/);
  assert.match(source, /records_inserted: insertedCount/);
  assert.match(source, /records_updated: updatedCount/);
  assert.match(source, /last_success_at: finishedAt/);
  assert.match(source, /next_check_at: nextCheckAt/);
  assert.match(source, /retryAtFromHeader/);
  assert.match(source, /response\.headers\.get\('retry-after'\)/);
  assert.match(source, /status: 'failed', finished_at: failedAt/);
});

test('knowledge collector skips sources until next_check_at is due', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /next_check_at\?: string \| null/);
  assert.match(source, /select=id,provider,external_source_id,fetch_interval_hours,next_check_at,last_checked_at,last_success_at/);
  assert.match(source, /Date\.parse\(source\.next_check_at\)/);
  assert.match(source, /dueAt > Date\.now\(\)/);
  assert.match(source, /status: 'not_due'/);
  assert.match(source, /status: 'not_ready'/);
  assert.match(source, /no_successful_ingestion/);
  assert.match(source, /source\.last_success_at/);
  assert.match(source, /source\.last_checked_at/);
  assert.match(source, /lastCheckedAt <= lastSuccessAt/);
  assert.match(source, /latest_ingestion_failed/);
  assert.match(source, /summary\.skipped = Number\(summary\.skipped\) \+ 1/);
});


test('scheduler diagnostics report deferred providers and keep incomplete collections out of the success gate', async () => {
  const collector = await read('server/functions/knowledge-ingest.ts');
  const workflow = await read('.github/workflows/knowledge-scheduler.yml');
  assert.match(collector, /deferred: 0/);
  assert.match(collector, /summary\.deferred = Number\(summary\.deferred\) \+ 1/);
  assert.match(collector, /knowledge\.ingestion\.completed/);
  assert.match(collector, /providers: providerStatuses/);
  assert.match(workflow, /providers: statuses/);
  assert.match(workflow, /deferred: Number\.isSafeInteger\(body\.summary\.deferred\)/);
  assert.match(workflow, /\['succeeded', 'not_due'\]\.includes\(item\?\.status\)/);
  assert.match(workflow, /'not_ready'/);
  assert.match(workflow, /primary collection was blocked/);
});


test('provider failures expose sanitized status codes instead of raw upstream messages', async () => {
  const collector = await read('server/functions/knowledge-ingest.ts');
  assert.match(collector, /errorCode: failure\.code/);
  assert.match(collector, /upstreamStatus/);
  assert.match(collector, /retryable: failure\.retryable/);
  assert.match(collector, /KNOWLEDGE_PROVIDER_UNEXPECTED_ERROR/);
  assert.doesNotMatch(collector, /reason: error instanceof Error \? error\.message/);
});


test('Europe PMC is a public metadata provider and Retry-After is honored', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /www\.ebi\.ac\.uk\/europepmc\/webservices\/rest\/search/);
  assert.match(source, /resultType', 'core'/);
  assert.match(source, /isOpenAccess/);
  assert.match(source, /Math\.min\(parsed, Date\.now\(\) \+ 24 \* 60 \* 60 \* 1000\)/);
});


test('Europe PMC uses patient-feedback terminology rather than generic CX queries', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /patient satisfaction/);
  assert.match(source, /patient feedback/);
  assert.match(source, /healthcare service quality/);
  assert.match(source, /providerTopic/);
});


test('Europe PMC stores abstracts only for explicit CC0 or CC BY licenses', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /resultType', 'core'/);
  assert.match(source, /abstractText\?: string; license\?: string/);
  assert.match(source, /CC0/);
  assert.match(source, /CC BY/);
  assert.match(source, /europePmcAbstractReusePolicy\(licenseName \?\? undefined\)/);
  assert.match(source, /reusePolicy === 'abstract_allowed'/);
  assert.match(source, /abstract: item\.abstract/);
  assert.match(source, /license_name: item\.licenseName/);
  assert.match(source, /full_text: null/);
  assert.match(source, /metadata_with_license_gated_abstracts/);
});
