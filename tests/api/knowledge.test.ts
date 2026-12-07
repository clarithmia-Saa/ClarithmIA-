import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { europePmcAbstractReusePolicy, preserveLicensedAbstract } from '../../server/lib/knowledge-license.ts';
import { lexicalQuery } from '../../server/lib/knowledge.ts';
import { isHealthcareKnowledgeIntent } from '../../server/lib/knowledge.ts';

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


test('OpenAlex uses a server-only API key and paused providers stay visible', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /status=in\.\(active,paused\)/);
  assert.match(source, /source\.status === 'paused'/);
  assert.match(source, /optionalEnv\('OPENALEX_API_KEY'\)/);
  assert.ok(source.includes("authorization: `Bearer ${apiKey}`"));
  const workflow = await read('.github/workflows/knowledge-scheduler.yml');
  const runner = await read('scripts/knowledge-warehouse-runner.ts');
  assert.ok(workflow.includes("cron: '17 */6 * * *'"));
  assert.ok(workflow.includes('node --experimental-strip-types scripts/knowledge-warehouse-runner.ts'));
  assert.ok(runner.includes("setDatabaseEnvironment('PRIMARY')"));
  assert.ok(runner.includes("mode: 'snapshot'"));
  assert.ok(runner.includes("setDatabaseEnvironment('TEST')"));
  assert.ok(runner.includes("mode: 'replicate'"));
  assert.ok(runner.includes('contentParityValidated: true'));
  assert.doesNotMatch(workflow, /vercel\.app\/api\/knowledge\/ingest/);
});

test('Knowledge Warehouse runner collects primary, replicates test, then verifies full parity', async () => {
  const runner = await read('scripts/knowledge-warehouse-runner.ts');
  const primary = runner.indexOf("setDatabaseEnvironment('PRIMARY')");
  const collect = runner.indexOf('const primary = await invoke');
  const snapshot = runner.indexOf("mode: 'snapshot'");
  const test = runner.indexOf("setDatabaseEnvironment('TEST')");
  const replicate = runner.indexOf("mode: 'replicate'");
  const verify = runner.indexOf('const testSnapshotResponse = await invoke');
  assert.ok(primary >= 0 && primary < collect);
  assert.ok(collect < snapshot && snapshot < test && test < replicate && replicate < verify);
  assert.ok(runner.includes("createHash('sha256')"));
  assert.ok(runner.includes('contentParityValidated: true'));
  assert.ok(runner.includes('Primary/test content parity mismatch'));
});

test('snapshot replication preserves full content hashes and license permission without requiring an abstract', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /const licenseAllowsAbstract = provider === 'europepmc'/);
  assert.match(source, /const canStoreAbstract = licenseAllowsAbstract && typeof item\.abstract === 'string'/);
  assert.match(source, /const reusePolicy = licenseAllowsAbstract \? 'abstract_allowed' : 'metadata_only'/);
  assert.match(source, /content_hash: typeof item\.content_hash === 'string' && item\.content_hash \? item\.content_hash : externalId \+ ':' \+ title/);
  assert.doesNotMatch(source, /item\.content_hash\.slice\(0, 1000\)/);
});

test('primary snapshot replication validates provenance and reconciles removed documents', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /body\.mode === 'replicate'/);
  assert.match(source, /snapshot\?\.version !== 1/);
  assert.match(source, /europePmcAbstractReusePolicy\(licenseName \?\? undefined\)/);
  assert.match(source, /KNOWLEDGE_SNAPSHOT_DUPLICATE/);
  assert.match(source, /KNOWLEDGE_REPLICATION_READ_FAILED/);
  assert.match(source, /incomingIdsBySource/);
  assert.match(source, /status: 'superseded'/);
  assert.match(source, /body\.mode === 'snapshot'/);
  assert.match(source, /KNOWLEDGE_SNAPSHOT_TOO_LARGE/);
  assert.match(source, /KNOWLEDGE_SNAPSHOT_SOURCE_MISSING/);
  assert.match(source, /new TextEncoder\(\)\.encode\(JSON\.stringify\(snapshot\)\)\.byteLength/);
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


test('scheduler runner blocks replication when primary providers are degraded', async () => {
  const collector = await read('server/functions/knowledge-ingest.ts');
  const runner = await read('scripts/knowledge-warehouse-runner.ts');
  assert.match(collector, /deferred: 0/);
  assert.match(collector, /summary\.deferred = Number\(summary\.deferred\) \+ 1/);
  assert.match(collector, /knowledge\.ingestion\.completed/);
  assert.ok(runner.includes('function validatePrimary'));
  assert.ok(runner.includes("const operational = providers.filter"));
  assert.ok(runner.includes("const degraded = providers.filter"));
  assert.ok(runner.includes('Primary provider health gate failed'));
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


test('Europe PMC prioritizes explicitly reusable CC BY and CC0 records at discovery time', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /\(\$\{europePmcTopic\}\) AND \(LICENSE:"cc by" OR LICENSE:"cc0"\)/);
  assert.match(source, /api\.searchParams\.set\('pageSize', '20'\)/);
  assert.match(source, /europePmcAbstractReusePolicy\(licenseName \?\? undefined\)/);
});

test('licensed Europe PMC chunks are written before stale indexes are removed', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  for (const fragment of [
    'function splitLicensedAbstract',
    'maxLength = 1200, overlap = 160',
    'chunks.length < 20',
    "reuse_policy !== 'abstract_allowed'",
    "europePmcAbstractReusePolicy(doc.license_name ?? undefined)",
    'knowledge_chunks?on_conflict=document_id,chunk_index',
    'replacement chunks before cleanup',
    'Obsolete knowledge chunks could not be cleared',
    'syncLicensedAbstractChunks(url, key, source.id',
    'syncLicensedAbstractChunks(url, key, europePmcSourceId',
    "'Range-Unit': 'items'",
    'KNOWLEDGE_SNAPSHOT_CHUNK_PAGE_INCOMPLETE',
  ]) assert.ok(source.includes(fragment), 'missing chunking safeguard: ' + fragment);
  const insertAt = source.indexOf("const insert = await fetch(url + '/rest/v1/knowledge_chunks");
  const cleanupAt = source.indexOf('const cleanup = await fetch(cleanupUrl');
  assert.ok(insertAt >= 0 && cleanupAt > insertAt, 'replacement chunks must be stored before stale chunks are deleted');
});

test('Europe PMC stores abstracts only for explicit CC0 or CC BY licenses', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  assert.match(source, /resultType', 'core'/);
  assert.match(source, /abstractText\?: string; license\?: string/);
  assert.match(source, /knowledge-license\.ts/);
  assert.match(source, /europePmcAbstractReusePolicy\(licenseName \?\? undefined\)/);
  assert.match(source, /reusePolicy === 'abstract_allowed'/);
  assert.match(source, /abstract: item\.abstract/);
  assert.match(source, /license_name: item\.licenseName/);
  assert.match(source, /full_text: null/);
  assert.match(source, /metadata_with_license_gated_abstracts/);
});


test('Europe PMC license allowlist accepts only explicit CC0 and CC BY versions', () => {
  for (const license of ['CC0', 'CC0 1.0', 'CC BY', 'CC BY 2.0', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0']) {
    assert.equal(europePmcAbstractReusePolicy(license), 'abstract_allowed', license);
  }
  for (const license of [null, undefined, '', 'unknown', 'CC BY-NC', 'CC BY-NC 4.0', 'CC BY-ND', 'CC BY-SA', 'CC BY-SA 4.0', 'CC BY 1.0']) {
    assert.equal(europePmcAbstractReusePolicy(license), 'metadata_only', String(license));
  }
});

test('licensed abstract preservation keeps content only when refreshed license is missing', () => {
  const incoming = {
    external_id: 'MED:123', title: 'Research title', abstract: null,
    license_name: null, reuse_policy: 'metadata_only' as const,
    content_hash: 'MED:123:Research title:', metadata: {} as Record<string, unknown>,
  };
  const existing = { abstract: 'Previously licensed abstract', license_name: 'CC BY 4.0', reuse_policy: 'abstract_allowed' };
  const preserved = preserveLicensedAbstract(incoming, existing);
  assert.equal(preserved.abstract, existing.abstract);
  assert.equal(preserved.license_name, existing.license_name);
  assert.equal(preserved.reuse_policy, 'abstract_allowed');
  assert.equal(preserved.content_hash, 'MED:123:Research title:Previously licensed abstract');
  assert.equal(preserved.metadata.abstractPreservedFromPriorLicensedRecord, true);
});

test('explicit restrictive or unknown license overrides a previously licensed abstract', () => {
  const existing = { abstract: 'Old abstract', license_name: 'CC BY 4.0', reuse_policy: 'abstract_allowed' };
  for (const license of ['CC BY-NC 4.0', 'CC BY-ND 4.0', 'CC BY-SA 4.0', 'publisher-specific-unknown']) {
    const incoming = {
      external_id: 'MED:456', title: 'Another title', abstract: null,
      license_name: license, reuse_policy: 'metadata_only' as const,
      content_hash: 'MED:456:Another title:', metadata: {} as Record<string, unknown>,
    };
    const result = preserveLicensedAbstract(incoming, existing);
    assert.equal(result.abstract, null, license);
    assert.equal(result.reuse_policy, 'metadata_only', license);
    assert.equal(result.license_name, license, license);
  }
});

test('preservation does not restore an abstract if prior license evidence is incomplete', () => {
  const incoming = {
    external_id: 'MED:789', title: 'Third title', abstract: null,
    license_name: null, reuse_policy: 'metadata_only' as const,
    content_hash: 'MED:789:Third title:', metadata: {} as Record<string, unknown>,
  };
  const existing = { abstract: 'Old abstract', license_name: null, reuse_policy: 'abstract_allowed' };
  assert.equal(preserveLicensedAbstract(incoming, existing).abstract, null);
});


test('preserved abstract adopts a newly supplied permissive license', () => {
  const incoming = {
    external_id: 'MED:321', title: 'Updated research', abstract: null,
    license_name: 'CC0 1.0', reuse_policy: 'abstract_allowed' as const,
    content_hash: 'MED:321:Updated research:', metadata: {} as Record<string, unknown>,
  };
  const existing = { abstract: 'Previously licensed abstract', license_name: 'CC BY 4.0', reuse_policy: 'abstract_allowed' };
  const result = preserveLicensedAbstract(incoming, existing);
  assert.equal(result.abstract, existing.abstract);
  assert.equal(result.license_name, 'CC0 1.0');
  assert.equal(result.metadata.licenseName, 'CC0 1.0');
});


test('manual scheduler refresh can bypass next_check_at only when explicitly requested', async () => {
  const source = await read('server/functions/knowledge-ingest.ts');
  const workflow = await read('.github/workflows/knowledge-scheduler.yml');
  const runner = await read('scripts/knowledge-warehouse-runner.ts');
  assert.match(source, /const forceRefresh = body\.forceRefresh === true/);
  assert.match(source, /!forceRefresh && Number\.isFinite\(dueAt\) && dueAt > Date\.now\(\)/);
  assert.ok(workflow.includes('force_refresh:'));
  assert.ok(workflow.includes("github.event_name == 'workflow_dispatch' && inputs.force_refresh == true"));
  assert.ok(runner.includes("process.env.FORCE_REFRESH === 'true'"));
});

test('Knowledge Warehouse scheduler authentication is restricted to the pinned main workflow', async () => {
  const workflow = await read('.github/workflows/knowledge-scheduler.yml');
  const auth = await read('server/lib/knowledge-scheduler-auth.ts');
  assert.match(workflow, /permissions:\s+contents: read\s+id-token: write/);
  assert.match(workflow, /concurrency:[\s\S]*cancel-in-progress: false/);
  assert.match(auth, /GITHUB_WORKFLOW_REF = .*knowledge-scheduler\.yml@refs\/heads\/main/);
  assert.ok(auth.includes("['schedule', 'workflow_dispatch']"));
  assert.doesNotMatch(auth, /deployment_status/);
});

test('knowledge retrieval carries only explicitly licensed abstract excerpts with provenance', async () => {
  const source = await read('server/lib/knowledge.ts');
  assert.match(source, /evidence_chunks/);
  assert.match(source, /ALLOWED_ABSTRACT_LICENSES/);
  assert.match(source, /reuse_policy !== 'abstract_allowed'/);
  assert.match(source, /contentType !== 'licensed_abstract_excerpt'/);
  assert.match(source, /licenseName/);
  assert.match(source, /excerpts/);
  assert.match(source, /Nenhum abstract ou texto integral reutilizável/);
});

test('AI guidance distinguishes licensed abstract excerpts from metadata-only records', async () => {
  const engine = await read('server/lib/ai-engine.ts');
  assert.match(engine, /explicitly licensed for reuse/);
  assert.match(engine, /metadata-only/);
  assert.match(engine, /abstract excerpts—not full articles/);
  assert.match(engine, /Never use external literature as evidence of what this workspace’s users said/);
});

test('licensed excerpt RPC returns short excerpts only and retains tenant scope and service-role access', async () => {
  const migration = await read('supabase/migrations/20261206180000_knowledge_retrieval_licensed_abstract_excerpts.sql');
  assert.match(migration, /returns table/i);
  assert.match(migration, /evidence_chunks jsonb/i);
  assert.match(migration, /left\(btrim\(c\.content\), 1200\)/i);
  assert.match(migration, /limit 2/i);
  assert.match(migration, /d\.reuse_policy = 'abstract_allowed'/);
  assert.match(migration, /c\.metadata ->> 'reusePolicy' = 'abstract_allowed'/);
  assert.match(migration, /d\.organization_id = p_organization_id/);
  assert.match(migration, /revoke all on function public\.search_knowledge_evidence/);
  assert.match(migration, /to service_role/);
  assert.doesNotMatch(migration, /d\.full_text/);
});

test('AI route carries retrieved external knowledge into the workspace prompt context', async () => {
  const route = await read('server/functions/ai.ts');
  const engine = await read('server/lib/ai-engine.ts');
  assert.match(route, /retrieveKnowledgeEvidence\(message, identity\.orgId, deadlineAt, log\)/);
  assert.match(route, /knowledgeEvidence,/);
  assert.match(engine, /const base = \{ \.\.\.source \}/);
  assert.match(engine, /External knowledge evidence: the knowledgeEvidence array/);
  assert.match(engine, /workspaceEvidencePromptJson\(isDirectBatch \? \{ scope: 'none', feedbacks: \[\] \} : context\)/);
});

test('Europe PMC evidence is excluded from non-healthcare questions and retained for healthcare intent', () => {
  for (const query of [
    'Como melhorar a experiência do cliente?',
    'What should our product roadmap prioritize?',
    'Como está o engajamento dos funcionários?',
    'How can a creator grow an online community?',
    'What makes a good gaming experience?',
  ]) assert.equal(isHealthcareKnowledgeIntent(query), false, query);

  for (const query of [
    'Como melhorar a experiência dos pacientes no hospital?',
    'What improves clinical care quality?',
    'Como avaliar sintomas e tratamento?',
    'Patient satisfaction in healthcare',
  ]) assert.equal(isHealthcareKnowledgeIntent(query), true, query);
});

test('Portuguese knowledge searches expand to relevant English concepts without changing response language', () => {
  const customer = lexicalQuery('como medir a experiência e satisfação do cliente');
  assert.match(customer, /customer experience/);
  assert.match(customer, /customer satisfaction/);
  assert.match(customer, /customer experience measurement/);
  const patient = lexicalQuery('feedback de pacientes em plataformas digitais');
  assert.match(patient, /patient feedback/);
  assert.match(patient, /digital health platforms/);
  const employee = lexicalQuery('experiência dos funcionários e engajamento da equipe');
  assert.match(employee, /employee experience/);
  assert.match(employee, /employee engagement/);
  const pluralCustomer = lexicalQuery('experiência e avaliação dos clientes');
  assert.match(pluralCustomer, /customer experience/);
  assert.match(pluralCustomer, /customer experience measurement/);
  assert.doesNotMatch(patient, /customer feedback/);
  assert.doesNotMatch(employee, /customer feedback/);
  const english = lexicalQuery('customer experience measurement');
  assert.equal(english, 'customer experience measurement');
});
