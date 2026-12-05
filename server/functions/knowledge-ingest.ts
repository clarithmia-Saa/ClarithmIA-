import { requireKnowledgeSchedulerAuth } from '../lib/knowledge-scheduler-auth.ts';
import { optionalEnv } from '../lib/env.ts';
import { AppError } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { europePmcAbstractReusePolicy } from '../lib/knowledge-license.ts';

type Source = { id: string; provider: 'openalex' | 'crossref' | 'europepmc'; external_source_id: string; fetch_interval_hours?: number; next_check_at?: string | null; last_checked_at?: string | null; last_success_at?: string | null };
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
type EuropePmcWork = {
  id?: string; source?: string; pmid?: string; pmcid?: string; doi?: string;
  title?: string; authorString?: string; firstPublicationDate?: string; journalTitle?: string;
  isOpenAccess?: string; inEPMC?: string; citedByCount?: number;
  abstractText?: string; license?: string;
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
function retryAtFromHeader(value: string | null): string | null {
  if (!value) return null;
  const seconds = Number(value);
  const parsed = Number.isFinite(seconds) && value.trim() !== '' ? Date.now() + seconds * 1000 : Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  const bounded = Math.max(Date.now() + 60_000, Math.min(parsed, Date.now() + 24 * 60 * 60 * 1000));
  return new Date(bounded).toISOString();
}
async function fetchPublic<T>(url: string, deadlineAt: number, mailto?: string): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining < 700) throw new AppError(504, 'KNOWLEDGE_INGESTION_DEADLINE', 'Knowledge collection time budget was reached.', { retryable: true });
  const response = await fetch(url, { headers: { accept: 'application/json', ...(mailto ? { 'User-Agent': 'ClarithmIA Knowledge Collector (mailto:' + mailto + ')' } : {}) }, signal: AbortSignal.timeout(Math.min(8000, remaining)) });
  if (!response.ok) {
    const retryAt = retryAtFromHeader(response.headers.get('retry-after'));
    throw new AppError(response.status === 429 ? 429 : 502, 'KNOWLEDGE_SOURCE_UNAVAILABLE', 'A public knowledge source did not respond successfully.', {
      retryable: response.status === 429 || response.status >= 500,
      details: { status: response.status, ...(retryAt ? { retryAt } : {}) },
    });
  }
  return await response.json() as T;
}

export default createHandler({
  name: 'knowledge.ingest',
  methods: ['POST'],
  auth: 'none',
  async handle({ req, deadlineAt, log }) {
    await requireKnowledgeSchedulerAuth(req);
    const { url, key } = (() => {
      const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
      const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
      if (!url || !key) throw new AppError(503, 'KNOWLEDGE_STORAGE_UNAVAILABLE', 'Knowledge storage is not configured.', { retryable: false });
      return { url, key };
    })();
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const topic = typeof body.topic === 'string' && body.topic.trim() ? body.topic.trim().slice(0, 100) : TOPICS[0]!;
    const rowsResponse = await fetch(url + '/rest/v1/knowledge_sources?select=id,provider,external_source_id,fetch_interval_hours,next_check_at,last_checked_at,last_success_at&scope=eq.global&status=eq.active&provider=in.(openalex,crossref,europepmc)', {
      headers: { apikey: key, authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(Math.min(4000, Math.max(700, deadlineAt - Date.now()))),
    });
    if (!rowsResponse.ok) throw new AppError(502, 'KNOWLEDGE_SOURCE_REGISTRY_FAILED', 'Knowledge source registry could not be loaded.', { retryable: true });
    const sources = await rowsResponse.json() as Source[];
    const summary: Record<string, unknown> = { topic, inserted: 0, skipped: 0, deferred: 0, providers: {} };
    for (const provider of ['openalex', 'crossref', 'europepmc'] as const) {
      const source = sources.find((item) => item.provider === provider);
      if (!source) {
        (summary.providers as Record<string, unknown>)[provider] = { status: 'not_configured' };
        continue;
      }
      const dueAt = source.next_check_at ? Date.parse(source.next_check_at) : 0;
      if (Number.isFinite(dueAt) && dueAt > Date.now()) {
        summary.skipped = Number(summary.skipped) + 1;
        const lastSuccessAt = source.last_success_at ? Date.parse(source.last_success_at) : Number.NaN;
        const lastCheckedAt = source.last_checked_at ? Date.parse(source.last_checked_at) : null;
        const hasSuccessfulHistory = Number.isFinite(lastSuccessAt);
        const latestAttemptIsSuccessful = hasSuccessfulHistory && (
          lastCheckedAt === null || (Number.isFinite(lastCheckedAt) && lastCheckedAt <= lastSuccessAt)
        );
        if (latestAttemptIsSuccessful) {
          (summary.providers as Record<string, unknown>)[provider] = { status: 'not_due', nextCheckAt: source.next_check_at };
        } else {
          (summary.providers as Record<string, unknown>)[provider] = {
            status: 'not_ready',
            reason: hasSuccessfulHistory ? 'latest_ingestion_failed' : 'no_successful_ingestion',
            nextCheckAt: source.next_check_at,
          };
        }
        continue;
      }
      if (deadlineAt - Date.now() < 1800) {
        summary.deferred = Number(summary.deferred) + 1;
        (summary.providers as Record<string, unknown>)[provider] = { status: 'deferred_deadline', reason: 'insufficient_request_time' };
        continue;
      }
      const europePmcTopic = topic === TOPICS[1] ? '"patient satisfaction"' :
        topic === TOPICS[2] ? '"patient feedback"' :
        topic === TOPICS[3] ? '"healthcare service quality"' :
        topic === TOPICS[4] ? '"patient engagement"' : '"patient experience"';
      const providerTopic = provider === 'europepmc' ? europePmcTopic : topic;
      let records: Array<{ externalId: string; doi: string | null; title: string; url: string; publishedAt: string | null; authors: string[]; abstract: string | null; licenseName: string | null; reusePolicy: 'abstract_allowed' | 'metadata_only'; metadata: Record<string, unknown> }> = [];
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
            const doi = work.doi?.replace(/^https?:\/\/doi\.org\//i, '') ?? null;
            return [{
              externalId: work.id.split('/').pop()!, doi, title: work.title,
              url: work.primary_location?.landing_page_url || work.id,
              publishedAt: openAlexDate(work.publication_date),
              authors: (work.authorships ?? []).map((a) => a.author?.display_name).filter((v): v is string => Boolean(v)).slice(0, 12),
              abstract: null, licenseName: null, reusePolicy: 'metadata_only',
              metadata: { citedByCount: work.cited_by_count ?? null, isOpenAccess: work.open_access?.is_oa ?? null, openAccessUrl: work.open_access?.oa_url ?? null, licenseReviewRequired: true, provider: 'OpenAlex' },
            }];
          });
        } else if (provider === 'crossref') {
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
              abstract: null, licenseName: null, reusePolicy: 'metadata_only',
              metadata: { publisher: work.publisher ?? null, type: work.type ?? null, citedByCount: work['is-referenced-by-count'] ?? null, licenseReviewRequired: true, provider: 'Crossref' },
            }];
          });
        } else {
          const api = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
          api.searchParams.set('query', providerTopic);
          api.searchParams.set('format', 'json');
          api.searchParams.set('pageSize', '12');
          api.searchParams.set('resultType', 'core');
          const payload = await fetchPublic<{ resultList?: { result?: EuropePmcWork[] } }>(api.toString(), deadlineAt);
          records = (payload.resultList?.result ?? []).flatMap((work) => {
            if (!work.id || !work.title) return [];
            const sourceId = work.source || 'MED';
            const doi = work.doi?.toLowerCase() ?? null;
            const licenseName = work.license?.trim() || null;
            const reusePolicy = europePmcAbstractReusePolicy(licenseName ?? undefined);
            const abstract = reusePolicy === 'abstract_allowed' && typeof work.abstractText === 'string'
              ? work.abstractText.trim().slice(0, 20_000) || null
              : null;
            return [{
              externalId: sourceId + ':' + work.id, doi, title: work.title,
              url: 'https://europepmc.org/article/' + encodeURIComponent(sourceId) + '/' + encodeURIComponent(work.id),
              publishedAt: openAlexDate(work.firstPublicationDate),
              authors: (work.authorString ?? '').split(',').map((author) => author.trim()).filter(Boolean).slice(0, 12),
              abstract, licenseName, reusePolicy,
              metadata: { licenseName, abstractStored: Boolean(abstract), reusePolicy, pmid: work.pmid ?? null, pmcid: work.pmcid ?? null, journalTitle: work.journalTitle ?? null, citedByCount: typeof work.citedByCount === 'number' ? work.citedByCount : null, isOpenAccess: work.isOpenAccess === 'Y', inEuropePmc: work.inEPMC === 'Y', licenseReviewRequired: true, provider: 'Europe PMC' },
            }];
          });
        }
        const documents = records.map((item) => ({
          source_id: source.id, scope: 'global', organization_id: null,
          external_id: item.externalId, canonical_url: item.url, title: item.title,
          authors: item.authors, doi: item.doi, language: 'en', published_at: item.publishedAt,
          reuse_policy: item.reusePolicy, license_name: item.licenseName,
          abstract: item.abstract, full_text: null,
          content_hash: item.externalId + ':' + item.title + ':' + (item.abstract ?? ''),
          metadata: { ...item.metadata, collectedTopic: providerTopic, collectedAt: new Date().toISOString() }, status: 'active',
        }));
        let insertedCount = 0;
        let updatedCount = 0;
        if (documents.length) {
          const existingUrl = new URL(url + '/rest/v1/knowledge_documents');
          existingUrl.searchParams.set('select', 'external_id,abstract,license_name,reuse_policy');
          existingUrl.searchParams.set('source_id', 'eq.' + source.id);
          const existingResponse = await fetch(existingUrl, {
            headers: { apikey: key, authorization: 'Bearer ' + key },
            signal: AbortSignal.timeout(Math.min(3000, Math.max(700, deadlineAt - Date.now()))),
          });
          if (!existingResponse.ok) throw new Error('existing document lookup failed: ' + existingResponse.status);
          const existingRows = await existingResponse.json() as Array<{ external_id: string; abstract: string | null; license_name: string | null; reuse_policy: string | null }>;
          const existingById = new Map(existingRows.map((row) => [row.external_id, row]));
          // Preserve a previously licensed abstract when an upstream response omits
          // license/abstract fields. An explicit restrictive or unknown license
          // always wins and clears the previously stored abstract.
          for (const document of documents) {
            const existing = existingById.get(document.external_id);
            const existingLicenseAllowsReuse = Boolean(
              existing?.abstract &&
              existing.license_name &&
              existing.reuse_policy === 'abstract_allowed' &&
              europePmcAbstractReusePolicy(existing.license_name) === 'abstract_allowed'
            );
            const incomingLicenseIsMissing = document.license_name === null;
            const incomingLicenseStillAllowsReuse = document.reuse_policy === 'abstract_allowed';
            if (existingLicenseAllowsReuse && (incomingLicenseIsMissing || incomingLicenseStillAllowsReuse) && !document.abstract) {
              document.abstract = existing!.abstract;
              document.license_name = existing!.license_name;
              document.reuse_policy = 'abstract_allowed';
              document.content_hash = document.external_id + ':' + document.title + ':' + document.abstract;
              document.metadata = { ...document.metadata, abstractPreservedFromPriorLicensedRecord: true };
            }
          }
          const existingIds = new Set(existingRows.map((row) => row.external_id));
          insertedCount = documents.filter((item) => !existingIds.has(item.external_id)).length;
          updatedCount = documents.length - insertedCount;
          const upsert = await fetch(url + '/rest/v1/knowledge_documents?on_conflict=source_id,external_id', {
            method: 'POST',
            headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(documents),
            signal: AbortSignal.timeout(Math.min(7000, Math.max(700, deadlineAt - Date.now()))),
          });
          if (!upsert.ok) throw new Error('document upsert failed: ' + upsert.status);
          summary.inserted = Number(summary.inserted) + insertedCount;
        }
        const finishedAt = new Date().toISOString();
        const intervalHours = Math.max(1, Math.min(8760, source.fetch_interval_hours ?? 168));
        const nextCheckAt = new Date(Date.now() + intervalHours * 60 * 60 * 1000).toISOString();
        const sourceUpdate = await fetch(url + '/rest/v1/knowledge_sources?id=eq.' + source.id, {
          method: 'PATCH',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ last_checked_at: finishedAt, last_success_at: finishedAt, next_check_at: nextCheckAt, updated_at: finishedAt }),
          signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!sourceUpdate.ok) log.warn('knowledge.ingestion.source_schedule_update_failed', { provider, status: sourceUpdate.status });
        (summary.providers as Record<string, unknown>)[provider] = { fetched: records.length, inserted: insertedCount, updated: updatedCount, abstractsStored: records.filter((item) => Boolean(item.abstract)).length, status: 'succeeded', nextCheckAt };
        const run = await fetch(url + '/rest/v1/knowledge_ingestion_runs', {
          method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ source_id: source.id, provider, status: 'succeeded', finished_at: finishedAt, records_seen: records.length, records_inserted: insertedCount, records_updated: updatedCount, summary: { topic, mode: provider === 'europepmc' ? 'metadata_with_license_gated_abstracts' : 'incremental_metadata_only', abstractsStored: records.filter((item) => Boolean(item.abstract)).length } }),
          signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!run.ok) log.warn('knowledge.ingestion.run_log_failed', { provider, status: run.status });
      } catch (error) {
        const failedAt = new Date().toISOString();
        const retryAt = typeof (error instanceof AppError ? error.details?.retryAt : undefined) === 'string' ? String((error as AppError).details?.retryAt) : new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
        const appError = error instanceof AppError ? error : null;
        const upstreamStatus = typeof appError?.details?.status === 'number' ? appError.details.status : undefined;
        const failure = {
          status: 'failed',
          retryAt,
          code: appError?.code ?? 'KNOWLEDGE_PROVIDER_UNEXPECTED_ERROR',
          httpStatus: appError?.status,
          ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
          retryable: appError?.retryable ?? false,
        };
        await fetch(url + '/rest/v1/knowledge_sources?id=eq.' + source.id, {
          method: 'PATCH',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ last_checked_at: failedAt, next_check_at: retryAt, updated_at: failedAt }),
          signal: AbortSignal.timeout(Math.min(2000, Math.max(700, deadlineAt - Date.now()))),
        }).catch(() => undefined);
        await fetch(url + '/rest/v1/knowledge_ingestion_runs', {
          method: 'POST',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ source_id: source.id, provider, status: 'failed', finished_at: failedAt, error_count: 1, error_details: [{ code: failure.code, httpStatus: failure.httpStatus ?? null, upstreamStatus: failure.upstreamStatus ?? null, retryable: failure.retryable }], summary: { topic, retryAt } }),
          signal: AbortSignal.timeout(Math.min(2000, Math.max(700, deadlineAt - Date.now()))),
        }).catch(() => undefined);
        (summary.providers as Record<string, unknown>)[provider] = failure;
        log.warn('knowledge.ingestion.provider_failed', {
          provider,
          errorCode: failure.code,
          httpStatus: failure.httpStatus,
          ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
          retryable: failure.retryable,
        });
      }
    }
    const providerStatuses = Object.fromEntries(Object.entries(summary.providers as Record<string, { status?: string }>).map(([provider, result]) => [provider, result.status ?? 'unknown']));
    log.info('knowledge.ingestion.completed', {
      inserted: summary.inserted,
      skipped: summary.skipped,
      deferred: summary.deferred,
      providers: providerStatuses,
    });
    return { body: { ok: true, summary, note: 'Europe PMC abstracts are stored only for explicit CC0/CC BY licenses; full text remains disabled. Other providers remain metadata-only.' } };
  },
});
