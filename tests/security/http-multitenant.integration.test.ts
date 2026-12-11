import assert from 'node:assert/strict';
import { test } from 'node:test';

const config = {
  baseUrl: process.env.VERCEL_HTTP_TEST_URL,
  bypassSecret: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
  supabaseUrl: process.env.SUPABASE_TEST_URL,
  anonKey: process.env.SUPABASE_TEST_ANON_KEY,
  emailA: process.env.SUPABASE_TEST_USER_A_EMAIL,
  passwordA: process.env.SUPABASE_TEST_USER_A_PASSWORD,
  emailB: process.env.SUPABASE_TEST_USER_B_EMAIL,
  passwordB: process.env.SUPABASE_TEST_USER_B_PASSWORD,
  organizationA: process.env.SUPABASE_TEST_ORG_A_ID,
  organizationB: process.env.SUPABASE_TEST_ORG_B_ID,
};
const required = Object.values(config).every((value) => typeof value === 'string' && value.trim().length > 0);
const skipReason = 'Configure the isolated Vercel Preview URL and dedicated secondary-Supabase test-user secrets.';
let baseUrl: URL | undefined;
let tokenA = '';
let tokenB = '';

function validateConfiguration(): void {
  assert.ok(config.baseUrl && config.supabaseUrl);
  assert.equal(config.baseUrl, config.baseUrl.trim(), 'Preview URL must not contain surrounding whitespace');
  baseUrl = new URL(config.baseUrl);
  const supabaseUrl = new URL(config.supabaseUrl);
  assert.equal(baseUrl.protocol, 'https:');
  assert.match(baseUrl.hostname, /vercel\.app$/i, 'Only a Vercel Preview deployment is allowed');
  assert.equal(baseUrl.pathname, '/', 'Provide the deployment origin, without a path');
  assert.equal(baseUrl.search, '', 'Preview URL must not contain a query string');
  assert.equal(baseUrl.hash, '', 'Preview URL must not contain a fragment');
  assert.equal(baseUrl.username, '', 'Preview URL must not contain credentials');
  assert.equal(baseUrl.password, '', 'Preview URL must not contain credentials');
  assert.equal(supabaseUrl.protocol, 'https:');
  assert.equal(supabaseUrl.hostname, 'gzxvyfhaxeyurdkqdvwm.supabase.co', 'Use only the dedicated secondary Supabase project');
  assert.notEqual(config.organizationA, config.organizationB);
  assert.notEqual(config.emailA, config.emailB);
}

async function signIn(email: string, password: string): Promise<string> {
  const response = await fetch(new URL('/auth/v1/token?grant_type=password', config.supabaseUrl), {
    method: 'POST',
    headers: { apikey: config.anonKey!, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email, password }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json() as { access_token?: unknown };
  assert.equal(response.status, 200, 'Dedicated test user could not authenticate against the secondary Supabase project');
  assert.equal(typeof body.access_token, 'string', 'Supabase did not return an access token');
  return body.access_token as string;
}

async function request(path: string, token?: string, organizationId?: string, method = 'GET', body?: string, contentType?: string): Promise<Response> {
  const headers = new Headers({ accept: 'application/json' });
  headers.set('x-vercel-protection-bypass', config.bypassSecret!);
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (organizationId) headers.set('x-organization-id', organizationId);
  if (contentType) headers.set('content-type', contentType);
  assert.ok(baseUrl, 'Preview URL configuration must be validated before requests');
  return fetch(new URL(path, baseUrl), { method, headers, ...(body === undefined ? {} : { body }), redirect: 'error', signal: AbortSignal.timeout(15_000) });
}

async function responseDiagnostic(response: Response): Promise<string> {
  const body = (await response.clone().text()).slice(0, 1200);
  return `HTTP ${response.status}; content-type=${response.headers.get('content-type') ?? 'none'}; server=${response.headers.get('server') ?? 'none'}; x-vercel-id=${response.headers.get('x-vercel-id') ?? 'none'}; body=${body}`;
}


async function requestChatWithRetry(message: string, tenant = { token: tokenA, organizationId: config.organizationA! }, attempts = 2): Promise<Response> {
  let response: Response | undefined;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    response = await request(
      '/api/ai',
      tenant.token,
      tenant.organizationId,
      'POST',
      JSON.stringify({ action: 'chat', message }),
      'application/json',
    );
    if (response.status !== 429 || attempt === attempts - 1) return response;
    // A short retry catches transient provider throttling without adding 20s
    // of repeated wait time to every live-Gemini test when TPM is exhausted.
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  return response!;
}


type ChatTenant = { token: string; organizationId: string; feedbacks: Array<Record<string, unknown>> };

async function findChatTenant(minimumRecords: number): Promise<ChatTenant | undefined> {
  const tenants = [
    { token: tokenA, organizationId: config.organizationA! },
    { token: tokenB, organizationId: config.organizationB! },
  ];
  for (const tenant of tenants) {
    const response = await request('/api/feedback?limit=50', tenant.token, tenant.organizationId);
    assert.equal(response.status, 200, `Could not inspect isolated tenant feedback: ${await responseDiagnostic(response)}`);
    const body = await expectJson(response);
    assert.ok(Array.isArray(body.feedbacks), 'Feedback endpoint must return a feedbacks array');
    const feedbacks = (body.feedbacks as Array<Record<string, unknown>>).filter((item) =>
      (typeof item.id === 'string' || typeof item.id === 'number') &&
      typeof item.text === 'string' && item.text.trim().length > 0 &&
      typeof item.sentiment === 'string' &&
      typeof item.analysisModel === 'string' && item.analysisModel.startsWith('gemini/'));
    if (feedbacks.length >= minimumRecords) return { ...tenant, feedbacks };
  }
  return undefined;
}

async function skipIfGeminiRateLimited(response: Response, context: { skip: (message?: string) => void }, label: string): Promise<boolean> {
  if (response.status !== 429) return false;
  let body: Record<string, unknown> = {};
  try { body = await response.clone().json() as Record<string, unknown>; } catch { return false; }
  const error = body.error && typeof body.error === 'object' ? body.error as Record<string, unknown> : {};
  if (error.code !== 'AI_RATE_LIMITED') return false;
  context.skip(`${label}: Gemini returned a retryable provider rate limit (HTTP 429); functional assertions are deferred until provider capacity recovers.`);
  return true;
}

async function expectJson(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text();
  let body: unknown;
  try { body = JSON.parse(raw); } catch { assert.fail(`Expected JSON response; received HTTP ${response.status}`); }
  assert.ok(body && typeof body === 'object' && !Array.isArray(body));
  return body as Record<string, unknown>;
}

test('HTTP test configuration is isolated to the secondary Supabase and Vercel Preview', { skip: !required && skipReason }, () => {
  validateConfiguration();
});

test('authenticate two isolated users against the secondary Supabase', { skip: !required && skipReason }, async () => {
  tokenA = await signIn(config.emailA!, config.passwordA!);
  tokenB = await signIn(config.emailB!, config.passwordB!);
  assert.notEqual(tokenA, tokenB);
});

test('Preview rejects missing and invalid Supabase sessions', { skip: !required && skipReason }, async () => {
  const missing = await request('/api/sources');
  assert.equal(missing.status, 401);
  const invalid = await request('/api/sources', 'invalid.test.token');
  assert.equal(invalid.status, 401);
});

for (const [label, ownToken, ownOrg, otherOrg] of [
  ['A', () => tokenA, config.organizationA, config.organizationB],
  ['B', () => tokenB, config.organizationB, config.organizationA],
] as const) {
  test(`user ${label} can access its own sources and cannot select the other tenant`, { skip: !required && skipReason }, async () => {
    const own = await request('/api/sources', ownToken(), ownOrg);
    assert.equal(own.status, 200, `Own tenant sources request failed: ${await responseDiagnostic(own)}`);
    const body = await expectJson(own);
    assert.ok(Array.isArray(body.sources));
    for (const source of body.sources as Array<Record<string, unknown>>) assert.equal(source.organizationId, ownOrg);
    const cross = await request('/api/sources', ownToken(), otherOrg);
    assert.equal(cross.status, 403, 'Cross-tenant source access must be denied');
  });

  test(`user ${label} can list integrations only in its own tenant context`, { skip: !required && skipReason }, async () => {
    const own = await request('/api/integrations', ownToken(), ownOrg);
    assert.equal(own.status, 200, `Own tenant integrations request failed: ${await responseDiagnostic(own)}`);
    const body = await expectJson(own);
    assert.ok(Array.isArray(body.integrations));
    const cross = await request('/api/integrations', ownToken(), otherOrg);
    assert.equal(cross.status, 403, 'Cross-tenant integration access must be denied');
  });
}


const reportsQuery = '?from=2026-01-01T00%3A00%3A00.000Z&to=2026-01-02T00%3A00%3A00.000Z';

test('Reports endpoint rejects missing and invalid Supabase sessions', { skip: !required && skipReason }, async () => {
  const missing = await request('/api/reports' + reportsQuery);
  assert.equal(missing.status, 401);
  const invalid = await request('/api/reports' + reportsQuery, 'invalid.test.token', config.organizationA);
  assert.equal(invalid.status, 401);
});

for (const [label, ownToken, ownOrg, otherOrg] of [
  ['A', () => tokenA, config.organizationA, config.organizationB],
  ['B', () => tokenB, config.organizationB, config.organizationA],
] as const) {
  test(`user ${label} can query Reports for its own tenant`, { skip: !required && skipReason }, async () => {
    const response = await request('/api/reports' + reportsQuery, ownToken(), ownOrg);
    assert.equal(response.status, 200, `Own tenant Reports request failed: ${await responseDiagnostic(response)}`);
    const body = await expectJson(response);
    assert.ok(body.reports && typeof body.reports === 'object' && !Array.isArray(body.reports));
    const reports = body.reports as Record<string, unknown>;
    assert.ok(reports.kpis && typeof reports.kpis === 'object');
    assert.ok(Array.isArray(reports.trend));
    assert.ok(Array.isArray(reports.channel_distribution));
    assert.ok(Array.isArray(reports.urgency_distribution));
    assert.ok(reports.sentiment_distribution && typeof reports.sentiment_distribution === 'object');
  });

  test(`user ${label} cannot query Reports for the other tenant`, { skip: !required && skipReason }, async () => {
    const response = await request('/api/reports' + reportsQuery, ownToken(), otherOrg);
    assert.equal(response.status, 403, `Cross-tenant Reports access must be denied: ${await responseDiagnostic(response)}`);
  });
}


test('AI artifact create, download integrity and cross-tenant isolation', { skip: !required && skipReason }, async () => {
  const csv = 'Metric,Value\r\nFeedback count,3\r\n';
  let artifactId = '';
  try {
    const created = await request(
      '/api/ai/artifacts?format=csv',
      tokenA,
      config.organizationA,
      'POST',
      JSON.stringify({ title: 'Multi-tenant artifact verification', source: 'chat', document: { title: 'Multi-tenant artifact verification', columns: [{ key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value' }], rows: [{ metric: 'Feedback count', value: 3 }] } }),
      'application/json',
    );
    assert.equal(created.status, 201, `Artifact creation failed: ${await responseDiagnostic(created)}`);
    const createdBody = await expectJson(created);
    assert.ok(createdBody.artifact && typeof createdBody.artifact === 'object');
    const artifact = createdBody.artifact as Record<string, unknown>;
    assert.equal(artifact.format, 'csv');
    assert.equal(artifact.source_module, 'chat');
    assert.equal(typeof artifact.id, 'string');
    artifactId = artifact.id as string;

    const downloaded = await request('/api/ai/artifacts?id=' + encodeURIComponent(artifactId), tokenA, config.organizationA);
    assert.equal(downloaded.status, 200, `Artifact download failed: ${await responseDiagnostic(downloaded)}`);
    assert.equal(downloaded.headers.get('content-type'), 'text/csv');
    assert.equal(downloaded.headers.get('x-artifact-id'), artifactId);
    assert.equal(await downloaded.text(), csv);

    const crossTenant = await request('/api/ai/artifacts?id=' + encodeURIComponent(artifactId), tokenB, config.organizationB);
    assert.equal(crossTenant.status, 404, 'An artifact from another tenant must not be discoverable or downloadable');
  } finally {
    if (artifactId) {
      const removed = await request('/api/ai/artifacts?id=' + encodeURIComponent(artifactId), tokenA, config.organizationA, 'DELETE');
      assert.ok(removed.status === 200 || removed.status === 204, `Artifact cleanup failed with HTTP ${removed.status}`);
    }
  }
});


test('Reports XLSX export persists in AI Studio and supports preview, download, archive, restore and delete', { skip: !required && skipReason }, async () => {
  const created = await request(
    '/api/ai/artifacts?format=xlsx', tokenA, config.organizationA, 'POST',
    JSON.stringify({
      title: 'Reports integration lifecycle verification',
      summary: 'Synthetic Reports export lifecycle test',
      source: 'reports',
      document: {
        title: 'Reports integration lifecycle verification',
        columns: [{ key: 'section', label: 'Section' }, { key: 'indicator', label: 'Indicator' }, { key: 'count', label: 'Count' }],
        rows: [{ section: 'Metrics', indicator: 'Total feedback', count: 42 }],
      },
      snapshot: { periodFrom: '2026-12-01', periodTo: '2026-12-08', timezone: 'UTC', totalFeedback: 42, formatVersion: 1 },
    }),
    'application/json',
  );
  assert.equal(created.status, 201, `Reports XLSX artifact creation failed: ${await responseDiagnostic(created)}`);
  const body = await expectJson(created);
  const artifact = body.artifact as Record<string, unknown>;
  assert.equal(artifact.format, 'xlsx');
  assert.equal(artifact.source_module, 'reports');
  assert.equal(typeof artifact.id, 'string');
  const id = artifact.id as string;
  try {
    const listed = await request('/api/ai/artifacts?limit=100', tokenA, config.organizationA);
    assert.equal(listed.status, 200);
    const listBody = await expectJson(listed);
    assert.ok((listBody.artifacts as Array<Record<string, unknown>>).some((item) => item.id === id && item.source_module === 'reports'));
    const downloaded = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA);
    assert.equal(downloaded.status, 200, `Reports XLSX download failed: ${await responseDiagnostic(downloaded)}`);
    assert.equal(downloaded.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const bytes = new Uint8Array(await downloaded.arrayBuffer());
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    const archived = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA, 'PATCH', JSON.stringify({ action: 'archive' }), 'application/json');
    assert.equal(archived.status, 200, `Artifact archive failed: ${await responseDiagnostic(archived)}`);
    const archivedList = await request('/api/ai/artifacts?archived=true&limit=100', tokenA, config.organizationA);
    assert.equal(archivedList.status, 200);
    const archivedBody = await expectJson(archivedList);
    assert.ok((archivedBody.artifacts as Array<Record<string, unknown>>).some((item) => item.id === id));
    const restored = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA, 'PATCH', JSON.stringify({ action: 'restore' }), 'application/json');
    assert.equal(restored.status, 200, `Artifact restore failed: ${await responseDiagnostic(restored)}`);
    const preview = await request('/api/ai/artifacts?id=' + encodeURIComponent(id) + '&preview=true', tokenA, config.organizationA);
    assert.equal(preview.status, 200, `Artifact retrieval after restore failed: ${await responseDiagnostic(preview)}`);
    const removed = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA, 'DELETE');
    assert.equal(removed.status, 200, `Artifact delete failed: ${await responseDiagnostic(removed)}`);
    const missing = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA);
    assert.equal(missing.status, 404, 'Deleted artifact must no longer be retrievable');
  } finally {
    const cleanup = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA, 'DELETE');
    assert.ok(cleanup.status === 200 || cleanup.status === 404, `Artifact cleanup failed with HTTP ${cleanup.status}`);
  }
});
test('Reports CSV export supports authenticated inline preview in AI Studio', { skip: !required && skipReason }, async () => {
  const created = await request('/api/ai/artifacts?format=csv', tokenA, config.organizationA, 'POST', JSON.stringify({
    title: 'Reports CSV preview verification', source: 'reports',
    document: { title: 'Reports CSV preview verification', columns: [{ key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value' }], rows: [{ metric: 'Feedback', value: 42 }] },
  }), 'application/json');
  assert.equal(created.status, 201, `Reports CSV artifact creation failed: ${await responseDiagnostic(created)}`);
  const body = await expectJson(created);
  const artifact = body.artifact as Record<string, unknown>;
  const id = artifact.id as string;
  try {
    assert.equal(artifact.format, 'csv');
    assert.equal(artifact.source_module, 'reports');
    const preview = await request('/api/ai/artifacts?id=' + encodeURIComponent(id) + '&preview=true', tokenA, config.organizationA);
    assert.equal(preview.status, 200, `Reports CSV preview failed: ${await responseDiagnostic(preview)}`);
    assert.match(preview.headers.get('content-disposition') ?? '', /^inline;/i);
    assert.match(await preview.text(), /Feedback/);
  } finally {
    const removed = await request('/api/ai/artifacts?id=' + encodeURIComponent(id), tokenA, config.organizationA, 'DELETE');
    assert.ok(removed.status === 200 || removed.status === 404, `CSV preview artifact cleanup failed with HTTP ${removed.status}`);
  }
});
test('Chat IA uses the configured real Gemini provider with synthetic input', { skip: !required && skipReason }, async (t) => {
  const statusResponse = await request('/api/ai', tokenA, config.organizationA);
  assert.equal(statusResponse.status, 200, `AI provider status failed: ${await responseDiagnostic(statusResponse)}`);
  const statusBody = await expectJson(statusResponse);
  assert.ok(statusBody.providers && typeof statusBody.providers === 'object');
  const providers = statusBody.providers as Record<string, unknown>;
  assert.ok(providers.gemini && typeof providers.gemini === 'object');
  const gemini = providers.gemini as Record<string, unknown>;
  assert.equal(gemini.configured, true, 'Preview runtime must have GEMINI_API_KEY configured');
  assert.equal(gemini.realWorkspaceDataEnabled, true);

  const response = await request(
    '/api/ai',
    tokenA,
    config.organizationA,
    'POST',
    JSON.stringify({ action: 'chat', message: 'Explique em uma frase a diferença entre uma opinião e uma conclusão.' }),
    'application/json',
  );
  if (await skipIfGeminiRateLimited(response, t, 'Synthetic-input chat')) return;
  assert.equal(response.status, 200, `Real Gemini chat request failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  assert.ok((body.answer as string).trim().length > 0, 'Gemini must return a non-empty answer');
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true, 'The response must identify Gemini as the provider');
  assert.equal(body.evidenceCount, 0, 'The synthetic general question must not load workspace feedback');
  assert.equal(body.evidenceScope, 'none');
});


test('Chat IA real Gemini preserves the persisted sentiment of a verified workspace record', { skip: !required && skipReason }, async (t) => {
  const tenant = await findChatTenant(1);
  if (!tenant) {
    t.skip('No persisted Gemini-analyzed feedback exists in either isolated Preview tenant; no permanent QA fixture is required.');
    return;
  }
  const record = tenant.feedbacks[0]!;
  const feedbackId = String(record.id);
  const storedSentiment = String(record.sentiment).toLocaleLowerCase('pt-BR');
  const expectedSentiment = /negativ/.test(storedSentiment) ? /negativ/i
    : /positiv/.test(storedSentiment) ? /positiv/i
      : /misto|mixed/.test(storedSentiment) ? /misto|mixed/i
        : /neutr/.test(storedSentiment) ? /neutr/i : undefined;
  assert.ok(expectedSentiment, `Unsupported persisted sentiment value: ${storedSentiment}`);

  const response = await requestChatWithRetry(
    `No feedback ID ${feedbackId}, qual é o sentimento que está registrado na análise e qual evidência do próprio texto sustenta essa classificação? Não reclassifique o registro nem compare com outros feedbacks.`,
    tenant,
  );
  if (await skipIfGeminiRateLimited(response, t, 'Single-record chat')) return;
  assert.equal(response.status, 200, `Real Gemini single-record chat failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  assert.ok((body.answer as string).trim().length > 0);
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true);
  assert.equal(body.evidenceCount, 1, 'Chat must retrieve exactly the requested tenant record');
  assert.equal(body.evidenceScope, 'single_verified_record');
  assert.match(body.answer as string, expectedSentiment!, 'Chat must preserve the sentiment stored by the real AI analysis');
  const persistedText = String(record.text).trim();
  const answerLower = (body.answer as string).toLocaleLowerCase('pt-BR');
  const evidencePhrases = persistedText
    .split(/\\s+e\\s+|[,.;:!?]\\s*/i)
    .map((phrase) => phrase.trim())
    .filter((phrase) => phrase.length >= 12);
  assert.ok(evidencePhrases.some((phrase) => answerLower.includes(phrase.toLocaleLowerCase('pt-BR'))),
    'Chat must quote at least one meaningful phrase verbatim from the exact persisted record it retrieved');
});

test('Chat IA real Gemini analyzes multiple persisted workspace records with an explicit sample scope', { skip: !required && skipReason }, async (t) => {
  const tenant = await findChatTenant(2);
  if (!tenant) {
    t.skip('Neither isolated Preview tenant has two persisted Gemini-analyzed feedback records; workspace analysis requires a provisioned sample.');
    return;
  }
  const response = await requestChatWithRetry('Analise os feedbacks disponíveis neste workspace. Identifique os principais padrões de sentimento e ressalte as limitações da amostra.', tenant);
  if (await skipIfGeminiRateLimited(response, t, 'Workspace analysis')) return;
  assert.equal(response.status, 200, `Real Gemini workspace analysis failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  assert.ok((body.answer as string).trim().length > 0);
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true);
  assert.equal(body.evidenceScope, 'recent_sample');
  assert.ok(typeof body.evidenceCount === 'number' && body.evidenceCount >= 2,
    `Workspace analysis must include at least two persisted records; received evidenceCount=${String(body.evidenceCount)}, evidenceMeta=${JSON.stringify(body.evidenceMeta)}`);
});

test('Chat IA real Gemini distinguishes user-supplied text from an unverified workspace record', { skip: !required && skipReason }, async (t) => {
  const response = await requestChatWithRetry('No feedback ID 999999999, analise o texto original: "O atendimento foi rápido, mas a solução não resolveu meu problema." Informe o sentimento, mas deixe claro se esse registro foi verificado no workspace.');
  if (await skipIfGeminiRateLimited(response, t, 'Unverified-record chat')) return;
  assert.equal(response.status, 200, `Real Gemini unverified-record chat failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  assert.ok((body.answer as string).trim().length > 0);
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true);
  assert.equal(body.evidenceCount, 1);
  assert.equal(body.evidenceScope, 'single_user_supplied_text');
  assert.match(body.answer as string, /não verificado|não está verificado|não corresponde a um (?:registro|feedback) verificado|não foi encontrado|não pôde ser verificado|não pode ser verificado|não foi verificado|não consta|não localizado/i,
    'Chat must explicitly disclose that the supplied text was not verified as a workspace record');
});

test('Chat IA real Gemini classifies a mixed batch without confusing operational facts with sentiment', { skip: !required && skipReason }, async (t) => {
  const message = [
    'Analise individualmente as quatro mensagens abaixo. Para cada uma, informe o sentimento e justifique com o texto original:',
    '1. Gostei muito da nova interface. Ficou mais organizada e fácil de utilizar.',
    '2. Não gostei da atualização. Antes eu encontrava as ferramentas rapidamente, agora está tudo confuso.',
    '3. O atendimento foi excelente, mas meu problema continua sem solução.',
    '4. A versão 2.4 foi publicada nesta manhã.',
  ].join('\n');
  const response = await requestChatWithRetry(message);
  if (await skipIfGeminiRateLimited(response, t, 'Mixed-batch chat')) return;
  assert.equal(response.status, 200, `Real Gemini batch chat failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  const answer = body.answer as string;
  assert.match(answer, /\|\s*1\s*\|[\s\S]{0,500}Positivo/i);
  assert.match(answer, /\|\s*2\s*\|[\s\S]{0,500}Negativo/i);
  assert.match(answer, /\|\s*3\s*\|[\s\S]{0,600}Misto/i);
  assert.match(answer, /\|\s*4\s*\|[\s\S]{0,500}(?:Neutro|Nenhum sentimento explícito|sem sentimento explícito)/i);
  assert.equal(body.evidenceCount, 0, 'Direct-text batches must not be contaminated by workspace records');
  assert.equal(body.evidenceScope, 'none', 'Direct-text batch prompts must bypass workspace evidence');
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true);
});

test('Chat IA real Gemini calibrates urgency independently from sentiment and workaround availability', { skip: !required && skipReason }, async (t) => {
  const message = [
    'Classifique a urgência de cada situação com exatamente um nível: Baixa, Média, Alta ou Crítica. Responda obrigatoriamente em uma única tabela Markdown com as colunas Nº | Texto original completo | Análise semântica concisa. Copie cada texto original integralmente, sem paráfrases, e explique brevemente o impacto:',
    '1. Desde ontem, toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h.',
    '2. O aplicativo fecha ao abrir relatórios. A falha acontece desde ontem.',
    '3. O botão de exportação falhou, mas consegui baixar o arquivo manualmente. Não há prazo ou impacto adicional.',
  ].join('\n');
  const response = await requestChatWithRetry(message);
  if (await skipIfGeminiRateLimited(response, t, 'Urgency chat')) return;
  assert.equal(response.status, 200, `Real Gemini urgency chat failed: ${await responseDiagnostic(response)}`);
  const body = await expectJson(response);
  assert.equal(typeof body.answer, 'string');
  const answer = body.answer as string;
  assert.match(answer, /\|\s*1\s*\|[\s\S]{0,600}Crítica/i);
  assert.match(answer, /\|\s*2\s*\|[\s\S]{0,600}Alta/i);
  assert.match(answer, /\|\s*3\s*\|[\s\S]{0,600}Baixa/i);
  assert.equal(body.evidenceCount, 0);
  assert.equal(body.evidenceScope, 'none', 'Direct-text urgency prompts must bypass workspace evidence');
  assert.equal(typeof body.model, 'string');
  assert.equal((body.model as string).startsWith('gemini/'), true);
});

