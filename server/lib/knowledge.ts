import { optionalEnv } from './env.ts';
import { fetchJson } from './http-client.ts';

export type KnowledgeEvidence = {
  title: string;
  url: string;
  doi: string | null;
  publishedAt: string | null;
  provider: string;
  sourceName: string;
  authors: string[];
  relevance: 'text_match';
  note: string;
};

type KnowledgeRow = {
  title?: string;
  canonical_url?: string;
  doi?: string | null;
  published_at?: string | null;
  authors?: unknown;
  metadata?: Record<string, unknown> | null;
  source?: { provider?: string; name?: string } | Array<{ provider?: string; name?: string }> | null;
};

function lexicalQuery(input: string): string {
  const words = input.normalize('NFKC').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3)
    .filter((word) => !/^(com|para|por|uma|uns|das|dos|que|qual|quais|como|sobre|the|and|for|with|what|which|how|why|from|this|that)$/i.test(word))
    .slice(0, 8);
  return [...new Set(words)].join(' ');
}

/** Best-effort global/operational/tenant knowledge retrieval. Failure never blocks chat. */
export async function retrieveKnowledgeEvidence(
  message: string,
  organizationId: string,
  deadlineAt: number,
  log: { warn: (event: string, data?: Record<string, unknown>) => void; info: (event: string, data?: Record<string, unknown>) => void },
): Promise<KnowledgeEvidence[]> {
  const queryText = lexicalQuery(message);
  if (queryText.length < 3 || deadlineAt - Date.now() < 900) return [];
  const baseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!baseUrl || !serviceKey) return [];

  const query = new URLSearchParams({
    select: 'content,document:knowledge_documents!inner(title,canonical_url,doi,published_at,authors,metadata,scope,organization_id,status,source:knowledge_sources(provider,name))',
    'document.status': 'eq.active',
    'document.or': '(scope.eq.global,scope.eq.operational,and(scope.eq.tenant,organization_id.eq.' + organizationId + '))',
    search_vector: 'fts(simple).' + queryText,
    order: 'published_at.desc.nullslast',
    limit: '5',
  });
  try {
    const result = await fetchJson<KnowledgeRow[]>({
      upstream: 'Supabase knowledge retrieval',
      url: baseUrl + '/rest/v1/knowledge_documents?' + query.toString(),
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      deadlineAt,
      log,
    });
    const rows = Array.isArray(result.data) ? result.data : [];
    const evidence = rows.flatMap((row): KnowledgeEvidence[] => {
      const document = Array.isArray(row.document) ? row.document[0] : row.document;
      const sourceValue = document?.source;
      const source = Array.isArray(sourceValue) ? sourceValue[0] : sourceValue;
      if (!document?.title || !document.canonical_url || !source?.provider) return [];
      const authors = Array.isArray(document.authors)
        ? document.authors.filter((item): item is string => typeof item === 'string').slice(0, 4)
        : [];
      return [{
        title: document.title.slice(0, 240),
        url: document.canonical_url,
        doi: typeof document.doi === 'string' ? document.doi : null,
        publishedAt: typeof document.published_at === 'string' ? document.published_at : null,
        provider: source.provider,
        sourceName: source.name ?? source.provider,
        authors,
        relevance: 'text_match',
        note: 'Referência externa recuperada por correspondência textual; metadados bibliográficos, não evidência sobre os dados privados deste workspace.',
      }];
    });
    log.info('knowledge.retrieval.completed', { resultCount: evidence.length, queryTerms: queryText.split(' ').length });
    return evidence;
  } catch (error) {
    log.warn('knowledge.retrieval.unavailable', { reason: error instanceof Error ? error.message.slice(0, 160) : 'unknown' });
    return [];
  }
}
