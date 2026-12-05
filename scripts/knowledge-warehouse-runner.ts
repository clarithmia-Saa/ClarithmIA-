import { createHash } from 'node:crypto';
import knowledgeIngest from '../server/functions/knowledge-ingest.ts';

type ProviderResult = { status?: string; records?: number; chunks?: number };
type KnowledgeSnapshot = { version?: number; generatedAt?: string; providers?: Record<string, { source?: Record<string, unknown> | null; documents?: Array<Record<string, unknown>>; chunks?: Array<Record<string, unknown>> }> };
type IngestResponse = {
  ok?: boolean;
  error?: { code?: string };
  summary?: {
    inserted?: number;
    skipped?: number;
    deferred?: number;
    totalDocuments?: number;
    superseded?: number;
    providers?: Record<string, ProviderResult>;
    snapshot?: KnowledgeSnapshot;
  };
  snapshot?: KnowledgeSnapshot;
};

const audience = 'clarithmia-knowledge-scheduler';
const providers = ['openalex', 'crossref', 'europepmc'] as const;

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Required GitHub Actions secret/environment variable is missing: ${name}`);
  return value;
}

async function githubOidcToken(): Promise<string> {
  const requestUrl = required('ACTIONS_ID_TOKEN_REQUEST_URL');
  const requestToken = required('ACTIONS_ID_TOKEN_REQUEST_TOKEN');
  const url = new URL(requestUrl);
  url.searchParams.set('audience', audience);
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${requestToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub OIDC token request failed (HTTP ${response.status}).`);
  const payload = await response.json() as { value?: unknown };
  if (typeof payload.value !== 'string' || !payload.value) throw new Error('GitHub did not return an OIDC token.');
  return payload.value;
}

function setDatabaseEnvironment(prefix: 'PRIMARY' | 'TEST'): void {
  process.env.SUPABASE_URL = required(`SUPABASE_${prefix}_URL`);
  process.env.SUPABASE_SERVICE_ROLE_KEY = required(`SUPABASE_${prefix}_SERVICE_ROLE_KEY`);
  process.env.REQUEST_DEADLINE_MS = '25000';
}

async function invoke(token: string, body: Record<string, unknown>): Promise<IngestResponse> {
  const response = await knowledgeIngest(new Request('https://knowledge-runner.internal/api/knowledge/ingest', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }));
  const raw = await response.text();
  let payload: IngestResponse;
  try {
    payload = JSON.parse(raw) as IngestResponse;
  } catch {
    throw new Error(`Knowledge handler returned non-JSON (HTTP ${response.status}).`);
  }
  if (!response.ok || payload.ok !== true) {
    throw new Error(`Knowledge handler failed (HTTP ${response.status}, ${payload.error?.code ?? 'invalid_response'}).`);
  }
  return payload;
}

function validatePrimary(summary: IngestResponse['summary']): void {
  const results = summary?.providers;
  if (!results) throw new Error('Primary collector did not return provider statuses.');
  const operational = providers.filter((provider) => ['succeeded', 'not_due'].includes(results[provider]?.status ?? ''));
  const degraded = providers.filter((provider) =>
    !['succeeded', 'not_due', 'not_configured', 'paused'].includes(results[provider]?.status ?? 'unknown')
  );
  console.log(JSON.stringify({
    phase: 'primary_collection',
    inserted: summary?.inserted ?? 0,
    skipped: summary?.skipped ?? 0,
    deferred: summary?.deferred ?? 0,
    providers: Object.fromEntries(providers.map((provider) => [provider, results[provider]?.status ?? 'unknown'])),
  }));
  if (operational.length === 0) throw new Error('No primary provider succeeded or was not due; replication was stopped.');
  if (degraded.length > 0) {
    throw new Error(`Primary provider health gate failed: ${degraded.map((provider) => `${provider}:${results[provider]?.status ?? 'unknown'}`).join(', ')}.`);
  }
}

const token = await githubOidcToken();
const forceRefresh = process.env.FORCE_REFRESH === 'true';

setDatabaseEnvironment('PRIMARY');
const primary = await invoke(token, {
  topic: 'customer experience',
  forceRefresh,
});
validatePrimary(primary.summary);

const snapshotResponse = await invoke(token, { mode: 'snapshot' });
const snapshot = snapshotResponse.snapshot;
if (snapshot?.version !== 1 || !snapshot.providers) {
  throw new Error('Primary snapshot is missing or has an unsupported version.');
}
const expectedCounts = Object.fromEntries(providers.map((provider) => {
  const docs = snapshot.providers?.[provider]?.documents;
  if (!Array.isArray(docs)) throw new Error(`Primary snapshot is missing provider ${provider}.`);
  return [provider, docs.length];
}));
const expectedTotal = Object.values(expectedCounts).reduce((sum, count) => sum + count, 0);
console.log(JSON.stringify({ phase: 'primary_snapshot', totalDocuments: expectedTotal, providers: expectedCounts }));

setDatabaseEnvironment('TEST');
const replicated = await invoke(token, { mode: 'replicate', snapshot });
const replication = replicated.summary;
if (!replication || replication.totalDocuments !== expectedTotal || !replication.providers) {
  throw new Error('Test replication summary does not match the validated primary snapshot.');
}
for (const provider of providers) {
  const result = replication.providers[provider] as ProviderResult | undefined;
  if (result?.status !== 'replicated' || result.records !== expectedCounts[provider]) {
    throw new Error(`Test replication count mismatch for ${provider}.`);
  }
}

const testSnapshotResponse = await invoke(token, { mode: 'snapshot' });
const testSnapshot = testSnapshotResponse.snapshot;
if (testSnapshot?.version !== 1 || !testSnapshot.providers) {
  throw new Error('Test database parity snapshot is missing or has an unsupported version.');
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== 'generatedAt')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, stableValue(item)]));
  }
  return value;
}
function canonicalProvider(snapshotValue: KnowledgeSnapshot, provider: string): string {
  const value = snapshotValue.providers?.[provider];
  if (!value || !Array.isArray(value.documents) || !Array.isArray(value.chunks)) {
    throw new Error(`Parity snapshot is incomplete for ${provider} (documents/chunks missing).`);
  }
  const documents = [...value.documents].sort((a, b) => String(a.external_id).localeCompare(String(b.external_id)));
  const chunks = [...value.chunks].sort((a, b) =>
    String(a.external_id).localeCompare(String(b.external_id)) ||
    Number(a.chunk_index) - Number(b.chunk_index)
  );
  return JSON.stringify(stableValue({ source: value.source ?? null, status: value.source?.status ?? null, documents, chunks }));
}
const parity = Object.fromEntries(providers.map((provider) => {
  const primaryCanonical = canonicalProvider(snapshot as KnowledgeSnapshot, provider);
  const testCanonical = canonicalProvider(testSnapshot as KnowledgeSnapshot, provider);
  const primaryHash = createHash('sha256').update(primaryCanonical).digest('hex');
  const testHash = createHash('sha256').update(testCanonical).digest('hex');
  const equal = primaryHash === testHash;
  if (!equal) {
    const primaryData = snapshot.providers?.[provider];
    const testData = testSnapshot.providers?.[provider];
    throw new Error(`Primary/test content parity mismatch for ${provider}: primary docs=${primaryData?.documents?.length ?? 0}, test docs=${testData?.documents?.length ?? 0}, primary chunks=${primaryData?.chunks?.length ?? 0}, test chunks=${testData?.chunks?.length ?? 0}, primary sha256=${primaryHash}, test sha256=${testHash}.`);
  }
  return [provider, {
    status: 'matched',
    documents: snapshot.providers?.[provider]?.documents?.length ?? 0,
    chunks: snapshot.providers?.[provider]?.chunks?.length ?? 0,
    sha256: primaryHash,
  }];
}));
console.log(JSON.stringify({
  phase: 'test_replication',
  totalDocuments: replication.totalDocuments,
  superseded: replication.superseded ?? 0,
  providers: replication.providers,
  replicationCountsValidated: true,
  contentParityValidated: true,
  parity,
}));
