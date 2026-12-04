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

  const terms = queryText.split(' ').slice(0, 4);
  if (terms.length === 0) return [];
  const scopedTermFilters = terms.flatMap((term) => {
    const safe = term.replace(/[(),.*]/g, '');
    const title = 'title.ilike.*' + safe + '*';
    return [
      'and(scope.eq.global,' + title + ',status.eq.active)',
      'and(scope.eq.operational,' + title + ',status.eq.active)',
      'and(scope.eq.tenant,organization_id.eq.' + organizationId + ',' + title + ',status.eq.active)',
    ];
  });
  const query = new URLSearchParams({
    select: 'title,canonical_url,doi,published_at,authors,metadata,scope,organization_id,source:knowledge_sources(provider,name)',
    or: '(' + scopedTermFilters.join(',') + ')',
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
      const sourceValue = row.source;
      const source = Array.isArray(sourceValue) ? sourceValue[0] : sourceValue;
      if (!row.title || !row.canonical_url || !source?.provider) return [];
      const authors = Array.isArray(row.authors)
        ? row.authors.filter((item): item is string => typeof item === 'string').slice(0, 4)
        : [];
      return [{
        title: row.title.slice(0, 240),
        url: row.canonical_url,
        doi: typeof row.doi === 'string' ? row.doi : null,
        publishedAt: typeof row.published_at === 'string' ? row.published_at : null,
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
