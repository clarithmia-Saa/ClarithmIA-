import { requireKnowledgeSchedulerAuth } from '../lib/knowledge-scheduler-auth.ts';
import { optionalEnv } from '../lib/env.ts';
import { AppError } from '../lib/errors.ts';
import { createHandler, readRequestBody } from '../lib/http.ts';
import { europePmcAbstractReusePolicy, preserveLicensedAbstract } from '../lib/knowledge-license.ts';

type Source = { id: string; provider: 'openalex' | 'crossref' | 'europepmc'; status: 'active' | 'paused'; external_source_id: string; fetch_interval_hours?: number; next_check_at?: string | null; last_checked_at?: string | null; last_success_at?: string | null };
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
type LicensedChunkDocument = {
  id: string; external_id: string; abstract: string | null; language: string;
  content_hash: string; license_name: string | null; reuse_policy: string;
};

function splitLicensedAbstract(text: string, maxLength = 1200, overlap = 160): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length && chunks.length < 20) {
    let end = Math.min(normalized.length, start + maxLength);
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf(' ', end);
      if (boundary > start + Math.floor(maxLength * 0.65)) end = boundary;
    }
    const content = normalized.slice(start, end).trim();
    if (content) chunks.push(content);
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
    while (start < normalized.length && normalized[start] === ' ') start++;
  }
  return chunks;
}

/** Rebuild chunks only from stored Europe PMC abstracts with explicit reusable licenses. */
async function syncLicensedAbstractChunks(
  url: string, key: string, sourceId: string, externalIds: string[], deadlineAt: number
): Promise<{ documents: number; chunks: number }> {
  if (!externalIds.length) return { documents: 0, chunks: 0 };
  const docsUrl = new URL(url + '/rest/v1/knowledge_documents');
  docsUrl.searchParams.set('select', 'id,external_id,abstract,language,content_hash,license_name,reuse_policy');
  docsUrl.searchParams.set('source_id', 'eq.' + sourceId);
  docsUrl.searchParams.set('external_id', 'in.(' + externalIds.join(',') + ')');
  const headers = { apikey: key, authorization: 'Bearer ' + key };
  const docsResponse = await fetch(docsUrl, {
    headers, signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
  });
  if (!docsResponse.ok) throw new AppError(502, 'KNOWLEDGE_CHUNK_DOCUMENT_READ_FAILED', 'Licensed documents could not be loaded for chunking.', { retryable: true });
  const docs = await docsResponse.json() as LicensedChunkDocument[];
  if (!docs.length) return { documents: 0, chunks: 0 };

  const chunks = docs.flatMap((doc) => {
    if (!doc.abstract || doc.reuse_policy !== 'abstract_allowed' ||
      europePmcAbstractReusePolicy(doc.license_name ?? undefined) !== 'abstract_allowed') return [];
    return splitLicensedAbstract(doc.abstract).map((content, chunkIndex) => ({
      document_id: doc.id, chunk_index: chunkIndex, content, language: doc.language || 'und',
      token_count: content.split(/\s+/).filter(Boolean).length,
      content_hash: doc.content_hash + ':chunk:' + chunkIndex,
      metadata: {
        provider: 'Europe PMC', sourceExternalId: doc.external_id,
        licenseName: doc.license_name, reusePolicy: 'abstract_allowed',
        documentContentHash: doc.content_hash,
      },
    }));
  });

  // Upsert replacement chunks before cleanup: a failed insert must never erase the last valid evidence.
  if (chunks.length) {
    const insert = await fetch(url + '/rest/v1/knowledge_chunks?on_conflict=document_id,chunk_index', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(chunks),
      signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
    });
    if (!insert.ok) throw new AppError(502, 'KNOWLEDGE_CHUNK_INSERT_FAILED', 'Licensed abstract chunks could not be stored.', { retryable: true });
  }

  // Remove only obsolete indexes after all replacement chunks have been stored successfully.
  const staleChunkPredicates = docs.map((doc) => {
    const desiredCount = chunks.filter((chunk) => chunk.document_id === doc.id).length;
    return `and(document_id.eq.${doc.id},chunk_index.gte.${desiredCount})`;
  });
  if (staleChunkPredicates.length) {
    const cleanupUrl = new URL(url + '/rest/v1/knowledge_chunks');
    cleanupUrl.searchParams.set('or', '(' + staleChunkPredicates.join(',') + ')');
    const cleanup = await fetch(cleanupUrl, {
      method: 'DELETE',
      headers: { ...headers, prefer: 'return=minimal' },
      signal: AbortSignal.timeout(Math.min(1800, Math.max(700, deadlineAt - Date.now()))),
    });
    if (!cleanup.ok) throw new AppError(502, 'KNOWLEDGE_CHUNK_REBUILD_FAILED', 'Obsolete knowledge chunks could not be cleared.', { retryable: true });
  }
  return { documents: docs.length, chunks: chunks.length };
}

async function fetchPublic<T>(url: string, deadlineAt: number, mailto?: string, extraHeaders: Record<string, string> = {}): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining < 700) throw new AppError(504, 'KNOWLEDGE_INGESTION_DEADLINE', 'Knowledge collection time budget was reached.', { retryable: true });
  const response = await fetch(url, { headers: { accept: 'application/json', ...extraHeaders, ...(mailto ? { 'User-Agent': 'ClarithmIA Knowledge Collector (mailto:' + mailto + ')' } : {}) }, signal: AbortSignal.timeout(Math.min(8000, remaining)) });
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
    const rawBody = await readRequestBody(req, 512 * 1024);
    let body: Record<string, unknown> = {};
    try {
      body = rawBody ? JSON.parse(rawBody) as Record<string, unknown> : {};
    } catch {
      throw new AppError(400, 'KNOWLEDGE_REQUEST_INVALID', 'Knowledge request body must be valid JSON.', { retryable: false });
    }

    if (body.mode === 'replicate') {
      const snapshot = body.snapshot as {
        version?: unknown;
        providers?: Record<string, { status?: unknown; source?: Record<string, unknown>; documents?: unknown[] }>;
      } | undefined;
      const snapshotProviders = snapshot?.providers;
      if (snapshot?.version !== 1 || !snapshotProviders || typeof snapshotProviders !== 'object') {
        throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_INVALID', 'A versioned primary knowledge snapshot is required.', { retryable: false });
      }
      const providerNames = ['openalex', 'crossref', 'europepmc'] as const;
      const registryResponse = await fetch(url + '/rest/v1/knowledge_sources?select=id,provider,status&scope=eq.global&status=in.(active,paused)&provider=in.(openalex,crossref,europepmc)', {
        headers: { apikey: key, authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(Math.min(2500, Math.max(700, deadlineAt - Date.now()))),
      });
      if (!registryResponse.ok) throw new AppError(502, 'KNOWLEDGE_REPLICATION_REGISTRY_FAILED', 'Test knowledge source registry could not be loaded.', { retryable: true });
      const targetSources = await registryResponse.json() as Source[];
      const targetByProvider = new Map(targetSources.map((source) => [source.provider, source]));
      const sourceIds = providerNames.map((provider) => targetByProvider.get(provider)?.id).filter((id): id is string => Boolean(id));
      if (sourceIds.length !== providerNames.length) {
        throw new AppError(409, 'KNOWLEDGE_REPLICATION_SOURCE_MISSING', 'A matching global source is missing in the test database.', { retryable: false });
      }

      const documents: Array<Record<string, unknown>> = [];
      const incomingIdsBySource = new Map<string, Set<string>>();
      const replication: Record<string, unknown> = {};
      for (const provider of providerNames) {
        const incoming = snapshotProviders[provider];
        if (!incoming || !Array.isArray(incoming.documents) || incoming.documents.length > 500) {
          throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_INVALID', 'Primary snapshot is incomplete or exceeds the supported document limit.', { retryable: false });
        }
        const target = targetByProvider.get(provider)!;
        const incomingIds = new Set<string>();
        const providerDocuments = incoming.documents.map((raw) => {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_INVALID', 'Snapshot contains an invalid document.', { retryable: false });
          }
          const item = raw as Record<string, unknown>;
          const externalId = typeof item.external_id === 'string' ? item.external_id.trim() : '';
          const title = typeof item.title === 'string' ? item.title.trim() : '';
          const canonicalUrl = typeof item.canonical_url === 'string' ? item.canonical_url : '';
          let parsedUrl: URL;
          try { parsedUrl = new URL(canonicalUrl); } catch { throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_INVALID', 'Snapshot contains an invalid document URL.', { retryable: false }); }
          if (!externalId || externalId.length > 500 || !title || title.length > 2000 || parsedUrl.protocol !== 'https:') {
            throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_INVALID', 'Snapshot document identity or URL is invalid.', { retryable: false });
          }
          if (incomingIds.has(externalId)) throw new AppError(400, 'KNOWLEDGE_SNAPSHOT_DUPLICATE', 'Snapshot contains duplicate provider document IDs.', { retryable: false, details: { provider } });
          incomingIds.add(externalId);
          const licenseName = typeof item.license_name === 'string' ? item.license_name.slice(0, 200) : null;
          const licenseAllowsAbstract = provider === 'europepmc' &&
            item.reuse_policy === 'abstract_allowed' &&
            europePmcAbstractReusePolicy(licenseName ?? undefined) === 'abstract_allowed';
          const canStoreAbstract = licenseAllowsAbstract && typeof item.abstract === 'string';
          const authors = Array.isArray(item.authors)
            ? item.authors.filter((author): author is string => typeof author === 'string').slice(0, 12).map((author) => author.slice(0, 300))
            : [];
          const metadata = item.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata)
            ? item.metadata as Record<string, unknown>
            : {};
          const publishedAt = typeof item.published_at === 'string' && Number.isFinite(Date.parse(item.published_at))
            ? new Date(item.published_at).toISOString()
            : null;
          const reusePolicy = licenseAllowsAbstract ? 'abstract_allowed' : 'metadata_only';
          const abstract = canStoreAbstract ? String(item.abstract).slice(0, 20_000) : null;
          return {
            source_id: target.id, scope: 'global', organization_id: null,
            external_id: externalId, canonical_url: canonicalUrl, title,
            abstract, full_text: null, authors, doi: typeof item.doi === 'string' ? item.doi.slice(0, 300) : null,
            language: typeof item.language === 'string' ? item.language.slice(0, 12) : 'und',
            published_at: publishedAt, license_name: licenseName, reuse_policy: reusePolicy,
            content_hash: typeof item.content_hash === 'string' && item.content_hash ? item.content_hash : externalId + ':' + title,
            metadata, status: ['active', 'superseded', 'withdrawn', 'rejected'].includes(String(item.status)) ? item.status : 'active',
          };
        });
        incomingIdsBySource.set(target.id, incomingIds);
        documents.push(...providerDocuments);
        replication[provider] = { status: 'validated', records: providerDocuments.length };
      }
      if (documents.length > 500) throw new AppError(413, 'KNOWLEDGE_SNAPSHOT_TOO_LARGE', 'Primary snapshot exceeds the supported total document limit.', { retryable: false });

      const existingUrl = new URL(url + '/rest/v1/knowledge_documents');
      existingUrl.searchParams.set('select', 'id,source_id,external_id');
      existingUrl.searchParams.set('source_id', 'in.(' + sourceIds.join(',') + ')');
      existingUrl.searchParams.set('scope', 'eq.global');
      existingUrl.searchParams.set('status', 'neq.superseded');
      existingUrl.searchParams.set('limit', '501');
      const existingResponse = await fetch(existingUrl, {
        headers: { apikey: key, authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(Math.min(1800, Math.max(700, deadlineAt - Date.now()))),
      });
      if (!existingResponse.ok) throw new AppError(502, 'KNOWLEDGE_REPLICATION_READ_FAILED', 'Existing test documents could not be checked before replication.', { retryable: true, details: { status: existingResponse.status } });
      const existingDocuments = await existingResponse.json() as Array<{ id: string; source_id: string; external_id: string }>;
      if (existingDocuments.length > 500) throw new AppError(413, 'KNOWLEDGE_REPLICATION_TARGET_TOO_LARGE', 'Test database has more than 500 current global documents; reconciliation stopped safely.', { retryable: false });
      const staleIds = existingDocuments.filter((item) => !incomingIdsBySource.get(item.source_id)?.has(item.external_id)).map((item) => item.id);

      let europePmcChunkCount = 0;
      if (documents.length) {
        const upsert = await fetch(url + '/rest/v1/knowledge_documents?on_conflict=source_id,external_id', {
          method: 'POST',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(documents),
          signal: AbortSignal.timeout(Math.min(3500, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!upsert.ok) throw new AppError(502, 'KNOWLEDGE_REPLICATION_UPSERT_FAILED', 'Primary snapshot could not be replicated to the test database.', { retryable: true, details: { status: upsert.status } });
        const europePmcSourceId = targetByProvider.get('europepmc')!.id;
        const europePmcExternalIds = (snapshotProviders.europepmc?.documents ?? [])
          .map((item) => item && typeof item === 'object' && typeof (item as Record<string, unknown>).external_id === 'string'
            ? String((item as Record<string, unknown>).external_id) : '')
          .filter(Boolean);
        const chunkSummary = await syncLicensedAbstractChunks(url, key, europePmcSourceId, europePmcExternalIds, deadlineAt);
        europePmcChunkCount = chunkSummary.chunks;
        log.info('knowledge.replication.licensed_chunks_synced', chunkSummary);
      }
      const sourceStateUpdates = providerNames.map(async (provider) => {
        const incomingSource = snapshotProviders[provider]?.source;
        const target = targetByProvider.get(provider)!;
        if (!incomingSource || typeof incomingSource !== 'object') return;
        const updateBody: Record<string, unknown> = {};
        for (const field of ['last_checked_at', 'last_success_at', 'next_check_at'] as const) {
          const value = incomingSource[field];
          if (value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))) updateBody[field] = value;
        }
        if (incomingSource.status === 'active' || incomingSource.status === 'paused') updateBody.status = incomingSource.status;
        updateBody.updated_at = new Date().toISOString();
        const response = await fetch(url + '/rest/v1/knowledge_sources?id=eq.' + target.id, {
          method: 'PATCH',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify(updateBody),
          signal: AbortSignal.timeout(Math.min(1800, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!response.ok) throw new AppError(502, 'KNOWLEDGE_REPLICATION_SCHEDULE_FAILED', 'Primary source schedule could not be mirrored to the test database.', { retryable: true, details: { provider, status: response.status } });
      });
      await Promise.all(sourceStateUpdates);

      if (staleIds.length) {
        const staleUrl = new URL(url + '/rest/v1/knowledge_documents');
        staleUrl.searchParams.set('id', 'in.(' + staleIds.join(',') + ')');
        const staleUpdate = await fetch(staleUrl, {
          method: 'PATCH',
          headers: { apikey: key, authorization: 'Bearer ' + key, 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'superseded', updated_at: new Date().toISOString() }),
          signal: AbortSignal.timeout(Math.min(1800, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!staleUpdate.ok) throw new AppError(502, 'KNOWLEDGE_REPLICATION_STALE_MARK_FAILED', 'Stale test documents could not be marked as superseded.', { retryable: true, details: { status: staleUpdate.status } });
      }
      for (const provider of providerNames) replication[provider] = {
        status: 'replicated',
        records: (snapshotProviders[provider]!.documents ?? []).length,
        ...(provider === 'europepmc' ? { chunks: europePmcChunkCount } : {}),
      };
      log.info('knowledge.snapshot.replicated', { totalDocuments: documents.length, superseded: staleIds.length, providers: replication });
      return { body: { ok: true, mode: 'replicate', summary: { totalDocuments: documents.length, superseded: staleIds.length, providers: replication } } };
    }

    const topic = typeof body.topic === 'string' && body.topic.trim() ? body.topic.trim().slice(0, 100) : TOPICS[0]!;
    const forceRefresh = body.forceRefresh === true;
    const rowsResponse = await fetch(url + '/rest/v1/knowledge_sources?select=id,provider,external_source_id,fetch_interval_hours,next_check_at,last_checked_at,last_success_at,status&scope=eq.global&status=in.(active,paused)&provider=in.(openalex,crossref,europepmc)', {
      headers: { apikey: key, authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(Math.min(4000, Math.max(700, deadlineAt - Date.now()))),
    });
    if (!rowsResponse.ok) throw new AppError(502, 'KNOWLEDGE_SOURCE_REGISTRY_FAILED', 'Knowledge source registry could not be loaded.', { retryable: true });
    const sources = await rowsResponse.json() as Source[];
    if (body.mode === 'snapshot') {
      const providerNames = ['openalex', 'crossref', 'europepmc'] as const;
      const sourceByProvider = new Map(sources.map((source) => [source.provider, source]));
      const missingProviders = providerNames.filter((provider) => !sourceByProvider.has(provider));
      if (missingProviders.length) {
        throw new AppError(503, 'KNOWLEDGE_SNAPSHOT_SOURCE_MISSING', 'Primary source registry is incomplete; no destructive test reconciliation is allowed.', { retryable: true, details: { providers: missingProviders } });
      }
      const sourceIds = sources.map((source) => source.id);
      const docsUrl = new URL(url + '/rest/v1/knowledge_documents');
      docsUrl.searchParams.set('select', 'id,source_id,external_id,canonical_url,title,abstract,full_text,authors,doi,language,published_at,license_name,reuse_policy,content_hash,metadata,status');
      docsUrl.searchParams.set('status', 'neq.superseded');
      docsUrl.searchParams.set('scope', 'eq.global');
      docsUrl.searchParams.set('source_id', 'in.(' + sourceIds.join(',') + ')');
      docsUrl.searchParams.set('limit', '501');
      const docsResponse = await fetch(docsUrl, {
        headers: { apikey: key, authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(Math.min(3500, Math.max(700, deadlineAt - Date.now()))),
      });
      if (!docsResponse.ok) throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_READ_FAILED', 'Primary database snapshot could not be read.', { retryable: true });
      const primaryDocuments = await docsResponse.json() as Array<Record<string, unknown>>;
      if (primaryDocuments.length > 500) throw new AppError(413, 'KNOWLEDGE_SNAPSHOT_TOO_LARGE', 'Primary database snapshot exceeds 500 documents.', { retryable: false });
      const providerBySourceId = new Map(sources.map((source) => [source.id, source.provider]));
      const documentIdentityById = new Map(primaryDocuments.map((item) => [
        String(item.id),
        { provider: providerBySourceId.get(String(item.source_id)), externalId: String(item.external_id) },
      ]));
      const documentIds = [...documentIdentityById.keys()];
      const chunksByProvider = new Map<string, Array<Record<string, unknown>>>();
      if (documentIds.length) {
        const chunksUrl = new URL(url + '/rest/v1/knowledge_chunks');
        chunksUrl.searchParams.set('select', 'document_id,chunk_index,content,language,token_count,content_hash,metadata');
        chunksUrl.searchParams.set('document_id', 'in.(' + documentIds.join(',') + ')');
        const requestedPageSize = 1000;
        chunksUrl.searchParams.set('limit', String(requestedPageSize));
        const chunkHeaders = {
          apikey: key, authorization: 'Bearer ' + key,
          'Range-Unit': 'items', Range: `0-${requestedPageSize - 1}`, Prefer: 'count=exact',
        };
        const chunksResponse = await fetch(chunksUrl, {
          headers: chunkHeaders,
          signal: AbortSignal.timeout(Math.min(3500, Math.max(700, deadlineAt - Date.now()))),
        });
        if (!chunksResponse.ok) throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNKS_READ_FAILED', 'Knowledge chunks could not be read for parity snapshot.', { retryable: true });
        const firstPage = await chunksResponse.json() as Array<Record<string, unknown>>;
        const firstRange = chunksResponse.headers.get('content-range')?.match(/^(\d+)-(\d+)\/(\d+|\*)$/);
        if (!firstRange || firstRange[3] === '*') {
          throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNK_COUNT_UNKNOWN', 'Knowledge chunk count could not be verified; parity snapshot was stopped safely.', { retryable: true });
        }
        const totalChunks = Number(firstRange[3]);
        const pageSize = firstPage.length;
        if (!Number.isSafeInteger(totalChunks) || totalChunks < firstPage.length || (totalChunks > 0 && pageSize === 0)) {
          throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNK_COUNT_UNKNOWN', 'Knowledge chunk count or first page was invalid; parity snapshot was stopped safely.', { retryable: true });
        }
        if (totalChunks > 10000) throw new AppError(413, 'KNOWLEDGE_SNAPSHOT_TOO_LARGE', 'Knowledge chunk snapshot exceeds 10,000 chunks.', { retryable: false });
        const storedChunks = [...firstPage];
        for (let batchStart = pageSize; batchStart < totalChunks; batchStart += pageSize * 4) {
          const starts = [0, 1, 2, 3]
            .map((offset) => batchStart + offset * pageSize)
            .filter((start) => start < totalChunks);
          const pages = await Promise.all(starts.map(async (start) => {
            const end = Math.min(totalChunks - 1, start + pageSize - 1);
            const response = await fetch(new URL(chunksUrl), {
              headers: { ...chunkHeaders, Range: `${start}-${end}` },
              signal: AbortSignal.timeout(Math.min(3500, Math.max(700, deadlineAt - Date.now()))),
            });
            if (!response.ok) throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNKS_READ_FAILED', 'A knowledge chunk page could not be read for parity snapshot.', { retryable: true });
            const page = await response.json() as Array<Record<string, unknown>>;
            const pageRange = response.headers.get('content-range')?.match(/^(\d+)-(\d+)\/(\d+|\*)$/);
            if (page.length !== end - start + 1 || !pageRange || Number(pageRange[1]) !== start || Number(pageRange[3]) !== totalChunks) {
              throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNK_PAGE_INCOMPLETE', 'A knowledge chunk page was truncated or inconsistent; parity snapshot was stopped safely.', { retryable: true });
            }
            return page;
          }));
          for (const page of pages) storedChunks.push(...page);
        }
        if (storedChunks.length !== totalChunks) {
          throw new AppError(502, 'KNOWLEDGE_SNAPSHOT_CHUNKS_INCOMPLETE', 'Knowledge chunk snapshot is incomplete; parity validation was stopped safely.', { retryable: true });
        }
        for (const chunk of storedChunks) {
          const identity = documentIdentityById.get(String(chunk.document_id));
          if (!identity?.provider || !identity.externalId) {
            throw new AppError(503, 'KNOWLEDGE_SNAPSHOT_CHUNK_ORPHANED', 'A knowledge chunk has no matching document in the snapshot.', { retryable: true });
          }
          const chunkData = Object.fromEntries(Object.entries(chunk).filter(([field]) => field !== 'document_id'));
          const item = { ...chunkData, external_id: identity.externalId };
          const list = chunksByProvider.get(identity.provider) ?? [];
          list.push(item);
          chunksByProvider.set(identity.provider, list);
        }
      }
      const providerSnapshot: Record<string, unknown> = {};
      for (const provider of ['openalex', 'crossref', 'europepmc'] as const) {
        const source = sourceByProvider.get(provider);
        providerSnapshot[provider] = {
          status: source?.status ?? 'not_configured',
          source: source ? {
            status: source.status,
            last_checked_at: source.last_checked_at ?? null,
            last_success_at: source.last_success_at ?? null,
            next_check_at: source.next_check_at ?? null,
          } : null,
          documents: primaryDocuments.filter((item) => providerBySourceId.get(String(item.source_id)) === provider).map((item) => {
            const document = { ...item };
            delete document.id;
            delete document.source_id;
            return document;
          }),
          chunks: chunksByProvider.get(provider) ?? [],
        };
      }
      const snapshot = { version: 1, generatedAt: new Date().toISOString(), providers: providerSnapshot };
      if (new TextEncoder().encode(JSON.stringify(snapshot)).byteLength > 450 * 1024) {
        throw new AppError(413, 'KNOWLEDGE_SNAPSHOT_TOO_LARGE', 'Primary snapshot exceeds the safe replication payload size.', { retryable: false });
      }
      return { body: { ok: true, mode: 'snapshot', snapshot } };
    }
    const summary: Record<string, unknown> = { topic, inserted: 0, skipped: 0, deferred: 0, providers: {} };
    for (const provider of ['openalex', 'crossref', 'europepmc'] as const) {
      const source = sources.find((item) => item.provider === provider);
      if (!source) {
        (summary.providers as Record<string, unknown>)[provider] = { status: 'not_configured' };
        continue;
      }
      if (source.status === 'paused') {
        (summary.providers as Record<string, unknown>)[provider] = { status: 'paused' };
        continue;
      }
      const dueAt = source.next_check_at ? Date.parse(source.next_check_at) : 0;
      if (!forceRefresh && Number.isFinite(dueAt) && dueAt > Date.now()) {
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
      const providerTopic = provider === 'europepmc' ? `(${europePmcTopic}) AND (LICENSE:"cc by" OR LICENSE:"cc0")` : topic;
      let records: Array<{ externalId: string; doi: string | null; title: string; url: string; publishedAt: string | null; authors: string[]; abstract: string | null; licenseName: string | null; reusePolicy: 'abstract_allowed' | 'metadata_only'; metadata: Record<string, unknown> }> = [];
      try {
        if (provider === 'openalex') {
          const api = new URL('https://api.openalex.org/works');
          api.searchParams.set('search', topic);
          api.searchParams.set('per-page', '12');
          api.searchParams.set('select', 'id,doi,title,publication_date,authorships,primary_location,cited_by_count,open_access');
          const apiKey = optionalEnv('OPENALEX_API_KEY');
          if (!apiKey) throw new AppError(503, 'OPENALEX_API_KEY_MISSING', 'OpenAlex API key is not configured.', { retryable: false });
          const payload = await fetchPublic<{ results?: OpenAlexWork[] }>(api.toString(), deadlineAt, undefined, { authorization: `Bearer ${apiKey}` });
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
          api.searchParams.set('pageSize', '20');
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
          existingUrl.searchParams.set('external_id', 'in.(' + documents.map((item) => item.external_id).join(',') + ')');
          const existingResponse = await fetch(existingUrl, {
            headers: { apikey: key, authorization: 'Bearer ' + key },
            signal: AbortSignal.timeout(Math.min(3000, Math.max(700, deadlineAt - Date.now()))),
          });
          if (!existingResponse.ok) throw new Error('existing document lookup failed: ' + existingResponse.status);
          const existingRows = await existingResponse.json() as Array<{ external_id: string; abstract: string | null; license_name: string | null; reuse_policy: string | null }>;
          const existingById = new Map(existingRows.map((row) => [row.external_id, row]));
          for (let index = 0; index < documents.length; index++) {
            const document = documents[index]!;
            documents[index] = preserveLicensedAbstract(document, existingById.get(document.external_id));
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
          if (provider === 'europepmc') {
            const chunkSummary = await syncLicensedAbstractChunks(url, key, source.id, documents.map((item) => item.external_id), deadlineAt);
            log.info('knowledge.ingestion.licensed_chunks_synced', chunkSummary);
          }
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
      forceRefresh,
      skipped: summary.skipped,
      deferred: summary.deferred,
      providers: providerStatuses,
    });
    return { body: { ok: true, summary, note: 'Europe PMC abstracts are stored only for explicit CC0/CC BY licenses; full text remains disabled. Other providers remain metadata-only.' } };
  },
});
