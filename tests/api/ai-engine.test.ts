import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { analyzeFeedbackWithAI, classifyFeedbackComplexity, answerWorkspaceQuestion, answerWorkspaceQuestionWithArtifact, getAIProviderStatus, getFeedbackAnalysisCacheIdentity, inferChatArtifactFormat, isWorkspaceFeedbackIntent } from '../../server/lib/ai-engine.ts';
import type { NormalizedFeedback } from '../../server/lib/types.ts';
import { mockFetch, setEnv } from './helpers.ts';

let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

const feedback: NormalizedFeedback = {
  id: '101', dedupeKey: 'support:ext-101', source: 'support', channel: 'email', externalId: 'ext-101',
  author: { name: 'Private Person', email: 'person@example.com' },
  subject: 'Help needed from person@example.com',
  text: 'The support was kind, but I was dissatisfied with the three-day wait. Call +1 555 123 4567. See https://private.example/ticket/1',
  rating: 2, createdAt: '2026-11-25T10:00:00.000Z', receivedAt: '2026-11-25T10:01:00.000Z', metadata: {},
};

const validAnalysis = {
  sentiment: { label: 'negative', score: -0.4 }, category: 'Support delay', topics: ['response time'],
  urgency: { score: 67, level: 'high', reasons: ['Three-day wait'] }, confidence: 0.91,
  summary: 'Customer appreciates the support but is dissatisfied with the delay.',
  sentimentAspects: [{ aspect: 'Response time', sentiment: 'negative', evidence: ['I was dissatisfied with the three-day wait'] }],
  details: { intent: { label: 'complaint', confidence: 0.95, evidence: ['three-day wait'] }, confidenceNotes: [] },
};

describe('Feedback analysis cache identity', () => {
  it('is stable for the same feedback and isolated by organization', () => {
    restoreEnv = setEnv({ GEMINI_MODEL: 'cache-model-v1' });
    const first = getFeedbackAnalysisCacheIdentity(feedback, 'org-one');
    const repeated = getFeedbackAnalysisCacheIdentity({ ...feedback }, 'org-one');
    const otherTenant = getFeedbackAnalysisCacheIdentity(feedback, 'org-two');
    assert.equal(first.fingerprint, repeated.fingerprint);
    assert.notEqual(first.fingerprint, otherTenant.fingerprint);
    assert.equal(first.model, 'cache-model-v1');
    assert.equal(first.schemaVersion, 'clarithmia.feedback.v1');
  });

  it('invalidates the fingerprint when analysis-relevant feedback or model configuration changes', () => {
    restoreEnv = setEnv({ GEMINI_MODEL: 'cache-model-v1' });
    const baseline = getFeedbackAnalysisCacheIdentity(feedback, 'org-one').fingerprint;
    assert.notEqual(getFeedbackAnalysisCacheIdentity({ ...feedback, text: feedback.text + ' Updated.' }, 'org-one').fingerprint, baseline);
    assert.notEqual(getFeedbackAnalysisCacheIdentity({ ...feedback, rating: 5 }, 'org-one').fingerprint, baseline);
    assert.notEqual(getFeedbackAnalysisCacheIdentity({ ...feedback, language: 'pt' }, 'org-one').fingerprint, baseline);
    restoreEnv();
    restoreEnv = setEnv({ GEMINI_MODEL: 'cache-model-v2' });
    assert.notEqual(getFeedbackAnalysisCacheIdentity(feedback, 'org-one').fingerprint, baseline);
  });
});

describe('Chat IA artifact intent detection', () => {
  it('defaults reports and generic files to PDF while choosing PPTX for presentations', () => {
    for (const prompt of [
      'Me dê o relatório',
      'Prepare um arquivo com esses resultados',
      'Transforme isso em documento',
      'Generate a report',
    ]) assert.equal(inferChatArtifactFormat(prompt), 'pdf', prompt);
    assert.equal(inferChatArtifactFormat('Crie uma apresentação'), 'pptx');
    assert.equal(inferChatArtifactFormat('Make a presentation'), 'pptx');
    assert.equal(inferChatArtifactFormat('Monte slides para a equipe'), 'pptx');
  });

  it('respects explicit CSV, Excel, PDF and PowerPoint formats', () => {
    assert.equal(inferChatArtifactFormat('Quero os dados em CSV'), 'csv');
    assert.equal(inferChatArtifactFormat('Gere uma planilha Excel'), 'xlsx');
    assert.equal(inferChatArtifactFormat('Prepare um relatório em PDF'), 'pdf');
    assert.equal(inferChatArtifactFormat('Quero o arquivo PPTX'), 'pptx');
    assert.equal(inferChatArtifactFormat('Exportar para PowerPoint'), 'pptx');
  });

  it('does not convert ordinary informational questions into files', () => {
    for (const prompt of ['Como está o workspace?', 'Explique o que é um relatório', 'Bom dia']) {
      assert.equal(inferChatArtifactFormat(prompt), null, prompt);
    }
  });
});

describe('Chat IA workspace intent detection', () => {
  it('loads workspace evidence for natural audience questions without feedback keywords', () => {
    const prompts = [
      'O que nossos clientes estão dizendo sobre o atendimento?',
      'Me dê o relatório',
      'Prepare uma apresentação com os resultados',
      'Como nossa audiência reagiu ao último vídeo?',
      'Quais são as maiores dores dos usuários?',
      'O que os seguidores mais pedem?',
      'What do customers think about the new pricing?',
      'What are viewers asking for?',
      'Which topics keep coming up in our community?',
      'How are subscribers responding to the new format?',
      'What should we prioritize based on what users want?',
    ];
    for (const prompt of prompts) assert.equal(isWorkspaceFeedbackIntent(prompt), true, prompt);
  });

  it('does not load workspace evidence for unrelated general questions', () => {
    const prompts = [
      'How do I write better TypeScript code?',
      'Qual é uma boa receita de pão?',
      'What do you think about this movie?',
      'Explain the rules of virtual motorsport.',
    ];
    for (const prompt of prompts) assert.equal(isWorkspaceFeedbackIntent(prompt), false, prompt);
  });
});

describe('economic feedback triage', () => {
  it('routes short, clear feedback to the simple tier', () => {
    const result = classifyFeedbackComplexity({ text: 'Adorei o atendimento, obrigado!', rating: 5 });
    assert.equal(result.complexity, 'simple');
    assert.equal(result.reason, 'short_and_unambiguous');
  });
  it('keeps critical and ambiguous feedback out of the cheapest tier', () => {
    assert.equal(classifyFeedbackComplexity({ text: 'Dados expostos de todos os usuários.' }).complexity, 'complex');
    assert.equal(classifyFeedbackComplexity({ text: 'Gostei, mas talvez o problema continue.' }).complexity, 'standard');
    assert.equal(classifyFeedbackComplexity({ text: 'x'.repeat(1500) }).complexity, 'complex');
  });
  it('passes the offline PT/EN/ES triage benchmark with conservative risk recall', () => {
    const cases: Array<{ text: string; rating?: number; expected: 'simple' | 'standard' | 'complex' }> = [
      { text: 'Adorei o atendimento, obrigado!', rating: 5, expected: 'simple' },
      { text: 'Excelente produto, muito obrigado.', rating: 5, expected: 'simple' },
      { text: 'Ótimo suporte!', rating: 5, expected: 'simple' },
      { text: 'Excellent service, thank you!', rating: 5, expected: 'simple' },
      { text: 'Love the new design.', rating: 5, expected: 'simple' },
      { text: 'Great experience!', rating: 4, expected: 'simple' },
      { text: 'Excelente servicio, muchas gracias!', rating: 5, expected: 'simple' },
      { text: 'Me encanta esta función.', rating: 5, expected: 'simple' },
      { text: 'Gostei, mas o preço ainda me preocupa.', rating: 3, expected: 'standard' },
      { text: 'The app is useful, however login is unreliable.', rating: 3, expected: 'standard' },
      { text: 'No me gustó la última actualización.', rating: 2, expected: 'standard' },
      { text: 'Não gostei.', rating: 1, expected: 'standard' },
      { text: 'Não gostei do produto.', expected: 'standard' },
      { text: 'Not good at all.', expected: 'standard' },
      { text: 'No me gusta.', expected: 'standard' },
      { text: 'Não funciona.', expected: 'standard' },
      { text: 'This does not work.', expected: 'standard' },
      { text: 'No funciona.', expected: 'standard' },
      { text: 'Refund requested because the order arrived late.', rating: 2, expected: 'standard' },
      { text: 'Talvez eu continue usando, ainda não tenho certeza.', expected: 'standard' },
      { text: 'Customer data breach exposed private records.', expected: 'complex' },
      { text: 'Dados expostos de todos os usuários.', expected: 'complex' },
      { text: 'Filtración de datos de clientes.', expected: 'complex' },
      { text: 'El servicio está caído para todos los usuarios.', expected: 'complex' },
      { text: 'System outage affecting the entire team.', expected: 'complex' },
      { text: 'Perda de dados e cobrança indevida para toda a equipe.', expected: 'complex' },
      { text: 'Potential lawsuit after a serious safety incident.', expected: 'complex' },
      { text: 'Multiple failures, errors, delays and crashes reported in one long incident.', expected: 'complex' },
    ];
    const counts = { simple: 0, standard: 0, complex: 0 };
    let exact = 0;
    for (const item of cases) {
      const actual = classifyFeedbackComplexity({ text: item.text, ...(item.rating !== undefined ? { rating: item.rating } : {}) }).complexity;
      counts[actual] += 1;
      if (actual === item.expected) exact += 1;
      if (item.expected === 'complex') assert.notEqual(actual, 'simple', item.text);
    }
    assert.ok(exact / cases.length >= 0.95, `triage benchmark accuracy ${(exact / cases.length * 100).toFixed(1)}%; distribution ${JSON.stringify(counts)}`);
  });
  it('keeps low-rated short feedback out of the cheapest tier', () => {
    assert.equal(classifyFeedbackComplexity({ text: 'Não gostei.', rating: 1 }).complexity, 'standard');
    assert.equal(classifyFeedbackComplexity({ text: 'No me gustó.', rating: 1 }).complexity, 'standard');
  });
  it('classifies clear praise in English and Spanish as simple', () => {
    assert.equal(classifyFeedbackComplexity({ text: 'Excellent service, thank you!', rating: 5 }).complexity, 'simple');
    assert.equal(classifyFeedbackComplexity({ text: 'Excelente servicio, muchas gracias!', rating: 5 }).complexity, 'simple');
  });
  it('routes multilingual security and service outage signals conservatively', () => {
    assert.equal(classifyFeedbackComplexity({ text: 'Customer data breach exposed private records.' }).complexity, 'complex');
    assert.equal(classifyFeedbackComplexity({ text: 'El servicio está caído para todos los usuarios.' }).complexity, 'complex');
    assert.equal(classifyFeedbackComplexity({ text: 'Filtración de datos de clientes.' }).complexity, 'complex');
  });
  it('selects the configured economy model for simple feedback', async () => {
    restoreEnv = setEnv({ GEMINI_API_KEY: 'gemini-test-key', GEMINI_MODEL: 'gemini-standard-test', GEMINI_ECONOMY_MODEL: 'gemini-economy-test', GEMINI_GEMINI_ECONOMY_TEST_INPUT_USD_PER_MILLION_TOKENS: '0.1', GEMINI_GEMINI_ECONOMY_TEST_OUTPUT_USD_PER_MILLION_TOKENS: '0.2' });
    const mock = mockFetch((url) => {
      assert.match(url.pathname, /models\/gemini-economy-test:generateContent$/);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(validAnalysis) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 } }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'Adorei o atendimento, obrigado!', rating: 5 }, Date.now() + 7000);
    assert.equal(result.model, 'gemini/gemini-economy-test');
    assert.equal(result.routing?.complexity, 'simple');
    assert.deepEqual(result.telemetry, { provider: 'gemini', model: 'gemini-economy-test', inputTokens: 100, outputTokens: 50, totalTokens: 150, latencyMs: result.telemetry?.latencyMs, attempts: 1, estimatedCostUsd: 0.00002 });
    assert.equal(mock.calls.length, 1);
  });
});

describe('Gemini primary provider routing', () => {
  it('uses Gemini for general chat even when a Groq key is also configured', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'gemini-test-key', GROQ_API_KEY: 'groq-unused-test-key',
      GEMINI_MODEL: 'gemini-test-model',
    });
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      assert.match(url.pathname, /models\/gemini-test-model:generateContent$/);
      const body = JSON.parse(String(init.body)) as { generationConfig: { maxOutputTokens: number } };
      assert.ok(body.generationConfig.maxOutputTokens <= 1800);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Explicação geral sintética.' }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Explique o que é análise SWOT.', { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.equal(mock.calls.length, 1);
  });

  it('uses Gemini for real workspace feedback analysis and sends a bounded, redacted request', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'gemini-test-key', GROQ_API_KEY: 'groq-unused-test-key',
      GEMINI_MODEL: 'gemini-test-model',
    });
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      const body = JSON.parse(String(init.body)) as { generationConfig: { maxOutputTokens: number }; contents: Array<{ parts: Array<{ text: string }> }> };
      assert.ok(body.generationConfig.maxOutputTokens <= 2600);
      const prompt = body.contents.flatMap((item) => item.parts).map((part) => part.text).join(' ');
      assert.match(prompt, /Single-record isolation/);
      assert.doesNotMatch(prompt, /person@example\.com|private\.example|555 123 4567/);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(validAnalysis) }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'negative');
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.equal(mock.calls.length, 1);
  });

  it('reports Gemini as the sole provider for workspace and general AI tasks', () => {
    restoreEnv = setEnv({
      GEMINI_API_KEY: 'gemini-test-key', GROQ_API_KEY: 'groq-unused-test-key',
      GEMINI_MODEL: 'gemini-test-model',
    });
    const status = getAIProviderStatus();
    assert.equal(status.strategy, 'gemini_only');
    assert.equal(status.gemini.configured, true);
    assert.equal(status.gemini.realWorkspaceDataEnabled, true);
    assert.equal(status.taskRouting.general_assistant, 'gemini_only');
    assert.equal(status.taskRouting.feedback_analysis, 'gemini_only');
    assert.match(status.realDataPolicy, /Gemini is the sole AI provider/i);
  });
});

describe('central AI provider engine', () => {
  it('uses Gemini for real workspace analysis and redacts contact data before sending', async () => {
    restoreEnv = setEnv({
      GEMINI_API_KEY: 'gemini-test-key', GROQ_API_KEY: 'groq-unused-test-key',
      GEMINI_MODEL: 'gemini-test-model',
    });
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      assert.match(url.pathname, /models\/gemini-test-model:generateContent$/);
      const request = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }>; generationConfig: { maxOutputTokens: number; responseMimeType: string } };
      assert.ok(request.generationConfig.maxOutputTokens >= 1800 && request.generationConfig.maxOutputTokens <= 2600);
      assert.equal(request.generationConfig.responseMimeType, 'application/json');
      const serialized = JSON.stringify(request.contents);
      assert.match(serialized, /Single-record isolation/);
      assert.match(serialized, /does not prove lag caused a loss/);
      assert.match(serialized, /overall confidence describes the reliability/);
      assert.match(serialized, /choose a concise, specific category/);
      assert.match(serialized, /Strict separation of evaluation from operational facts/i);
      assert.match(serialized, /“consegui baixar por CSV manual” is not praise/i);
      assert.match(serialized, /“consigo encontrar tudo” does not cancel “não gostei”/i);
      assert.match(serialized, /never use channel, source, rating, language, IDs or other metadata as quoted evidence/);
      assert.ok(!serialized.includes('person@example.com'));
      assert.ok(!serialized.includes('+1 555 123 4567'));
      assert.ok(!serialized.includes('private.example'));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(validAnalysis) }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'negative');
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.equal(result.schemaVersion, 'clarithmia.feedback.v1');
    assert.equal(mock.calls.length, 1);
  });

  it('acquires and releases a shared Groq lease around provider calls', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
      AI_GROQ_SHARED_LIMITER_ENABLED: 'true',
      SUPABASE_URL: 'https://test-project.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-test-key',
    });
    const mock = mockFetch((url, init) => {
      if (url.pathname.endsWith('/rpc/try_acquire_ai_provider_lease')) {
        assert.equal(url.origin, 'https://test-project.supabase.co');
        assert.equal(init.method, 'POST');
        const body = JSON.parse(String(init.body)) as { p_organization_id: string | null; p_max_global: number; p_max_per_org: number };
        assert.equal(body.p_organization_id, '6209f8cd-0fe5-4a12-9d9e-980b3018c25b');
        assert.equal(body.p_max_global, 12);
        assert.equal(body.p_max_per_org, 2);
        return new Response('true', { status: 200 });
      }
      if (url.hostname === 'api.groq.com') {
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validAnalysis) } }] }), { status: 200 });
      }
      if (url.pathname.endsWith('/rpc/release_ai_provider_lease')) return new Response('true', { status: 200 });
      throw new Error('Unexpected outbound request: ' + url.href);
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000, '6209f8cd-0fe5-4a12-9d9e-980b3018c25b');
    assert.equal(result.sentiment.label, 'negative');
    assert.deepEqual(mock.calls.map((call) => new URL(call.url).pathname.split('/').pop()), [
      'try_acquire_ai_provider_lease', 'completions', 'release_ai_provider_lease',
    ]);
    assert.equal(mock.calls[0]?.headers.authorization, 'Bearer service-test-key');
  });

  it('fails closed and does not call Groq when shared capacity is unavailable', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
      AI_GROQ_SHARED_LIMITER_ENABLED: 'true',
      SUPABASE_URL: 'https://test-project.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-test-key',
    });
    const mock = mockFetch((url) => {
      assert.ok(url.pathname.endsWith('/rpc/try_acquire_ai_provider_lease'));
      return new Response('false', { status: 200 });
    });
    restoreFetch = mock.restore;
    await assert.rejects(
      analyzeFeedbackWithAI(feedback, Date.now() + 7000, '6209f8cd-0fe5-4a12-9d9e-980b3018c25b'),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AI_CAPACITY_EXCEEDED',
    );
    assert.equal(mock.calls.length, 1);
    assert.equal(new URL(mock.calls[0]!.url).hostname, 'test-project.supabase.co');
  });
  it('sends real workspace feedback to Gemini with contact data redacted', async () => {
    restoreEnv = setEnv({
      GEMINI_API_KEY: 'gemini-test-key', GEMINI_MODEL: 'gemini-test-model',
      GROQ_API_KEY: 'groq-unused-test-key', AI_GEMINI_REAL_DATA_ENABLED: 'false',
    });
    let prompt = '';
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      const request = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
      prompt = request.contents.flatMap((item) => item.parts).map((part) => part.text).join(' ');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(validAnalysis) }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'negative');
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.match(prompt, /Single-record isolation/);
    assert.match(prompt, /\[email redacted\]/);
    assert.doesNotMatch(prompt, /person@example\.com|private\.example|555 123 4567/);
    assert.equal(mock.calls.length, 1);
  });

  it('uses Gemini model-default thinking mode and retries a transient 503 once', async () => {
    restoreEnv = setEnv({
      GEMINI_API_KEY: 'gemini-test-key', GEMINI_MODEL: 'gemini-test-model',
    });
    let calls = 0;
    const mock = mockFetch((url, init) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      const body = JSON.parse(String(init.body)) as { generationConfig: { thinkingConfig?: unknown } };
      assert.equal(body.generationConfig.thinkingConfig, undefined);
      calls++;
      if (calls === 1) return new Response(JSON.stringify({ error: { message: 'synthetic overloaded' } }), { status: 503 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Resposta rápida.' }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Explique em uma frase o que é feedback.', { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.equal(result.answer, 'Resposta rápida.');
    assert.equal(result.model, 'gemini/gemini-test-model');
    assert.equal(mock.calls.length, 2);
  });

  it('does not retry or switch away from Gemini when Gemini is rate-limited', async () => {
    restoreEnv = setEnv({
      GEMINI_API_KEY: 'gemini-test-key', GROQ_API_KEY: 'groq-unused-test-key',
      GEMINI_MODEL: 'gemini-test-model',
    });
    const mock = mockFetch((url) => {
      assert.equal(url.hostname, 'generativelanguage.googleapis.com');
      return new Response(JSON.stringify({ error: { message: 'synthetic rate limit' } }), { status: 429, headers: { 'retry-after': '2' } });
    });
    restoreFetch = mock.restore;
    await assert.rejects(
      analyzeFeedbackWithAI(feedback, Date.now() + 7000),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AI_RATE_LIMITED',
    );
    assert.equal(mock.calls.length, 1);
  });

  it('answers greetings conversationally without requiring workspace evidence', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const system = request.messages.find((message) => message.role === 'system')?.content ?? '';
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(system, /greet people warmly/i);
      assert.match(system, /general knowledge/i);
      assert.match(prompt, /For greetings, small talk, thanks/i);
      assert.match(prompt, /User message: Oi ClarithmIA tudo bem\?/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Olá! Tudo ótimo por aqui. 😊 Como posso ajudar você a entender melhor os feedbacks do seu workspace?' } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Oi ClarithmIA tudo bem?', { feedbackCountInContext: 0 }, Date.now() + 7000);
    assert.match(result.answer, /Olá!/);
    assert.equal(result.model, 'groq/openai/gpt-oss-120b');
    assert.equal(mock.calls.length, 1);
  });

  it('preserves every user-supplied item in direct multi-item analysis requests', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'gemini-test-key', GEMINI_MODEL: 'gemini-test-model' });
    const suppliedItems = Array.from({ length: 12 }, (_, index) => (index + 1) + '. "Frase de teste ' + (index + 1) + '."').join('\n');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { contents: Array<{ role: string; parts: Array<{ text: string }> }>; generationConfig: { maxOutputTokens: number } };
      const prompt = request.contents.find((item) => item.role === 'user')?.parts.map((part) => part.text).join('') ?? '';
      assert.match(prompt, /reproduce the complete source text verbatim/i);
      assert.match(prompt, /one result for every source message/i);
      assert.match(prompt, /Do not invent a domain/i);
      assert.match(prompt, /never use placeholders, paraphrase, truncate or complete it/i);
      assert.match(prompt, /Strict separation of evaluation from operational facts/i);
      assert.match(prompt, /“consegui baixar por CSV manual” is not praise/i);
      assert.match(prompt, /“consigo encontrar tudo” does not cancel “não gostei”/i);
      assert.match(prompt, /“a fila continua crescendo” do not prove dissatisfaction/i);
      assert.ok(request.generationConfig.maxOutputTokens >= 2000 && request.generationConfig.maxOutputTokens <= 3000);
      const rows = Array.from({ length: 12 }, (_, index) => '| ' + (index + 1) + ' | "Frase de teste ' + (index + 1) + '." | Análise |');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Recebi e analisei 12 itens.\n\n| Nº | Texto original completo | Resultado |\n|---|---|---|\n' + rows.join('\n') }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise cada frase fornecida, sem consultar o workspace:\n' + suppliedItems, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    for (let index = 1; index <= 12; index++) assert.ok(result.answer.includes('| ' + index + ' |'));
    assert.match(result.answer, /12 itens/);
    assert.equal(mock.calls.length, 1);
  });

  it('scales direct-batch response tokens down for small batches while preserving all rows', async () => {
    restoreEnv = setEnv({ GEMINI_API_KEY: 'gemini-test-key', GEMINI_MODEL: 'gemini-test-model' });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { generationConfig: { maxOutputTokens: number } };
      assert.ok(request.generationConfig.maxOutputTokens >= 700);
      assert.ok(request.generationConfig.maxOutputTokens <= 3000);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text:
        '| Nº | Texto original completo | Resultado |\n|---|---|---|\n| 1 | "Gostei do suporte." | Positivo |\n| 2 | "O prazo foi longo." | Neutro |'
      }] } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(
      'Analise estas mensagens:\n1. "Gostei do suporte."\n2. "O prazo foi longo."',
      { scope: 'none', feedbacks: [] }, Date.now() + 7000,
    );
    assert.match(result.answer, /Gostei do suporte/);
    assert.match(result.answer, /O prazo foi longo/);
    assert.equal(mock.calls.length, 1);
  });

  it('normalizes direct-batch sentiment labels using explicit source evidence', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const inputs = [
      '1. "Não gostei da nova disposição dos menus, mas consigo encontrar tudo."',
      '2. "O sistema está indisponível para todos os operadores há duas horas."',
      '3. "Gostei do atendimento, mas meu problema não foi resolvido."',
      '4. "A exportação falhou, mas consegui baixar por CSV manual."',
      '5. "Por que vocês ainda não corrigiram esse problema? Já tentei utilizar o recurso várias vezes e continuo sem conseguir."',
    ].join('\n');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /Strict separation of evaluation from operational facts/i);
      const rows = [
        '| 1 | Não gostei da nova disposição dos menus, mas consigo encontrar tudo. | Sentimento: Misto. |',
        '| 2 | O sistema está indisponível para todos os operadores há duas horas. | Sentimento: Negativo. |',
        '| 3 | Gostei do atendimento, mas meu problema não foi resolvido. | Sentimento: Positivo. |',
        '| 4 | A exportação falhou, mas consegui baixar por CSV manual. | Sentimento: Misto. |',
        '| 5 | Por que vocês ainda não corrigiram esse problema? Já tentei utilizar o recurso várias vezes e continuo sem conseguir. | Sentimento: Neutro. |',
      ];
      return new Response(JSON.stringify({ choices: [{ message: { content: '| Nº | Texto original completo | Análise semântica concisa |\n|---|---|---|\n' + rows.join('\n') }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise individualmente cada feedback:\n' + inputs, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.match(result.answer, /1 \| Não gostei[\s\S]*?Sentimento: Negativo/i);
    assert.match(result.answer, /2 \| O sistema[\s\S]*?Sentimento: Neutro/i);
    assert.match(result.answer, /3 \| Gostei[\s\S]*?Sentimento: Misto/i);
    assert.match(result.answer, /4 \| A exportação[\s\S]*?Sentimento: Neutro/i);
    assert.match(result.answer, /5 \| Por que vocês[\s\S]*?Sentimento: Negativo/i);
    assert.match(result.answer, /5 itens recebidos foram encontrados/i);
    assert.equal(mock.calls.length, 1);
  });

  it('repairs missing or truncated direct-batch rows and validates exact source text', async () => {
    restoreEnv = setEnv({
      AI_TEST_ALLOW_GROQ: 'true', AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
      AI_GROQ_SHARED_LIMITER_ENABLED: 'false',
    });
    const inputRows = Array.from({ length: 12 }, (_, index) => (index + 1) + '. "Texto original completo ' + (index + 1) + '."');
    inputRows[11] = '12. "Toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h."';
    const inputItems = inputRows.join('\n');
    let call = 0;
    const capturedPrompts: string[] = [];
    const repairTokenBudgets: number[] = [];
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }>; max_completion_tokens?: number };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      capturedPrompts.push(prompt);
      call++;
      if (call === 1) {
        const rows = Array.from({ length: 7 }, (_, index) => '| ' + (index + 1) + ' | "Texto original completo ' + (index + 1) + '." | Análise |');
        return new Response(JSON.stringify({ choices: [{ message: { content: '| Nº | Texto | Resultado |\n|---|---|---|\n' + rows.join('\n') }, finish_reason: 'stop' }] }), { status: 200 });
      }
      repairTokenBudgets.push(request.max_completion_tokens ?? 2200);
      const rows = Array.from({ length: 5 }, (_, index) => {
        const number = index + 8;
        const original = number === 12 ? 'Toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h.' : 'Texto original completo ' + number + '.';
        return '| ' + number + ' | "' + original + '" | ' + (number === 12 ? 'Neutro; urgência Alta.' : 'Análise complementar') + ' |';
      });
      return new Response(JSON.stringify({ choices: [{ message: { content: '| Nº | Texto original completo | Análise |\n|---|---|---|\n' + rows.join('\n') }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise todas as mensagens:\n' + inputItems, { scope: 'recent_sample', feedbacks: [{ id: 999, text: 'must not be used' }] }, Date.now() + 7000);
    for (let index = 1; index <= 11; index++) assert.match(result.answer, new RegExp('Texto original completo ' + index));
    assert.match(result.answer, /Toda a equipe está impedida de enviar propostas\. O prazo contratual termina hoje às 17h\./);
    assert.match(result.answer, /todos os 12 itens recebidos/);
    assert.match(result.answer, /urgência Crítica/i);
    assert.equal(call, 2);
    assert.match(capturedPrompts[0] ?? '', /Toda a equipe está impedida de enviar propostas/);
    assert.match(capturedPrompts[0] ?? '', /"scope":"none"/);
    assert.match(capturedPrompts[0] ?? '', /"feedbackCountInPrompt":0/);
    assert.match(capturedPrompts[1] ?? '', /Missing source items/);
    assert.match(capturedPrompts[1] ?? '', /Toda a equipe está impedida de enviar propostas/);
    assert.ok((repairTokenBudgets[0] ?? 2200) < 2200, 'repair token cap should scale with the missing rows instead of reserving the full maximum');
  });

  it('normalizes malformed nested analysis fields before returning them to the UI', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const malformed = {
      ...validAnalysis,
      details: {
        intent: { label: 'unexpected', confidence: 9, evidence: ['supported evidence', 42] },
        emotionalIntensity: 140,
        rootCause: { hypothesis: { unexpected: true }, needsInvestigation: 'false', contributingFactors: ['factor', null] },
        impact: { confidence: -2, experience: 42 },
        recommendations: [
          { action: 'delete_workspace', title: 'Investigate safely', rationale: 'The evidence requires a human review.', evidence: ['signal'] },
          null,
          { action: 'monitor', title: '', rationale: 'Missing title should be rejected.' },
        ],
        confidenceNotes: [],
      },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(malformed) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    // Invalid intent labels are omitted rather than replaced with a misleading classification.
    assert.equal(result.details?.intent, undefined);
    assert.equal(result.details?.emotionalIntensity, 100);
    // A malformed/empty hypothesis must be omitted, not rendered as an empty cause card.
    assert.equal(result.details?.rootCause, undefined);
    assert.equal(result.details?.impact?.confidence, 0);
    assert.equal(result.details?.recommendations, undefined); // no exact source excerpt supports the recommendation.
    assert.ok(result.details?.confidenceNotes?.some((note) => /limited context/i.test(note)));
  });

  it('disambiguates bot terminology from sentence context instead of keyword matching', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const gamingFeedback: NormalizedFeedback = {
      ...feedback, id: 'bot-game-1', subject: 'Race difficulty',
      text: 'How can you struggle against bots on this racing track?',
    };
    const semanticAnalysis = {
      ...validAnalysis,
      sentiment: { label: 'negative', score: -0.35 },
      category: 'Gameplay difficulty',
      topics: ['computer-controlled opponents', 'racing performance'],
      semanticContext: {
        domain: 'Gaming / virtual racing',
        interpretation: '“Bots” refers to computer-controlled opponents in the racing game.',
        ambiguousTerms: ['bots'],
        confidence: 0.94,
      },
    };
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
      assert.match(JSON.stringify(request.messages), /Semantic context is mandatory before classification/);
      assert.match(JSON.stringify(request.messages), /computer-controlled opponent/);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(semanticAnalysis) } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(gamingFeedback, Date.now() + 7000);
    assert.equal(result.category, 'Gameplay difficulty');
    assert.equal(result.details?.semanticContext?.domain, 'Gaming / virtual racing');
    assert.match(result.details?.semanticContext?.interpretation ?? '', /computer-controlled opponents/);
    assert.deepEqual(result.details?.semanticContext?.ambiguousTerms, ['bots']);
    assert.equal(mock.calls.length, 1);
  });

  it('accepts evidence only when it is an exact excerpt from the feedback text or subject', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const withMetadata = {
      ...validAnalysis,
      details: {
        intent: { label: 'complaint', confidence: 0.9, evidence: ['three-day wait', 'email', '2'] },
        rootCause: { hypothesis: '', contributingFactors: [], evidence: ['email'], needsInvestigation: true },
      },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(withMetadata) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.deepEqual(result.details?.intent?.evidence, ['three-day wait']);
    assert.equal(result.details?.rootCause, undefined);
  });

  it('does not derive negative sentiment from a score without explicit evaluative evidence', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const contradictory = { ...validAnalysis, sentiment: { label: 'negative', score: -0.72 }, sentimentAspects: [] };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(contradictory) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'neutral');
    assert.equal(result.sentiment.score, -0.72);
    assert.equal(mock.calls.length, 1);
  });

  it('derives urgency level from the numeric score instead of trusting a contradictory label', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const contradictory = { ...validAnalysis, urgency: { score: 20, level: 'high', reasons: ['No time-sensitive risk stated'] } };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(contradictory) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.urgency.score, 20);
    assert.equal(result.urgency.level, 'low');
    assert.equal(result.urgency.inboxLevel, 'low');
  });


  it('strips cross-record claims and unsupported evidence from individual analysis', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const fabricated = {
      ...validAnalysis,
      summary: 'This is identical to feedback ID 8 in workspace history.',
      details: {
        intent: { label: 'complaint', confidence: 0.9, evidence: ['three-day wait', 'feedback ID 1040'] },
        rootCause: { hypothesis: 'Other feedbacks show a recurring outage.', contributingFactors: ['The last 19 feedbacks mention this'], evidence: ['workspace history'] },
        impact: { experience: 'This reduced retention across the audience.', retention: 'Users are likely to churn.', confidence: 0.9, evidence: ['not present in this record'] },
        recommendations: [{ action: 'monitor', title: 'Review feedback ID 1040', rationale: 'The workspace history shows recurrence.', evidence: ['feedback ID 1040'] }],
        relatedPatterns: { matchCount: 12, summary: 'Repeated issue', feedbackIds: ['1040'] },
      },
      urgency: { score: 20, level: 'high', reasons: ['The last 19 feedbacks show recurrence'] },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(fabricated) }, finish_reason: 'stop' }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.doesNotMatch(result.summary, /feedback ID 8|workspace history/i);
    assert.deepEqual(result.details?.intent?.evidence, ['three-day wait']);
    assert.equal(result.details?.rootCause, undefined);
    assert.equal(result.details?.impact?.experience, undefined);
    assert.equal(result.details?.impact?.retention, undefined);
    assert.equal(result.details?.relatedPatterns, undefined);
    assert.equal(result.details?.recommendations?.length, undefined);
    assert.deepEqual(result.urgency.reasons, []);
    assert.equal(result.urgency.level, 'low');
  });

  it('requires claim-specific verbatim evidence for root cause, each impact dimension and recommendations', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const overreaching = {
      ...validAnalysis,
      details: {
        rootCause: { hypothesis: 'A database connection pool is exhausted.', contributingFactors: ['Unbounded queries'], evidence: ['three-day wait'], needsInvestigation: true },
        impact: {
          experience: 'The delay harmed the customer experience.',
          retention: 'Customers will churn.',
          reputation: 'The brand reputation is damaged.',
          operations: 'The support team workload increased.',
          confidence: 0.98,
          evidence: ['three-day wait'],
        },
        recommendations: [
          { action: 'investigate', title: 'Investigate the delay', rationale: 'The customer reports a three-day wait.', evidence: ['three-day wait'] },
          { action: 'escalate', title: 'Escalate a database outage', rationale: 'The database is unavailable.', evidence: ['database outage'] },
        ],
      },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(overreaching) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.details?.rootCause, undefined);
    assert.equal(result.details?.impact?.experience, 'The delay harmed the customer experience.');
    assert.equal(result.details?.impact?.retention, undefined);
    assert.equal(result.details?.impact?.reputation, undefined);
    assert.equal(result.details?.impact?.operations, undefined);
    assert.deepEqual(result.details?.recommendations?.map((entry) => entry.title), ['Investigate the delay']);
  });

  it('rejects a structured response truncated by the provider token limit', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch(() => new Response(JSON.stringify({
      choices: [{ message: { content: '{"sentiment":' }, finish_reason: 'length' }],
    }), { status: 200 }));
    restoreFetch = mock.restore;
    await assert.rejects(
      analyzeFeedbackWithAI(feedback, Date.now() + 7000),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AI_OUTPUT_TRUNCATED',
    );
    assert.equal(mock.calls.length, 1);
  });


  it('calibrates confidence for short comments and removes unsupported downstream impact', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const shortFeedback: NormalizedFeedback = {
      ...feedback, id: '2003', subject: undefined, rating: undefined, language: undefined,
      text: 'Hmm...',
    };
    const overconfident = {
      sentiment: { label: 'neutral', score: 0 },
      category: 'General', topics: [],
      urgency: { score: 20, level: 'low', reasons: ['No explicit urgency signal'] },
      confidence: 0.99,
      summary: 'The short message does not reveal a clear opinion.',
      details: {
        impact: {
          experience: 'This may reduce viewer enjoyment.',
          retention: 'Viewers may stop watching.',
          reputation: 'The channel reputation may be affected.',
          operations: 'The team may need to change operations.',
          confidence: 0.95,
          evidence: ['Hmm...'],
        },
      },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(overconfident) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(shortFeedback, Date.now() + 7000);
    assert.equal(result.confidence, 0.35);
    assert.equal(result.details?.impact?.experience, undefined);
    assert.equal(result.details?.impact?.retention, undefined);
    assert.equal(result.details?.impact?.reputation, undefined);
    assert.equal(result.details?.impact?.operations, undefined);
    assert.ok(result.details?.confidenceNotes?.some((note) => /limited context/i.test(note)));
  });

  it('uses authoritative workspace scope metadata and preserves supplied evidence when blocking cross-record claims', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /"scope":"single_verified_record"/);
      assert.match(prompt, /exactly one record was retrieved/i);
      assert.match(prompt, /recordVerified/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'O feedback ID 2001 é positivo. Outros feedbacks do workspace mostram a mesma tendência.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise o feedback ID 2001', {
      scope: 'single_verified_record',
      feedbackCountInContext: 1,
      note: 'Exactly one record was retrieved from this organization by ID and is verified.',
      feedbacks: [{ id: 2001, text: 'Corrida incrível!', recordVerified: true }],
    }, Date.now() + 7000);
    assert.match(result.answer, /não disponível nos campos persistidos/i);
    assert.match(result.answer, /Corrida incrível!/i);
    assert.match(result.answer, /registro recuperado no workspace/i);
    assert.doesNotMatch(result.answer, /outros feedbacks do workspace mostram/i);
    assert.equal(mock.calls.length, 1);
  });

  it('answers a verified single-record question from persisted sentiment and exact source evidence', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /"sentiment":"negative"/);
      assert.match(prompt, /"text":"O aplicativo trava sempre que tento salvar"/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'O sentimento registrado pelo Motor IA é Negativo. A evidência textual é: “O aplicativo trava sempre que tento salvar”.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Qual sentimento foi registrado no feedback ID 2002? Cite a evidência.', {
      scope: 'single_verified_record',
      feedbackCountInContext: 1,
      note: 'Exactly one record was retrieved from this organization by ID and is verified.',
      feedbacks: [{
        id: 2002,
        text: 'O aplicativo trava sempre que tento salvar',
        sentiment: 'negative',
        recordVerified: true,
      }],
    }, Date.now() + 7000);
    assert.match(result.answer, /sentimento registrado.*Negativo/i);
    assert.match(result.answer, /O aplicativo trava sempre que tento salvar/);
    assert.doesNotMatch(result.answer, /não vou apresentar afirmações sobre outros registros/i);
    assert.equal(mock.calls.length, 1);
  });

  it('does not describe a recent sample as the full workspace history', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /"scope":"recent_sample"/);
      assert.match(prompt, /totalFeedbackCount/);
      assert.match(prompt, /up to 250 newest records were retrieved/i);
      assert.match(prompt, /"feedbackCountInPrompt":250/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Analisei os 250 feedbacks mais recentes. O workspace possui 400 registros no total, portanto esta leitura não representa todo o histórico.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise os feedbacks do workspace', {
      scope: 'recent_sample',
      feedbackCountInContext: 250,
      totalFeedbackCount: 400,
      sampleIsComplete: false,
      sampleLimit: 250,
      note: 'The supplied records are up to 250 most recent feedbacks.',
      feedbacks: Array.from({ length: 250 }, (_, index) => ({ id: index + 1, text: 'Feedback ' + index })), 
    }, Date.now() + 7000);
    assert.match(result.answer, /250 feedbacks mais recentes/i);
    assert.equal(mock.calls.length, 1);
  });

  it('keeps workspace evidence valid JSON and reports prompt-budget omissions explicitly', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      const marker = 'Relevant workspace evidence (complete JSON; may be empty when the question is general): ';
      const start = prompt.indexOf(marker);
      assert.ok(start >= 0);
      const evidence = JSON.parse(prompt.slice(start + marker.length)) as {
        feedbacks: Array<{ id: number }>;
        feedbackCountInPrompt: number;
        feedbacksOmittedFromPrompt: number;
        sampleIsComplete: boolean;
        note: string;
      };
      assert.ok(evidence.feedbackCountInPrompt > 0);
      assert.ok(evidence.feedbackCountInPrompt < 250);
      assert.equal(evidence.feedbacks.length, evidence.feedbackCountInPrompt);
      assert.equal(evidence.feedbacksOmittedFromPrompt, 250 - evidence.feedbackCountInPrompt);
      assert.equal(evidence.sampleIsComplete, false);
      assert.match(evidence.note, /omitted/i);
      assert.equal(evidence.feedbacks[0]?.id, 1);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'A amostra incluída no raciocínio foi limitada pelo orçamento de contexto; os registros omitidos não foram analisados.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Analise os feedbacks do workspace', {
      scope: 'recent_sample',
      feedbackCountInContext: 250,
      totalFeedbackCount: 500,
      sampleLimit: 250,
      sampleIsComplete: false,
      note: 'The supplied records are up to 250 most recent feedbacks.',
      feedbacks: Array.from({ length: 250 }, (_, index) => ({
        id: index + 1,
        text: ('Long feedback record ' + index + ' ').repeat(18),
      })),
    }, Date.now() + 7000);
    assert.match(result.answer, /registros omitidos não foram analisados/i);
    assert.equal(mock.calls.length, 1);
  });

  it('exports intent and topic dimensions and enforces unconfirmed sample scope', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /explicitRetentionSignals/);
      assert.match(prompt, /recordIntegrity/);
      assert.match(prompt, /intent/);
      assert.match(prompt, /themes/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'A amostra completa contém todos os registros do workspace. O tema de atraso aparece nos dados.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestionWithArtifact('Gere um relatório', {
      scope: 'recent_sample',
      totalFeedbackCount: 120,
      sampleLimit: 250,
      sampleIsComplete: false,
      feedbacks: [
        { id: 'source:1', text: 'I three-day wait for support.', sentiment: 'negative', category: 'Support delay', urgency: 'medium', intent: { label: 'complaint' }, topics: ['response time'], source: 'support', createdAt: '2026-11-25T10:00:00.000Z' },
        { id: 'source:2', text: 'How do I join?', sentiment: 'neutral', category: 'Participation', urgency: 'low', intent: { label: 'question' }, topics: ['participation'], source: 'community', createdAt: '2026-11-26T10:00:00.000Z' },
      ],
    }, Date.now() + 7000, 'xlsx');
    assert.match(result.summary, /Amostra dos 2 feedbacks mais recentes/);
    assert.match(result.answer, /Amostra dos 2 registros mais recentes carregados/);
    assert.doesNotMatch(result.answer, /amostra completa contém todos os registros/i);
    assert.ok(result.document.columns.some((column) => column.key === 'intent'));
    assert.ok(result.document.columns.some((column) => column.key === 'topics'));
    assert.equal(result.document.rows[0]?.recordId, 'source:1');
    assert.equal(result.document.rows[0]?.intent, 'Reclamação');
    assert.equal(result.document.rows[1]?.intent, 'Pergunta');
    assert.equal(mock.calls.length, 1);
  });

  it('falls back to intent and topics nested in the analysis payload', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((message) => message.role === 'user')?.content ?? '';
      assert.match(prompt, /themes/);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Resumo baseado nos registros fornecidos.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestionWithArtifact('Gere um relatório', {
      scope: 'recent_sample',
      feedbacks: [{
        id: 'nested:1',
        text: 'Como faço para participar?',
        topics: [],
        analysis: {
          sentiment: { label: 'neutral' },
          urgency: { level: 'low' },
          intent: { label: 'question' },
          topics: ['participação', 'acesso'],
        },
      }],
    }, Date.now() + 7000, 'csv');
    assert.equal(result.document.rows[0]?.intent, 'Pergunta');
    assert.equal(result.document.rows[0]?.topics, 'participação; acesso');
    assert.equal(mock.calls.length, 1);
  });

  it('reports provider configuration without exposing API keys', () => {
    restoreEnv = setEnv({ GROQ_API_KEY: 'secret-groq-key', GEMINI_API_KEY: 'secret-gemini-key' });
    const status = getAIProviderStatus();
    assert.equal(status.groq.configured, true);
    assert.equal(status.gemini.configured, true);
    assert.equal(JSON.stringify(status).includes('secret-'), false);
  });

  it('keeps factual incident reports neutral while preserving critical urgency', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const factual = {
      ...validAnalysis,
      sentiment: { label: 'neutral', score: -0.12 },
      urgency: { score: 92, level: 'critical', evidence: ['The production service is offline for all users'], reasons: ['The production service is unavailable for all users'] },
      summary: 'The author reports a production outage without expressing a personal evaluation.',
    };
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
      assert.match(JSON.stringify(request.messages), /Sentiment calibration/);
      assert.match(JSON.stringify(request.messages), /Urgency is a separate operational dimension/);
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(factual) } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'The production service is offline for all users.' }, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'neutral');
    assert.equal(result.urgency.level, 'critical');
    assert.equal(result.urgency.score, 92);
  });

  it('preserves mixed sentiment as a separate class with evidence validated against the source', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const mixed = {
      ...validAnalysis,
      sentiment: { label: 'negative', score: -0.3 },
      sentimentEvidence: ['The support was kind', 'I was dissatisfied with the three-day wait'],
      sentimentAspects: [
        { aspect: 'Support quality', sentiment: 'positive', evidence: ['The support was kind'] },
        { aspect: 'Response time', sentiment: 'negative', evidence: ['I was dissatisfied with the three-day wait'] },
        { aspect: 'Unsupported aspect', sentiment: 'negative', evidence: ['not in the feedback'] },
      ],
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(mixed) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'mixed');
    assert.deepEqual(result.details?.sentimentEvidence, ['The support was kind', 'I was dissatisfied with the three-day wait']);
    assert.equal(result.details?.sentimentAspects?.length, 2);
    assert.deepEqual(result.details?.sentimentAspects?.[0]?.evidence, ['The support was kind']);
  });

  it('rejects mixed sentiment when both polarities do not have validated source evidence', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const unsupportedMixed = {
      ...validAnalysis,
      sentiment: { label: 'mixed', score: -0.3 },
      sentimentAspects: [
        { aspect: 'Support quality', sentiment: 'positive', evidence: ['The support was kind'] },
        { aspect: 'Response time', sentiment: 'negative', evidence: ['this phrase is not in the feedback'] },
      ],
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(unsupportedMixed) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'positive');
    assert.equal(result.details?.sentimentAspects?.length, 1);
  });

  it('keeps weak negative sentiment scores inside the neutral band', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const weakSignal = { ...validAnalysis, sentiment: { label: 'negative', score: -0.18 }, sentimentAspects: [] };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(weakSignal) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'neutral');
    assert.equal(result.sentiment.score, -0.18);
  });

  it('does not treat a factual delay as negative without explicit dissatisfaction', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const factualDelay = {
      ...validAnalysis,
      sentiment: { label: 'negative', score: -0.8 },
      sentimentAspects: [{ aspect: 'Response time', sentiment: 'negative', evidence: ['I three-day wait'] }],
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(factualDelay) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'I three-day wait.' }, Date.now() + 7000);
    assert.equal(result.sentiment.label, 'neutral');
    assert.equal(result.details?.sentimentAspects?.length ?? 0, 0);
  });


  it('keeps numbered output-schema instructions out of direct feedback batches', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const message = [
      'Analise estas mensagens:',
      '1. Como faço para alterar minha foto de perfil?',
      '2. O servidor está offline desde as 10h.',
      '3. Não gostei da nova atualização.',
      '4. Gostei do atendimento, mas esperei três dias.',
      '5. Excelente trabalho!',
      '6. Por que vocês ainda não corrigiram esse problema?',
      '7. O sistema perdeu os dados.',
      '',
      'Formato de resposta:',
      '1. Sentimento: Positivo, Neutro, Negativo ou Misto.',
      '2. Evidência textual que justifica o sentimento.',
      '3. Intenção: Pergunta, Relato, Reclamação, Elogio ou Sugestão.',
      '4. Urgência: Baixa, Média, Alta ou Crítica.',
      '5. Justificativa curta.',
    ].join('\n');
    const completeTable = [
      '| Nº | Texto original completo | Análise semântica concisa |',
      '| 1 | Como faço para alterar minha foto de perfil? | Neutro |',
      '| 2 | O servidor está offline desde as 10h. | Neutro |',
      '| 3 | Não gostei da nova atualização. | Negativo |',
      '| 4 | Gostei do atendimento, mas esperei três dias. | Misto |',
      '| 5 | Excelente trabalho! | Positivo |',
      '| 6 | Por que vocês ainda não corrigiram esse problema? | Negativo |',
      '| 7 | O sistema perdeu os dados. | Neutro |',
    ].join('\n');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /labels\/instructions.*must never become feedback records/i);
      return new Response(JSON.stringify({ choices: [{ message: { content: completeTable }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(message, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.match(result.answer, /todos os 7 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /Não foi possível validar a reprodução integral/i);
    assert.equal(mock.calls.length, 1);
  });

  it('extracts only the source-message section when prompt instructions reuse the same numbering', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const rules = Array.from({ length: 9 }, (_, index) => (index + 1) + '. Regra de análise ' + (index + 1) + '.').join('\n');
    const messages = Array.from({ length: 12 }, (_, index) => (index + 1) + '. "Mensagem original integral ' + (index + 1) + '."').join('\n');
    const message = 'Regras de análise:\n' + rules + '\n\nMensagens:\n' + messages;
    const rows = Array.from({ length: 12 }, (_, index) => '| ' + (index + 1) + ' | "Mensagem original integral ' + (index + 1) + '." | Análise individual |');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /"scope":"none"/);
      assert.match(prompt, /Mensagem original integral 12/);
      return new Response(JSON.stringify({ choices: [{ message: { content: '| Nº | Texto original completo | Análise |\n|---|---|---|\n' + rows.join('\n') }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(message, { scope: 'recent_sample', feedbacks: [{ id: 999, text: 'must not be used' }] }, Date.now() + 7000);
    for (let index = 1; index <= 12; index++) {
      assert.match(result.answer, new RegExp('Mensagem original integral ' + index));
    }
    assert.match(result.answer, /todos os 12 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /Regra de análise/);
    assert.equal(mock.calls.length, 1);
  });


  it('preserves every line and paragraph in numbered direct-feedback batches', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const message = 'Analise as mensagens abaixo:\n\nBEGIN_FEEDBACKS\n\n1. Gostei do atendimento inicial.\nA equipe respondeu rapidamente.\n\nEntretanto, meu problema não foi resolvido.\n\n2. O aplicativo fecha ao abrir relatórios.\nA falha acontece desde ontem.\n\nEND_FEEDBACKS\n\nFormato de resposta: tabela individual.';
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /Gostei do atendimento inicial\.\nA equipe respondeu rapidamente\.\n\nEntretanto, meu problema não foi resolvido\./);
      assert.match(prompt, /O aplicativo fecha ao abrir relatórios\.\nA falha acontece desde ontem\./);
      const answer = [
        '| Nº | Texto original completo | Análise semântica concisa |',
        '|---|---|---|',
        '| 1 | Gostei do atendimento inicial. A equipe respondeu rapidamente. Entretanto, meu problema não foi resolvido. | Sentimento misto, com elogio ao atendimento e problema não resolvido. |',
        '| 2 | O aplicativo fecha ao abrir relatórios. A falha acontece desde ontem. | Relato factual de falha; urgência depende do impacto confirmado. |',
      ].join('\n');
      return new Response(JSON.stringify({ choices: [{ message: { content: answer }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    await answerWorkspaceQuestion(message, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.equal(mock.calls.length, 1);
  });

  it('marks single-feedback analysis as partial when source text exceeds 4,000 characters', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const longText = 'A'.repeat(4100) + ' FINAL_SENTENCE_AFTER_LIMIT';
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ content: string }> };
      assert.ok(!JSON.stringify(request.messages).includes('FINAL_SENTENCE_AFTER_LIMIT'));
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validAnalysis) } }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: longText }, Date.now() + 7000);
    assert.match(result.summary, /Partial analysis/);
    assert.ok(result.confidence <= 0.55);
    assert.ok(result.details?.confidenceNotes?.some((note) => /4,000-character analysis limit/.test(note)));
  });

  it('downgrades elevated urgency when the provider supplies no verbatim urgency evidence', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const unsupported = { ...validAnalysis, urgency: { score: 95, level: 'critical', reasons: ['Severe service outage'] } };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(unsupported) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.equal(result.urgency.score, 25);
    assert.equal(result.urgency.level, 'low');
    assert.match(result.urgency.reasons[0] ?? '', /indeterminate/i);
  });

  it('does not accept the same quote as positive and negative evidence for mixed sentiment', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const contradictory = {
      ...validAnalysis,
      sentiment: { label: 'mixed', score: -0.1 },
      sentimentAspects: [
        { aspect: 'Support', sentiment: 'positive', evidence: ['The support was kind'] },
        { aspect: 'Support', sentiment: 'negative', evidence: ['The support was kind'] },
      ],
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(contradictory) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI(feedback, Date.now() + 7000);
    assert.notEqual(result.sentiment.label, 'mixed');
  });

  it('rejects evidence fragments that occur only inside a different source word', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const fragmentOnly = {
      ...validAnalysis,
      details: { intent: { label: 'complaint', confidence: 0.9, evidence: ['wait'] } },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(fragmentOnly) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'I waited three days.' }, Date.now() + 7000);
    assert.deepEqual(result.details?.intent?.evidence, []);
  });

  it('rejects mixed sentiment when opposite evidence spans overlap in the original text', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const overlapping = {
      ...validAnalysis,
      sentiment: { label: 'mixed', score: -0.1 },
      sentimentAspects: [
        { aspect: 'Support quality', sentiment: 'positive', evidence: ['The support was kind but the delay was terrible'] },
        { aspect: 'Response speed', sentiment: 'negative', evidence: ['the delay was terrible'] },
      ],
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(overlapping) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'The support was kind but the delay was terrible.' }, Date.now() + 7000);
    assert.notEqual(result.sentiment.label, 'mixed');
    assert.equal(result.details?.sentimentAspects?.length ?? 0, 0);
  });

  it('caps overall confidence when semantic context remains ambiguous', async () => {
    restoreEnv = setEnv({ AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key', AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true' });
    const ambiguous = {
      ...validAnalysis,
      confidence: 0.98,
      semanticContext: {
        domain: 'Unknown',
        interpretation: 'The term bot is ambiguous in the available sentence.',
        ambiguousTerms: ['bot'],
        confidence: 0.4,
      },
    };
    const mock = mockFetch(() => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(ambiguous) } }] }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await analyzeFeedbackWithAI({ ...feedback, text: 'The bot is not responding.' }, Date.now() + 7000);
    assert.ok(result.confidence <= 0.4);
    assert.ok(result.details?.confidenceNotes?.some((note) => /ambiguous term/i.test(note)));
  });


  it('deduplicates direct-batch tables and requires one urgency label per row', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const source = [
      'Analise estas mensagens:',
      '1. Desde ontem, toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h.',
      '2. O aplicativo fecha ao abrir relatórios. A falha acontece desde ontem.',
    ].join('\n');
    const firstTable = [
      '| Nº | Texto original completo | Análise semântica concisa |',
      '|---|---|---|',
      '| 1 | Desde ontem, toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h. | Neutro; urgência Alta/Crítica. |',
      '| 2 | O aplicativo fecha ao abrir relatórios. A falha acontece desde ontem. | Neutro; urgência Média-Alta. |',
    ].join('\n');
    const duplicate = [
      '| Nº | Texto original completo | Análise semântica concisa |',
      '|---|---|---|',
      '| 1 | Desde ontem, toda a equipe está impedida de enviar propostas. O prazo contratual termina hoje às 17h. | Neutro; urgência Crítica. |',
    ].join('\n');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /choose exactly one label/i);
      assert.match(prompt, /same-day contractual deadline is Crítica/i);
      assert.match(prompt, /complete\/system-wide outage explicitly affecting all users.*is Crítica/i);
      assert.match(prompt, /working workaround that restores the user’s core task.*is Baixa—not Média/i);
      assert.match(prompt, /factual acknowledgment.*must not be described as praise or as the positive side of mixed sentiment/i);
      assert.match(prompt, /“consigo encontrar tudo o que preciso” describes retained functionality\/usability as a fact/i);
      assert.match(prompt, /classify sentiment as Negativo/i);
      assert.doesNotMatch(prompt, /'\\s*\\+\\s*STRICT_URGENCY_CALIBRATION_RULE/);
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'Olá! Nenhum registro do workspace foi carregado.\n\n' + firstTable + '\n\n' + duplicate }, finish_reason: 'stop' }],
      }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(source, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.equal((result.answer.match(/^\s*\|\s*1\s*\|/gm) ?? []).length, 1);
    assert.equal((result.answer.match(/^\s*\|\s*2\s*\|/gm) ?? []).length, 1);
    assert.match(result.answer, /urgência Crítica/i);
    assert.doesNotMatch(result.answer, /Nenhum registro do workspace foi carregado|Olá!/i);
    assert.match(result.answer, /todos os 2 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /análise incompleta/i);
    assert.equal(mock.calls.length, 1);
  });

  it('validates complete direct-batch source cells when Markdown rows omit outer pipes', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const source = [
      'Analise estes feedbacks:',
      '1. Gostei muito da nova interface. Ficou mais organizada e fácil de utilizar.',
      '2. Não gostei da atualização. Antes eu encontrava as ferramentas rapidamente, agora está tudo confuso.',
      '3. O atendimento foi excelente, mas meu problema continua sem solução. Já expliquei a situação duas vezes.',
      '4. A equipe resolveu meu problema rapidamente. Fiquei muito satisfeito com o suporte recebido.',
    ].join('\n');
    const response = [
      '**Nº | Texto original completo | Sentimento | Evidências positivas | Evidências negativas | Justificativa**',
      '---|---|---|---|---|---|',
      '1 | Gostei muito da nova interface. Ficou mais organizada e fácil de utilizar. | Positivo | elogio explícito | Nenhuma | Satisfação explícita.',
      '2 | Não gostei da atualização. Antes eu encontrava as ferramentas rapidamente, agora está tudo confuso. | Negativo | Nenhuma | “Não gostei da atualização.” | Insatisfação explícita.',
      '3 | O atendimento foi excelente, mas meu problema continua sem solução. Já expliquei a situação duas vezes. | Misto | “O atendimento foi excelente.” | “Meu problema continua sem solução.” | Avaliações opostas explícitas.',
      '4 | A equipe resolveu meu problema rapidamente. Fiquei muito satisfeito com o suporte recebido. | Positivo | “Fiquei muito satisfeito com o suporte recebido.” | Nenhuma | Satisfação explícita.',
    ].join('\n');
    const mock = mockFetch(() => new Response(JSON.stringify({
      choices: [{ message: { content: response }, finish_reason: 'stop' }],
    }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(source, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.match(result.answer, /todos os 4 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /análise incompleta|não foi possível validar/i);
    assert.equal(result.answer.split(/\r?\n/).filter((line) => /^\|\s*[1-4]\s*\|/.test(line)).length, 4);
    assert.equal(mock.calls.length, 1);
  });

  it('extracts Feedback N / Texto original completo blocks and normalizes operational facts to neutral sentiment', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const message = [
      '**Feedback 1**',
      '- **Texto original completo:** Como faço para alterar minha foto de perfil?',
      '- **Sentimento:** Neutro',
      '- **Justificativa:** Pergunta direta.',
      '',
      '**Feedback 6**',
      '- **Texto original completo:** Nossa equipe está impedida de enviar propostas. Temos um prazo contratual hoje às 17h e não conseguimos trabalhar.',
      '- **Sentimento:** Negativo',
      '- **Urgência:** Crítica',
      '- **Justificativa:** Bloqueio operacional.',
      '',
      '**Feedback 8**',
      '- **Texto original completo:** O sistema está indisponível para todos os usuários. O atendimento está parado e a fila de solicitações continua crescendo.',
      '- **Sentimento:** Negativo',
      '- **Urgência:** Crítica',
      '- **Justificativa:** Indisponibilidade geral.',
    ].join('\n');
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /Nossa equipe está impedida de enviar propostas/);
      assert.match(prompt, /O sistema está indisponível para todos os usuários/);
      assert.match(prompt, /one result for every source message/i);
      const rows = [
        '| 1 | Como faço para alterar minha foto de perfil? | Sentimento: Neutro; urgência Baixa. |',
        '| 6 | Nossa equipe está impedida de enviar propostas. Temos um prazo contratual hoje às 17h e não conseguimos trabalhar. | Sentimento: Negativo; urgência Crítica. |',
        '| 8 | O sistema está indisponível para todos os usuários. O atendimento está parado e a fila de solicitações continua crescendo. | Sentimento: Negativo; urgência Crítica. |',
      ];
      return new Response(JSON.stringify({
        choices: [{ message: { content: ['| Nº | Texto original completo | Análise semântica concisa |', '|---|---|---|', ...rows].join('\n'), finish_reason: 'stop' } }],
      }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(message, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.match(result.answer, /1 \| Como faço para alterar minha foto de perfil/);
    assert.match(result.answer, /6 \| Nossa equipe[\s\S]*?Sentimento: Neutro; urgência Crítica/i);
    assert.match(result.answer, /8 \| O sistema[\s\S]*?Sentimento: Neutro; urgência Crítica/i);
    assert.match(result.answer, /todos os 3 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /análise incompleta/i);
    assert.equal(mock.calls.length, 1);
  });


  it('reconstructs original feedback text when the provider leaves literal pipes unescaped', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const source = [
      'Analise estes feedbacks:',
      '1. O sistema mostra "erro A | erro B" ao exportar o relatório.',
      '2. O relatório abre normalmente depois da atualização.',
    ].join('\n');
    const response = [
      '| Nº | Texto original completo | Análise semântica concisa |',
      '|---|---|---|',
      '| 1 | O sistema mostra "erro A | erro B" ao exportar o relatório. | Neutro; relato factual. |',
      '| 2 | O relatório abre normalmente depois da atualização. | Neutro; sem avaliação explícita. |',
    ].join('\n');
    const mock = mockFetch(() => new Response(JSON.stringify({
      choices: [{ message: { content: response }, finish_reason: 'stop' }],
    }), { status: 200 }));
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(source, { scope: 'none', feedbacks: [] }, Date.now() + 7000);
    assert.ok(result.answer.includes('O sistema mostra "erro A'));
    assert.ok(result.answer.includes('erro B" ao exportar o relatório.'));
    assert.match(result.answer, /todos os 2 itens recebidos foram encontrados/i);
    assert.doesNotMatch(result.answer, /análise incompleta|não foi possível validar/i);
    assert.equal(mock.calls.length, 1);
  });


  it('uses a compact prompt for verified single-record chat without batch/report rules', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    const feedback = {
      id: 2003,
      text: 'O checkout demora para carregar.',
      sentiment: 'negative',
      recordVerified: true,
    };
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      const prompt = request.messages.find((entry) => entry.role === 'user')?.content ?? '';
      assert.match(prompt, /"scope":"single_verified_record"/);
      assert.match(prompt, /"sentiment":"negative"/);
      assert.match(prompt, /O checkout demora para carregar/);
      assert.match(prompt, /persisted sentiment field/i);
      assert.doesNotMatch(prompt, /Direct-text and batch-analysis rules/);
      assert.doesNotMatch(prompt, /Report integrity rules/);
      assert.ok(prompt.length < 5000, 'single-record prompt should stay compact');
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'O sentimento persistido é negative. Não comparei com outros feedbacks, conforme solicitado. Evidência: “O checkout demora para carregar.”' }, finish_reason: 'stop' }],
      }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion('Qual o sentimento do feedback 2003?', {
      scope: 'single_verified_record',
      feedbackCountInContext: 1,
      note: 'Exactly one record was retrieved from this organization by ID and is verified.',
      feedbacks: [feedback],
    }, Date.now() + 7000);
    assert.match(result.answer, /sentimento persistido é negative/i);
    assert.match(result.answer, /O checkout demora para carregar/);
    assert.equal(mock.calls.length, 1);
  });

});

describe('Chat IA artifact knowledge context', () => {
  it('passes licensed excerpts and metadata-only references to report generation with evidence separation rules', async () => {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'groq-test-key',
      AI_GROQ_REAL_DATA_ENABLED: 'true', AI_GROQ_ZDR_CONFIRMED: 'true',
    });
    let captured = '';
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      captured = request.messages.find((message) => message.role === 'user')?.content ?? '';
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Relatório sintético baseado nas evidências.' }, finish_reason: 'stop' }] }), { status: 200 });
    });
    restoreFetch = mock.restore;
    await answerWorkspaceQuestionWithArtifact('Prepare um relatório', {
      scope: 'recent_sample', feedbacks: [], totalFeedbackCount: 0, sampleLimit: 250, sampleIsComplete: true,
      knowledgeEvidence: [
        { title: 'Licensed research', url: 'https://example.org/licensed', doi: '10.1000/example', publishedAt: '2025-01-01', authors: ['Author A'], sourceName: 'Open source', reusePolicy: 'abstract_allowed', excerpts: [{ contentType: 'licensed_abstract_excerpt', reusePolicy: 'abstract_allowed', licenseName: 'CC BY 4.0', content: 'Licensed abstract excerpt about service quality.' }] },
        { title: 'Metadata only', url: 'https://example.org/metadata', doi: null, publishedAt: null, authors: [], sourceName: 'Index', reusePolicy: 'metadata_only', excerpts: [] },
      ],
    }, Date.now() + 7000, 'pdf');
    assert.match(captured, /Licensed research/);
    assert.match(captured, /Licensed abstract excerpt about service quality/);
    assert.match(captured, /Metadata only/);
    assert.match(captured, /metadata_only/);
    assert.match(captured, /Nunca apresente literatura externa como se fosse opinião dos usuários do workspace/i);
    assert.equal(mock.calls.length, 1);
  });
});

describe('workspace chat judgment prompt contract (deterministic provider)', () => {
  async function runPrompt(message: string, context: Record<string, unknown>) {
    restoreEnv = setEnv({
      AI_PROVIDER_ORDER: 'groq',
      GROQ_API_KEY: 'synthetic-groq-key',
      GROQ_MODEL: 'synthetic-chat-model',
      AI_GROQ_REAL_DATA_ENABLED: 'true',
      AI_GROQ_ZDR_CONFIRMED: 'true',
      AI_GROQ_SHARED_LIMITER_ENABLED: 'false',
    });
    let userPrompt = '';
    const mock = mockFetch((_url, init) => {
      const request = JSON.parse(String(init.body)) as { messages: Array<{ role: string; content: string }> };
      userPrompt = request.messages.find((item) => item.role === 'user')?.content ?? '';
      return new Response(JSON.stringify({
        choices: [{ finish_reason: 'stop', message: { content: 'Resposta sintética: análise limitada às evidências fornecidas.' } }],
      }), { status: 200 });
    });
    restoreFetch = mock.restore;
    const result = await answerWorkspaceQuestion(message, context, Date.now() + 7000);
    assert.match(result.answer, /Resposta sintética/);
    assert.equal(mock.calls.length, 1);
    return userPrompt;
  }

  it('preserves contradictory signals inside the same feedback and instructs the model not to force one-sided conclusions', async () => {
    const prompt = await runPrompt('Como devemos interpretar este comentário?', {
      scope: 'recent_sample',
      feedbacks: [{
        id: 'synthetic-ambiguous-1',
        subject: 'Experiência com o produto',
        text: 'Gostei da facilidade para começar, mas ainda não entendi como concluir a configuração.',
        summary: 'Elogio à entrada e dificuldade na configuração.',
      }],
      totalFeedbackCount: 1,
      sampleLimit: 250,
      sampleIsComplete: true,
    });
    assert.match(prompt, /Gostei da facilidade para começar/);
    assert.match(prompt, /não entendi como concluir a configuração/);
    assert.match(prompt, /ambiguous|ambiguity|mixed|misturad/i);
    assert.match(prompt, /distinguish facts from hypotheses|uncertainty|evidence/i);
  });

  it('provides divergent feedback records together and preserves the small-sample limitation', async () => {
    const prompt = await runPrompt('Quais opiniões aparecem sobre o novo formato?', {
      scope: 'recent_sample',
      feedbacks: [
        { id: 'synthetic-opinion-1', text: 'O novo formato ficou mais claro e objetivo.', summary: 'Aprovação do formato.' },
        { id: 'synthetic-opinion-2', text: 'Prefiro o formato antigo; este ficou confuso.', summary: 'Rejeição do formato.' },
        { id: 'synthetic-opinion-3', text: 'Gostei da duração, mas a navegação ficou difícil.', summary: 'Avaliação mista.' },
      ],
      totalFeedbackCount: 83,
      sampleLimit: 250,
      sampleIsComplete: false,
      sampleDateRange: { oldest: '2026-12-01T00:00:00.000Z', newest: '2026-12-07T00:00:00.000Z' },
    });
    assert.match(prompt, /O novo formato ficou mais claro e objetivo/);
    assert.match(prompt, /Prefiro o formato antigo/);
    assert.match(prompt, /a navegação ficou difícil/);
    assert.match(prompt, /do not call a recent sample representative|sample.*representative|amostra.*representativa/i);
    assert.match(prompt, /sampleIsComplete.*false|sampleIsComplete/i);
    assert.match(prompt, /totalFeedbackCount.*83/);
  });

  it('includes cross-record evidence while prohibiting unsupported causal claims and workspace-wide generalization', async () => {
    const prompt = await runPrompt('O que os registros sugerem sobre desempenho e atendimento?', {
      scope: 'recent_sample',
      feedbacks: [
        { id: 'synthetic-cross-1', text: 'A tela inicial demora para abrir.', summary: 'Lentidão na tela inicial.' },
        { id: 'synthetic-cross-2', text: 'O suporte respondeu no mesmo dia e resolveu minha dúvida.', summary: 'Atendimento resolutivo.' },
        { id: 'synthetic-cross-3', text: 'Depois da atualização, encontrei o menu com mais facilidade.', summary: 'Melhora de navegação após atualização.' },
      ],
      totalFeedbackCount: 420,
      sampleLimit: 250,
      sampleIsComplete: false,
    });
    assert.match(prompt, /A tela inicial demora para abrir/);
    assert.match(prompt, /O suporte respondeu no mesmo dia/);
    assert.match(prompt, /encontrei o menu com mais facilidade/);
    assert.match(prompt, /never invent counts, dates, causes or trends/i);
    assert.match(prompt, /Do not call a recent sample representative of all time/i);
    assert.match(prompt, /feedbacksOmittedFromPrompt must never be described as analyzed/i);
  });

  it('sets proportionality rules for recommendations and distinguishes urgency from sentiment', async () => {
    const prompt = await runPrompt('O que devemos priorizar com base nestes relatos?', {
      scope: 'recent_sample',
      feedbacks: [
        { id: 'synthetic-priority-1', text: 'O sistema ficou indisponível para toda a equipe durante a entrega de hoje.', summary: 'Indisponibilidade ampla em prazo crítico.' },
        { id: 'synthetic-priority-2', text: 'Seria útil poder alterar a cor do painel.', summary: 'Sugestão estética.' },
      ],
      totalFeedbackCount: 2,
      sampleLimit: 250,
      sampleIsComplete: true,
    });
    assert.match(prompt, /O sistema ficou indisponível para toda a equipe/);
    assert.match(prompt, /alterar a cor do painel/);
    assert.match(prompt, /Recommendation proportionality: prioritize actions according to the evidence-supported severity, breadth, recurrence and unresolved operational impact/i);
    assert.match(prompt, /Assess urgency independently from sentiment/i);
    assert.match(prompt, /same-day contractual deadline|team-wide blockage/i);
  });

  it('asks for an explicit insufficient-evidence answer when no workspace records were loaded', async () => {
    const prompt = await runPrompt('Quais são as causas dos problemas dos usuários?', {
      scope: 'none',
      feedbacks: [],
      totalFeedbackCount: null,
      sampleLimit: 250,
      sampleIsComplete: false,
    });
    assert.match(prompt, /scope=none means no workspace data was loaded/i);
    assert.match(prompt, /If no records were supplied, say plainly that no workspace records were available/i);
    assert.match(prompt, /do not fabricate findings/i);
    assert.match(prompt, /"feedbacks":\[\]/);
  });
});
