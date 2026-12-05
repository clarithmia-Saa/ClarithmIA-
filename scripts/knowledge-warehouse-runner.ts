import knowledgeIngest from '../server/functions/knowledge-ingest.ts';

type ProviderResult = { status?: string; records?: number; chunks?: number };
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
    snapshot?: { version?: number; providers?: Record<string, { documents?: unknown[] }> };
  };
  snapshot?: { version?: number; providers?: Record<string, { documents?: unknown[] }> };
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
console.log(JSON.stringify({
  phase: 'test_replication',
  totalDocuments: replication.totalDocuments,
  superseded: replication.superseded ?? 0,
  providers: replication.providers,
  replicationCountsValidated: true,
}));
