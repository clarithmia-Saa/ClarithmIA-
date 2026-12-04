import { optionalEnv } from './env.ts';
import { fetchJson } from './http-client.ts';
import type { Logger } from './logger.ts';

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
  provider?: string;
  source_name?: string;
  scope?: string;
  relevance?: number;
};

function lexicalQuery(input: string): string {
  return input.normalize('NFKC').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3)
    .filter((word) => !/^(com|para|por|uma|uns|das|dos|que|qual|quais|como|sobre|the|and|for|with|what|which|how|why|from|this|that)$/i.test(word))
    .slice(0, 8)
    .join(' ');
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
      const authors = Array.isArray(row.authors)
        ? row.authors.filter((item): item is string => typeof item === 'string').slice(0, 4)
        : [];
      return [{
        title: row.title.slice(0, 240),
        url: row.canonical_url,
        doi: typeof row.doi === 'string' ? row.doi : null,
        publishedAt: typeof row.published_at === 'string' ? row.published_at : null,
        provider: row.provider,
        sourceName: row.source_name ?? row.provider,
        authors,
        relevance: 'text_match',
        note: 'Referência externa recuperada por busca textual ranqueada; metadados bibliográficos e trechos licenciados quando disponíveis, não evidência sobre os dados privados deste workspace.',
      }];
    });
    log.info('knowledge.retrieval.completed', {
      resultCount: evidence.length,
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
