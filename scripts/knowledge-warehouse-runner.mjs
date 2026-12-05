import { readFile, writeFile } from 'node:fs/promises';
import knowledgeIngest from '../server/functions/knowledge-ingest.ts';

const mode = process.argv[2];
if (mode !== 'collect' && mode !== 'replicate') {
  throw new Error('Usage: node --experimental-strip-types scripts/knowledge-warehouse-runner.mjs <collect|replicate>');
}

async function getOidcToken() {
  const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestUrl || !requestToken) {
    throw new Error('GitHub Actions OIDC is unavailable. Grant id-token: write to this workflow.');
  }
  const url = new URL(requestUrl);
  url.searchParams.set('audience', 'clarithmia-knowledge-scheduler');
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${requestToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub OIDC token request failed (HTTP ${response.status}).`);
  const payload = await response.json();
  if (typeof payload.value !== 'string' || !payload.value) {
    throw new Error('GitHub did not return a valid OIDC token.');
  }
  return payload.value;
}

const oidcToken = await getOidcToken();

async function invokeKnowledgeHandler(payload) {
  const request = new Request('https://knowledge.internal/api/knowledge/ingest', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${oidcToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const response = await knowledgeIngest(request);
  const raw = await response.text();
  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    throw new Error(`Knowledge handler returned non-JSON (HTTP ${response.status}).`);
  }
  if (!response.ok || result.ok !== true) {
    const code = result?.error?.code ?? 'KNOWLEDGE_RUN_FAILED';
    throw new Error(`Knowledge ${mode} failed (HTTP ${response.status}, ${code}).`);
  }
  return result;
}

if (mode === 'collect') {
  const forceRefresh = process.env.FORCE_REFRESH === 'true';
  const collection = await invokeKnowledgeHandler({
    topic: 'customer experience',
    forceRefresh,
  });
  const providers = collection.summary?.providers;
  if (!providers || typeof providers !== 'object') {
    throw new Error('Primary collector returned no provider status summary.');
  }

  const entries = Object.entries(providers);
  const operational = entries.filter(([, item]) => ['succeeded', 'not_due'].includes(item?.status));
  const degraded = entries.filter(([, item]) => !['succeeded', 'not_due', 'not_configured', 'paused'].includes(item?.status));
  if (operational.length === 0) {
    throw new Error('No primary provider completed successfully or was not due; test replication was not attempted.');
  }
  if (degraded.length) {
    console.warn(`::warning::Primary providers with degraded status: ${degraded.map(([name, item]) => `${name}:${item?.status ?? 'unknown'}`).join(', ')}. The primary snapshot will still be mirrored.`);
  }

  const snapshotResult = await invokeKnowledgeHandler({ mode: 'snapshot' });
  const snapshot = snapshotResult.snapshot;
  if (snapshot?.version !== 1 || !snapshot.providers) {
    throw new Error('Primary snapshot is missing or has an unsupported version.');
  }
  const snapshotBytes = Buffer.byteLength(JSON.stringify(snapshot), 'utf8');
  if (snapshotBytes > 450 * 1024) {
    throw new Error('Primary snapshot exceeds the 450 KiB transfer limit.');
  }
  await writeFile('/tmp/clarithmia-knowledge-primary-snapshot.json', JSON.stringify(snapshot), { mode: 0o600 });

  console.log(JSON.stringify({
    mode: 'collect',
    forceRefresh,
    inserted: Number.isSafeInteger(collection.summary.inserted) ? collection.summary.inserted : 0,
    skipped: Number.isSafeInteger(collection.summary.skipped) ? collection.summary.skipped : 0,
    deferred: Number.isSafeInteger(collection.summary.deferred) ? collection.summary.deferred : 0,
    providers: Object.fromEntries(entries.map(([name, item]) => [name, item?.status ?? 'unknown'])),
    operationalProviders: operational.map(([name]) => name),
    degradedProviders: degraded.map(([name, item]) => `${name}:${item?.status ?? 'unknown'}`),
    snapshotDocuments: Object.values(snapshot.providers).reduce((sum, provider) => sum + (Array.isArray(provider?.documents) ? provider.documents.length : 0), 0),
    snapshotBytes,
  }));
} else {
  const snapshot = JSON.parse(await readFile('/tmp/clarithmia-knowledge-primary-snapshot.json', 'utf8'));
  if (snapshot?.version !== 1 || !snapshot.providers) {
    throw new Error('Saved primary snapshot is invalid.');
  }
  const expectedDocuments = Object.values(snapshot.providers).reduce(
    (sum, provider) => sum + (Array.isArray(provider?.documents) ? provider.documents.length : 0),
    0,
  );
  const replication = await invokeKnowledgeHandler({ mode: 'replicate', snapshot });
  const summary = replication.summary;
  if (!summary || summary.totalDocuments !== expectedDocuments || !summary.providers) {
    throw new Error('Test replication summary does not match the primary snapshot document count.');
  }
  for (const provider of ['openalex', 'crossref', 'europepmc']) {
    const expected = snapshot.providers[provider]?.documents?.length;
    const actual = summary.providers[provider];
    if (actual?.status !== 'replicated' || actual.records !== expected) {
      throw new Error(`Test replication parity failed for provider ${provider}.`);
    }
  }

  console.log(JSON.stringify({
    mode: 'replicate',
    totalDocuments: summary.totalDocuments,
    superseded: summary.superseded,
    providers: summary.providers,
    documentParityValidated: true,
  }));
}
