import { requireInternalAuth } from '../lib/auth.ts';
import { optionalEnv } from '../lib/env.ts';
import { AppError } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';

type Source = { id: string; provider: 'openalex' | 'crossref'; external_source_id: string };
type OpenAlexWork = {
  id?: string; doi?: string | null; title?: string | null; publication_date?: string | null;
  authorships?: Array<{ author?: { display_name?: string } }>;
  primary_location?: { landing_page_url?: string | null; source?: { display_name?: string | null } | null };
  cited_by_count?: number;
  open_access?: { is_oa?: boolean; oa_url?: string | null; any_repository_has_fulltext?: boolean };
};
type CrossrefWork = {
  DOI?: string; title?: string[]; URL?: string; published?: { 'date-parts'?: number[][] };
  author?: Array<{ given?: string; family?: string }>; publisher?: string;
  type?: string; 'is-referenced-by-count'?: number;
};
const TOPICS = ['customer experience', 'customer satisfaction', 'online reviews', 'service quality', 'audience engagement'];

function dateFromParts(parts?: number[][]): string | null {
  const first = parts?.[0];
  if (!first?.[0]) return null;
  const year = first[0], month = first[1] ?? 1, day = first[2] ?? 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function openAlexDate(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
async function fetchPublic<T>(url: string, deadlineAt: number, mailto?: string): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining < 700) throw new AppError(504, 'KNOWLEDGE_INGESTION_DEADLINE', 'Knowledge collection time budget was reached.', { retryable: true });
  const response = await fetch(url, { headers: { accept: 'application/json', ...(mailto ? { 'User-Agent': 'ClarithmIA Knowledge Collector (mailto:' + mailto + ')' } : {}) }, signal: AbortSignal.timeout(Math.min(8000, remaining)) });
  if (!response.ok) throw new AppError(response.status === 429 ? 429 : 502, 'KNOWLEDGE_SOURCE_UNAVAILABLE', 'A public knowledge source did not respond successfully.', { retryable: response.status === 429 || response.status >= 500, details: { status: response.status } });
  return await response.json() as T;
}

export default createHandler({
  name: 'knowledge.ingest',
  methods: ['POST'],
  auth: 'none',
  async handle({ req, deadlineAt, log }) {
    await requireInternalAuth(req);
    const { url, key } = (() => {
      const url = optionalEnv('SUPABASE_URL')?.replace(/\\/+$/, '');
      const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !key) throw new AppError(503, 'KNOWLEDGE_STORAGE_UNAVAILABLE', 'Knowledge storage is not configured.', { retryable: false });
      return { url, key };
    })();
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const topic = typeof body.topic === 'string' && body.topic.trim() ? body.topic.trim().slice(0, 100) : TOPICS[0]!;
    const rowsResponse = await fetch(url + '/rest/v1/knowledge_sources?select=id,provider,external_source_id&scope=eq.global&status=eq.active&provider=in.(openalex,crossref)', {
      headers: { apikey: key, authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(Math.min(4000, Math.max(700, deadlineAt - Date.now()))),
    });
    if (!rowsResponse.ok) throw new AppError(502, 'KNOWLEDGE_SOURCE_REGISTRY_FAILED', 'Knowledge source registry could not be loaded.', { retryable: true });
    const sources = await rowsResponse.json() as Source[];
    const summary: Record<string, unknown> = { topic, inserted: 0, skipped: 0, providers: {} };
    for (const provider of ['openalex', 'crossref'] as const) {
      const source = sources.find((item) => item.provider === provider);
      if (!source || deadlineAt - Date.now() < 1800) continue;
      let records: Array<{ externalId: string; doi: string | null; title: string; url: string; publishedAt: string | null; authors: string[]; metadata: Record<string, unknown> }> = [];
      try {
        if (provider === 'openalex') {
          const api = new URL('https://api.openalex.org/works');
          api.searchParams.set('search', topic);
          api.searchParams.set('per-page', '12');
          api.searchParams.set('select', 'id,doi,title,publication_date,authorships,primary_location,cited_by_count,open_access');
          const mailto = optionalEnv('OPENALEX_MAILTO');
          if (mailto) api.searchParams.set('mailto', mailto);
          const payload = await fetchPublic<{ results?: OpenAlexWork[] }>(api.toString(), deadlineAt, mailto);
          records = (payload.results ?? []).flatMap((work) => {
            if (!work.id || !work.title) return [];
            const doi = work.doi?.replace(/^https?:\\/\\/doi.org\\//i, '') ?? null;
            return [{
              externalId: work.id.split('/').pop()!, doi, title: work.title,
              url: work.primary_location?.landing_page_url || work.id,
              publishedAt: openAlexDate(work.publication_date),
              authors: (work.authorships ?? []).map((a) => a.author?.display_name).filter((v): v is string => Boolean(v)).slice(0, 12),
              metadata: { citedByCount: work.cited_by_count ?? null, isOpenAccess: work.open_access?.is_oa ?? null, openAccessUrl: work.open_access?.oa_url ?? null, licenseReviewRequired: true, provider: 'OpenAlex' },
            }];
          });
        } else {
          const api = new URL('https://api.crossref.org/works');
          api.searchParams.set('query.title', topic);
          api.searchParams.set('rows', '12');
          api.searchParams.set('select', 'DOI,title,URL,published,author,publisher,type,is-referenced-by-count');
          const mailto = optionalEnv('CROSSREF_MAILTO') ?? optionalEnv('OPENALEX_MAILTO');
          if (mailto) api.searchParams.set('mailto', mailto);
          const payload = await fetchPublic<{ message?: { items?: CrossrefWork[] } }>(api.toString(), deadlineAt);
          records = (payload.message?.items ?? []).flatMap((work) => {
            const doi = work.DOI?.toLowerCase();
            const title = work.title?.[0];
            if (!doi || !title) return [];
            return [{
              externalId: doi, doi, title, url: work.URL || 'https://doi.org/' + doi,
              publishedAt: dateFromParts(work.published?.['date-parts']),
              authors: (work.author ?? []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean).slice(0, 12),
              metadata: { publisher: work.publisher ?? null, type: work.type ?? null, citedByCount: work['is-referenced-by-count'] ?? null, licenseReviewRequired: true, provider: 'Crossref' },
            }];
          });
        }
        const documents = records.map((item) => ({
          source_id: source.id, scope: 'global', organization_id: null,
          external_id: item.externalId, canonical_url: item.url, title: item.title,
          authors: item.authors, doi: item.doi, language: 'en', published_at: item.publishedAt,
          reuse_policy: 'metadata_only', abstract: null, full_text: null,
          content_hash: item.externalId + ':' + item.title,
          metadata: { ...item.metadata, collectedTopic: topic, collectedAt: new Date().toISOString() }, status: 'active',
        }));
        if (documents.length) {
          const upsert = await fetch(url + '/rest/v1/knowledge_documents?on_conflict=source_id,external_id', {
            method: 'POST',
            headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=representation' },
            body: JSON.stringify(documents),
            signal: AbortSignal.timeout(Math.min(7000, Math.max(700, deadlineAt - Date.now()))),
          });
          if (!upsert.ok) throw new Error('document upsert failed: ' + upsert.status);
          const saved = await upsert.json() as unknown[];
          summary.inserted = Number(summary.inserted) + saved.length;
        }
        (summary.providers as Record<string, unknown>)[provider] = { fetched: records.length, saved: documents.length, status: 'succeeded' };
        const run = await fetch(url + '/rest/v1/knowledge_ingestion_runs', {
          method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ source_id: source.id, provider, status: 'succeeded', finished_at: new Date().toISOString(), records_seen: records.length, records_inserted: documents.length, summary: { topic, mode: 'incremental_metadata_only' } }),
          signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!run.ok) log.warn('knowledge.ingestion.run_log_failed', { provider, status: run.status });
      } catch (error) {
        (summary.providers as Record<string, unknown>)[provider] = { status: 'failed', reason: error instanceof Error ? error.message.slice(0, 180) : 'unknown' };
        log.warn('knowledge.ingestion.provider_failed', { provider });
      }
    }
    return { body: { ok: true, summary, note: 'Only bibliographic metadata was stored. Abstracts and full text require independent license verification.' } };
  },
});
