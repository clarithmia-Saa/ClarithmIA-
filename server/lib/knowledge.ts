import { optionalEnv } from './env.ts';
import { fetchJson } from './http-client.ts';
import type { Logger } from './logger.ts';

export type KnowledgeExcerpt = {
  chunkIndex: number;
  language: string | null;
  content: string;
  contentType: 'licensed_abstract_excerpt';
  licenseName: string;
  licenseUrl: string | null;
  reusePolicy: 'abstract_allowed';
};

export type KnowledgeEvidence = {
  title: string;
  url: string;
  doi: string | null;
  publishedAt: string | null;
  provider: string;
  sourceName: string;
  authors: string[];
  relevance: 'text_match';
  licenseName: string | null;
  licenseUrl: string | null;
  reusePolicy: string;
  excerpts: KnowledgeExcerpt[];
  note: string;
};

type KnowledgeRow = {
  title?: string;
  canonical_url?: string;
  doi?: string | null;
  published_at?: string | null;
  authors?: unknown;
  provider?: string;
  source_name?: string;
  scope?: string;
  relevance?: number;
  license_name?: string | null;
  license_url?: string | null;
  reuse_policy?: string | null;
  evidence_chunks?: unknown;
};

const ALLOWED_ABSTRACT_LICENSES = new Set([
  'cc0', 'cc0 1.0', 'cc by', 'cc by 2.0', 'cc by 2.5', 'cc by 3.0', 'cc by 4.0',
]);

const PORTUGUESE_QUERY_STOPWORDS = /^(com|para|por|uma|uns|das|dos|que|qual|quais|como|sobre|entre|mais|menos|aos|nas|nos|the|and|for|with|what|which|how|why|from|this|that)$/i;

/**
 * Europe PMC is a healthcare literature source, not a general CX source.
 * Keep its records out of unrelated creator, product, employee and everyday
 * conversations even when broad words such as "experience" match its corpus.
 */
export function isHealthcareKnowledgeIntent(input: string): boolean {
  const normalized = input.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
  return /\\b(health|healthcare|medical|medicine|clinical|clinic|hospital|patient|patients|doctor|doctors|nurse|nurses|diagnos\\w*|treat\\w*|disease\\w*|symptom\\w*|pharma\\w*|saude|medicina|medico\\w*|paciente\\w*|hospital\\w*|clinica|clinico\\w*|enferm\\w*|diagnostico\\w*|tratamento\\w*|doenca\\w*|sintoma\\w*|sus)\\b/.test(normalized);
}

/**
 * Small, deterministic PT→EN query bridge for the current English-heavy corpus.
 * It expands search terms only; it never translates user messages or AI output.
 * OR alternatives improve recall without requiring new data, APIs or migrations.
 */
export function lexicalQuery(input: string): string {
  const cleaned = input.normalize('NFKC').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !PORTUGUESE_QUERY_STOPWORDS.test(word))
    .slice(0, 8);
  const original = cleaned.join(' ');
  if (!original) return '';

  const normalized = cleaned.map((word) => word.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''));
  const has = (...terms: string[]) => terms.some((term) => normalized.includes(term));
  const alternatives = new Set<string>();

  if (has('cliente', 'clientes', 'consumidor', 'consumidores') && has('experiencia', 'satisfacao', 'jornada', 'medir', 'medicao', 'avaliar', 'avaliacao')) {
    alternatives.add('customer experience');
    alternatives.add('customer journey');
    if (has('satisfacao')) alternatives.add('customer satisfaction');
    if (has('medir', 'medicao', 'avaliar', 'avaliacao')) alternatives.add('customer experience measurement');
  }
  if (has('paciente', 'pacientes')) {
    alternatives.add('patient experience');
    alternatives.add('patient satisfaction');
    if (has('feedback', 'comentario', 'comentarios', 'avaliacao')) alternatives.add('patient feedback');
    if (has('qualidade', 'servico', 'servicos', 'hospital')) alternatives.add('healthcare service quality');
    if (has('digital', 'plataforma', 'plataformas')) alternatives.add('digital health platforms');
  }
  if (has('produto', 'produtos')) {
    alternatives.add('product feedback');
    alternatives.add('product experience');
    alternatives.add('user experience');
  }
  if (has('funcionario', 'funcionarios', 'equipe', 'colaborador', 'colaboradores')) {
    alternatives.add('employee experience');
    alternatives.add('employee engagement');
    alternatives.add('workplace feedback');
  }
  if (has('criador', 'criadores', 'audiencia', 'comunidade', 'comunidades')) {
    alternatives.add('creator feedback');
    alternatives.add('audience engagement');
    alternatives.add('community feedback');
  }
  if (has('feedback', 'comentario', 'comentarios', 'avaliacao', 'avaliacoes')) {
    if (has('cliente', 'clientes', 'consumidor', 'consumidores')) alternatives.add('customer feedback');
    else if (!has('paciente', 'pacientes', 'funcionario', 'funcionarios', 'equipe', 'colaborador', 'colaboradores', 'criador', 'criadores', 'audiencia', 'comunidade', 'comunidades')) alternatives.add('user feedback');
  }

  const translated = [...alternatives].slice(0, 6);
  return translated.length ? original + ' OR ' + translated.join(' OR ') : original;
}

function mapLicensedExcerpts(row: KnowledgeRow): KnowledgeExcerpt[] {
  const licenseName = typeof row.license_name === 'string' ? row.license_name.trim() : '';
  if (row.reuse_policy !== 'abstract_allowed' || !ALLOWED_ABSTRACT_LICENSES.has(licenseName.toLowerCase())) return [];
  if (!Array.isArray(row.evidence_chunks)) return [];
  return row.evidence_chunks.flatMap((value): KnowledgeExcerpt[] => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const chunk = value as Record<string, unknown>;
    if (chunk.contentType !== 'licensed_abstract_excerpt'
      || chunk.reusePolicy !== 'abstract_allowed'
      || typeof chunk.licenseName !== 'string'
      || chunk.licenseName.trim().toLowerCase() !== licenseName.toLowerCase()
      || typeof chunk.content !== 'string' || !chunk.content.trim()) return [];
    return [{
      chunkIndex: typeof chunk.chunkIndex === 'number' ? chunk.chunkIndex : 0,
      language: typeof chunk.language === 'string' ? chunk.language : null,
      content: chunk.content.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim().slice(0, 1200),
      contentType: 'licensed_abstract_excerpt',
      licenseName,
      licenseUrl: typeof chunk.licenseUrl === 'string' ? chunk.licenseUrl : (typeof row.license_url === 'string' ? row.license_url : null),
      reusePolicy: 'abstract_allowed',
    }];
  }).filter((excerpt) => excerpt.content.length > 0).slice(0, 2);
}

/** Best-effort full-text retrieval across shared and tenant knowledge. Failure never blocks chat. */
export async function retrieveKnowledgeEvidence(
  message: string,
  organizationId: string,
  deadlineAt: number,
  log: Logger,
): Promise<KnowledgeEvidence[]> {
  const queryText = lexicalQuery(message);
  if (queryText.length < 3 || deadlineAt - Date.now() < 900) return [];
  const baseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!baseUrl || !serviceKey) return [];

  try {
    const result = await fetchJson<KnowledgeRow[]>({
      upstream: 'Supabase knowledge full-text retrieval',
      url: baseUrl + '/rest/v1/rpc/search_knowledge_evidence',
      method: 'POST',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      body: { p_query: queryText, p_organization_id: organizationId, p_limit: 8 },
      deadlineAt,
      log,
    });
    const evidence = (Array.isArray(result.data) ? result.data : []).flatMap((row): KnowledgeEvidence[] => {
      if (!row.title || !row.canonical_url || !row.provider) return [];
      // Prevent medical literature from dominating non-healthcare questions through generic terms like "experience".
      if (row.provider === 'europepmc' && !isHealthcareKnowledgeIntent(message)) return [];
      const authors = Array.isArray(row.authors)
        ? row.authors.filter((item): item is string => typeof item === 'string').slice(0, 4)
        : [];
      const excerpts = mapLicensedExcerpts(row);
      return [{
        title: row.title.slice(0, 240),
        url: row.canonical_url,
        doi: typeof row.doi === 'string' ? row.doi : null,
        publishedAt: typeof row.published_at === 'string' ? row.published_at : null,
        provider: row.provider,
        sourceName: row.source_name ?? row.provider,
        authors,
        relevance: 'text_match',
        licenseName: typeof row.license_name === 'string' ? row.license_name : null,
        licenseUrl: typeof row.license_url === 'string' ? row.license_url : null,
        reusePolicy: row.reuse_policy ?? 'metadata_only',
        excerpts,
        note: excerpts.length
          ? 'A referência inclui trecho(s) de abstract explicitamente licenciados para reutilização; isso não significa que o artigo completo foi lido.'
          : 'Referência bibliográfica recuperada por busca textual. Nenhum abstract ou texto integral reutilizável foi fornecido nesta evidência.',
      }];
    });
    log.info('knowledge.retrieval.completed', {
      resultCount: evidence.length,
      excerptCount: evidence.reduce((total, item) => total + item.excerpts.length, 0),
      queryTerms: queryText.split(' ').length,
      retrieval: 'postgres_full_text',
    });
    return evidence;
  } catch (error) {
    log.warn('knowledge.retrieval.unavailable', {
      reason: error instanceof Error ? error.message.slice(0, 160) : 'unknown',
    });
    return [];
  }
}
