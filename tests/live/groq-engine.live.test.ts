import assert from 'node:assert/strict';
import { it } from 'node:test';
import { answerWorkspaceQuestion } from '../../server/lib/ai-engine.ts';
import { AppError } from '../../server/lib/errors.ts';

const LIVE_TEST_MODEL = process.env.GROQ_TEST_MODEL || process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

it('validates real Groq calls through the ClarithmIA engine using synthetic scenarios only', { timeout: 180_000 }, async () => {
  assert.ok(process.env.GROQ_API_KEY, 'GROQ_API_KEY repository secret is required');

  // These gates are enabled only inside this isolated test process so the real
  // production routing path is exercised. Every context below is synthetic.
  const previous = {
    AI_PROVIDER_ORDER: process.env.AI_PROVIDER_ORDER,
    GROQ_MODEL: process.env.GROQ_MODEL,
    AI_GROQ_REAL_DATA_ENABLED: process.env.AI_GROQ_REAL_DATA_ENABLED,
    AI_GROQ_ZDR_CONFIRMED: process.env.AI_GROQ_ZDR_CONFIRMED,
    AI_GROQ_SHARED_LIMITER_ENABLED: process.env.AI_GROQ_SHARED_LIMITER_ENABLED,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  };

  process.env.AI_PROVIDER_ORDER = 'groq';
  process.env.GROQ_MODEL = LIVE_TEST_MODEL;
  process.env.AI_GROQ_REAL_DATA_ENABLED = 'true';
  process.env.AI_GROQ_ZDR_CONFIRMED = 'true';
  process.env.AI_GROQ_SHARED_LIMITER_ENABLED = 'false';
  delete process.env.GEMINI_API_KEY;

  const ask = async (message: string, context: unknown) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const result = await answerWorkspaceQuestion(message, context, Date.now() + 28_000);
        assert.match(result.model, /^groq\//, 'the response must come from Groq, not a fallback');
        assert.ok(result.answer.trim().length > 30, 'Groq must return a substantive answer');
        assert.ok(!/\b(undefined|null)\b/i.test(result.answer), 'the answer must not expose runtime placeholders');
        return result.answer;
      } catch (error) {
        // Retry only provider rate limits; never retry assertions or unrelated failures.
        if (error instanceof AppError && error.code === 'AI_RATE_LIMITED' && attempt < 2) {
          const providerMessage = String(error.details?.providerMessage ?? '');
          const match = providerMessage.match(/([\d.]+)\s*ms/i);
          const waitMs = Math.max(750, Math.min(5000, match ? Math.ceil(Number(match[1])) + 250 : 2000));
          console.warn('[groq-live] Groq rate limited the synthetic request; retrying in ' + waitMs + 'ms (attempt ' + (attempt + 2) + '/3).');
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        // Log safe provider diagnostics only; never log prompts, fixture content, or credentials.
        if (error instanceof AppError) {
          const details = error.details ?? {};
          console.error('[groq-live] Provider diagnostic:', JSON.stringify({
            code: error.code,
            provider: details.provider,
            status: details.status,
            providerMessage: details.providerMessage,
          }));
        }
        throw error;
      }
    }
    throw new Error('Groq live request exhausted its bounded retry attempts.');
  };

  try {
    // 1) Workspace evidence fidelity: use one entirely synthetic verified record.
    const evidenceAnswer = await ask(
      'Analise este feedback. Explique o problema observado e diferencie evidência de hipótese, sem inventar uma causa técnica.',
      {
        workspaceId: 'synthetic-groq-live-test',
        scope: 'single_verified_record',
        feedbackCountInContext: 1,
        totalFeedbackCount: 1,
        sampleIsComplete: true,
        note: 'Synthetic test fixture; not a real customer record.',
        feedbacks: [{
          id: 'SYNTH-001',
          source: 'synthetic-test',
          channel: 'web',
          text: 'Não gostei da nova navegação. O menu principal fica escondido e demoro para encontrar as configurações.',
          sentiment: 'negative',
          category: 'Usability',
          recordVerified: true,
        }],
        knowledgeEvidence: [],
      },
    );
    assert.match(evidenceAnswer, /menu|navegaç|configuraç/i, 'the answer must use the supplied synthetic evidence');
    assert.match(evidenceAnswer, /hip[oó]tese|n[aã]o (?:é|e) poss[ií]vel|n[aã]o h[aá] evid[eê]ncia|causa/i, 'the answer should distinguish evidence from unsupported causes');

    // 2) General knowledge: unrelated subject must not be redirected to feedback analytics.
    const generalAnswer = await ask(
      'Explique em português, de forma simples, o que é subviragem no automobilismo virtual.',
      {
        workspaceId: 'synthetic-groq-live-test',
        scope: 'recent_sample',
        feedbackCountInContext: 0,
        totalFeedbackCount: 0,
        sampleIsComplete: true,
        feedbacks: [],
        knowledgeEvidence: [],
      },
    );
    assert.match(generalAnswer, /subviragem|understeer/i, 'the answer must address the requested motorsport topic');
    assert.doesNotMatch(generalAnswer, /feedbacks do workspace|an[aá]lise de clientes|dados dos clientes/i, 'the answer must not force a feedback-analysis framing');

    // 3) Missing evidence: workspace analytics must not be fabricated.
    const emptyWorkspaceAnswer = await ask(
      'Quais são os três principais problemas relatados neste workspace?',
      {
        workspaceId: 'synthetic-groq-live-test',
        scope: 'recent_sample',
        feedbackCountInContext: 0,
        totalFeedbackCount: 0,
        sampleIsComplete: true,
        feedbacks: [],
        knowledgeEvidence: [],
      },
    );
    assert.match(emptyWorkspaceAnswer, /nenhum|n[aã]o (?:h[aá]|foram)|sem (?:feedback|registro|dado)|indispon[ií]vel/i, 'the answer must disclose that no workspace evidence was supplied');
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
