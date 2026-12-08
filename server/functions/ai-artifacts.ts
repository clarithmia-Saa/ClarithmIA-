import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { renderArtifact, type ArtifactDocument } from '../lib/ai-artifact-renderers.ts';

const BUCKET = 'ai-artifacts';
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const FORMATS = {
  pdf: { mime: 'application/pdf', extension: 'pdf' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', extension: 'docx' },
  csv: { mime: 'text/csv', extension: 'csv' },
  png: { mime: 'image/png', extension: 'png' },
  html: { mime: 'text/html', extension: 'html' },
} as const;

type ArtifactFormat = keyof typeof FORMATS;
type ArtifactRow = {
  id: string; organization_id: string; created_by: string | null; title: string; summary: string | null;
  format: ArtifactFormat; mime_type: string; storage_path: string; file_size_bytes: number;
  content_sha256: string | null; source_module: 'chat' | 'reports'; conversation_id: string | null;
  report_snapshot: Record<string, unknown>; metadata: Record<string, unknown>;
  is_archived: boolean; archived_at: string | null; created_at: string; updated_at: string;
};

function config() {
  const url = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
  const key = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_URL.', { retryable: false });
  if (!key) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_SERVICE_ROLE_KEY.', { retryable: false });
  return { url, key };
}

function safeTitle(value: string): string {
  const title = Array.from(value.trim(), (character) => (character.codePointAt(0) ?? 0) < 0x20 ? '-' : character).join('').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').slice(0, 160);
  if (!title) throw badRequest('INVALID_ARTIFACT_TITLE', 'A non-empty artifact title is required.');
  return title;
}

function sanitizeSnapshot(value: Record<string, unknown>): Record<string, unknown> {
  const sensitiveKeyTokens = new Set(['email', 'phone', 'author', 'handle', 'contact', 'raw', 'comment', 'text', 'user', 'username', 'external', 'externalid', 'url', 'name']);
  let nodes = 0;
  const visit = (item: unknown, depth: number): unknown => {
    nodes += 1;
    if (nodes > 2500 || depth > 6) throw badRequest('INVALID_ARTIFACT_SNAPSHOT', 'Artifact snapshot is too complex.');
    if (item === null || typeof item === 'boolean' || typeof item === 'number') return item;
    if (typeof item === 'string') {
      return item.slice(0, 500)
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email redacted]')
        .replace(/https?:\/\/\S+/gi, '[link redacted]')
        .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[phone redacted]');
    }
    if (Array.isArray(item)) return item.slice(0, 500).map((entry) => visit(entry, depth + 1));
    if (typeof item === 'object') {
      const output: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(item as Record<string, unknown>).slice(0, 100)) {
        const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
        const keyTokens = normalizedKey.split(/[^a-z0-9]+/).filter(Boolean);
        if (keyTokens.some((token) => sensitiveKeyTokens.has(token))) continue;
        output[key.slice(0, 80)] = visit(entry, depth + 1);
      }
      return output;
    }
    return null;
  };
  return visit(value, 0) as Record<string, unknown>;
}

function isFormat(value: string): value is ArtifactFormat {
  return Object.prototype.hasOwnProperty.call(FORMATS, value);
}

async function upstreamJson<T>(response: Response, upstream: string): Promise<T> {
  const raw = await response.text();
  let parsed: unknown = null;
  try { parsed = raw ? JSON.parse(raw) : null; } catch { /* handled below */ }
  if (!response.ok) {
    const item = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
    const message = typeof item.message === 'string' ? item.message : typeof item.error === 'string' ? item.error : '';
    throw new AppError(response.status >= 500 ? 502 : response.status, 'ARTIFACT_STORAGE_ERROR',
      message ? upstream + ': ' + message.slice(0, 240) : upstream + ' rejected the request.',
      { retryable: response.status >= 500, details: { upstreamStatus: response.status } });
  }
  if (parsed === null) throw new AppError(502, 'ARTIFACT_STORAGE_INVALID_RESPONSE', upstream + ' returned an invalid response.', { retryable: true });
  return parsed as T;
}

async function supabaseFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, key } = config();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    return await fetch(url + path, {
      ...init,
      headers: {
        apikey: key,
        authorization: 'Bearer ' + key,
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) throw new AppError(504, 'ARTIFACT_STORAGE_TIMEOUT', 'Artifact storage timed out.', { retryable: true });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function contentDispositionFilename(title: string, extension: string, disposition: 'attachment' | 'inline' = 'attachment'): string {
  // CSV is a data-interchange format: preserve its tabular contents and carry the brand in the downloaded filename.
  const brandedTitle = extension === "csv" ? "ClarithmIA - " + title : title;
  const filename = brandedTitle.replace(/[\r\n"]/g, "_") + "." + extension;
  const fallback = filename.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_").replace(/[\\"]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) =>
    "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return disposition + "; filename=\"" + fallback + "\"; filename*=UTF-8''" + encoded;
}
function requireUserSession(req: Request) {
  return requireSourcesAuth(req).then((identity) => {
    if (identity.source !== 'supabase_token' || !identity.userId) {
      throw unauthorized('A Supabase user session is required for the artifact library.');
    }
    return identity;
  });
}

async function readMetadata(orgId: string, id: string, includeArchived = false): Promise<ArtifactRow> {
  const query = new URLSearchParams({
    select: '*',
    id: 'eq.' + id,
    organization_id: 'eq.' + orgId,
    limit: '1',
  });
  if (!includeArchived) query.set('is_archived', 'eq.false');
  const response = await supabaseFetch('/rest/v1/ai_artifacts?' + query.toString());
  const rows = await upstreamJson<ArtifactRow[]>(response, 'Supabase artifact metadata');
  const row = rows[0];
  if (!row) throw new AppError(404, 'ARTIFACT_NOT_FOUND', 'The requested file was not found in this workspace.', { retryable: false });
  return row;
}

export default createHandler({
  name: 'ai.artifacts',
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  auth: 'none',
  async handle({ req, url }) {

    const identity = await requireUserSession(req);

    // Tenant-scoped lazy retention sweep; no scheduled function required.
    const cutoff = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
    const expiredQuery = new URLSearchParams({
      select: 'id,storage_path',
      organization_id: 'eq.' + identity.orgId,
      is_archived: 'eq.true',
      archived_at: 'lt.' + cutoff,
      order: 'archived_at.asc',
      limit: '5',
    });
    const expiredResponse = await supabaseFetch('/rest/v1/ai_artifacts?' + expiredQuery.toString());
    const expiredRows = await upstreamJson<Array<{ id: string; storage_path: string }>>(expiredResponse, 'Supabase artifact retention');
    // Process a small bounded batch concurrently so retention cannot consume the
    // whole serverless execution window. Keep metadata if object removal fails.
    await Promise.all(expiredRows.map(async (expired) => {
      try {
        const objectPath = expired.storage_path.split('/').map(encodeURIComponent).join('/');
        const removed = await supabaseFetch('/storage/v1/object/' + BUCKET + '/' + objectPath, { method: 'DELETE' });
        if (!removed.ok && removed.status !== 404) return;
        const deleteQuery = new URLSearchParams({
          id: 'eq.' + expired.id,
          organization_id: 'eq.' + identity.orgId,
          is_archived: 'eq.true',
          archived_at: 'lt.' + cutoff,
        });
        const metadataDelete = await supabaseFetch('/rest/v1/ai_artifacts?' + deleteQuery.toString(), { method: 'DELETE' });
        if (!metadataDelete.ok) {
          await upstreamJson<unknown>(metadataDelete, 'Supabase expired artifact metadata deletion');
        }
      } catch {
        // Leave the row in place; a later library request safely retries it.
      }
    }));

    if (req.method === 'GET') {
      const id = url.searchParams.get('id');
      if (id) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
          throw badRequest('INVALID_ARTIFACT_ID', 'The artifact ID is invalid.');
        }
        const row = await readMetadata(identity.orgId, id, true);
        const objectPath = row.storage_path.split('/').map(encodeURIComponent).join('/');
        const response = await supabaseFetch('/storage/v1/object/' + BUCKET + '/' + objectPath);
        if (!response.ok) {
          throw new AppError(response.status === 404 ? 404 : 502, 'ARTIFACT_FILE_UNAVAILABLE',
            response.status === 404 ? 'The stored file is no longer available.' : 'The stored file could not be retrieved.',
            { retryable: response.status >= 500 });
        }
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength !== Number(row.file_size_bytes)) {
          throw new AppError(502, 'ARTIFACT_INTEGRITY_MISMATCH', 'The stored file failed its size integrity check.', { retryable: false });
        }
        if (row.content_sha256) {
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          const actualSha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
          if (actualSha256 !== row.content_sha256.toLowerCase()) {
            throw new AppError(502, 'ARTIFACT_INTEGRITY_MISMATCH', 'The stored file failed its SHA-256 integrity check.', { retryable: false });
          }
        }
        return new Response(bytes, {
          status: 200,
          headers: {
            'content-type': row.mime_type,
            'content-length': String(bytes.byteLength),
            'content-disposition': contentDispositionFilename(row.title, FORMATS[row.format].extension,
              url.searchParams.get('preview') === 'true' && ['pdf', 'html', 'png', 'csv'].includes(row.format) ? 'inline' : 'attachment'),
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            ...(url.searchParams.get('preview') === 'true' && row.format === 'html' ? { 'content-security-policy': "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; sandbox" } : {}),
            'x-artifact-id': row.id,
            'x-artifact-sha256': row.content_sha256 ?? '',
          },
        });
      }

      const limitRaw = Number(url.searchParams.get('limit') ?? 50);
      const limit = Number.isInteger(limitRaw) ? Math.min(100, Math.max(1, limitRaw)) : 50;
      const offsetRaw = Number(url.searchParams.get('offset') ?? 0);
      if (!Number.isSafeInteger(offsetRaw) || offsetRaw < 0 || offsetRaw > 1_000_000) {
        throw badRequest('INVALID_ARTIFACT_OFFSET', 'Artifact pagination offset is invalid.');
      }
      const query = new URLSearchParams({
        select: 'id,title,summary,format,mime_type,file_size_bytes,content_sha256,source_module,conversation_id,metadata,created_at,updated_at,archived_at',
        organization_id: 'eq.' + identity.orgId,
        is_archived: url.searchParams.get('archived') === 'true' ? 'eq.true' : 'eq.false',
        order: url.searchParams.get('archived') === 'true' ? 'archived_at.desc' : 'created_at.desc',
        limit: String(limit + 1),
        offset: String(offsetRaw),
      });
      const format = url.searchParams.get('format');
      if (format) {
        if (!isFormat(format)) throw badRequest('INVALID_ARTIFACT_FORMAT', 'The requested format is not supported.');
        query.set('format', 'eq.' + format);
      }
      const response = await supabaseFetch('/rest/v1/ai_artifacts?' + query.toString());
      const rows = await upstreamJson<Array<Record<string, unknown>>>(response, 'Supabase artifact library');
      const hasMore = rows.length > limit;
      const artifacts = hasMore ? rows.slice(0, limit) : rows;
      return { body: { artifacts, count: artifacts.length, hasMore, nextOffset: hasMore ? offsetRaw + artifacts.length : null } };
    }

    if (req.method === 'POST') {
      if (identity.role === 'viewer') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Viewer role cannot create or upload files.', { retryable: false });
      const format = url.searchParams.get('format') ?? '';
      if (!isFormat(format)) throw badRequest('INVALID_ARTIFACT_FORMAT', 'A supported format is required.');
      const spec = FORMATS[format];
      const contentType = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const isRenderRequest = contentType === 'application/json';
      let renderInput: Record<string, unknown> = {};
      let bytes: Uint8Array;
      if (isRenderRequest) {
        if (format !== 'csv' && format !== 'xlsx' && format !== 'pdf' && format !== 'pptx') {
          throw badRequest('UNSUPPORTED_RENDER_FORMAT', 'This format does not have a renderer yet.');
        }
        const raw = await req.text();
        if (raw.length > 1_000_000) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Render input cannot exceed 1 MiB.', { retryable: false });
        try {
          const parsed: unknown = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
          renderInput = parsed as Record<string, unknown>;
        } catch { throw badRequest('INVALID_RENDER_INPUT', 'Render input must be a JSON object.'); }
        const document = renderInput.document;
        if (!document || typeof document !== 'object' || Array.isArray(document)) {
          throw badRequest('INVALID_RENDER_DOCUMENT', 'A structured document is required.');
        }
        try {
          bytes = renderArtifact(format as 'csv' | 'xlsx' | 'pdf' | 'pptx', { ...(document as ArtifactDocument), locale: renderInput.locale === 'en-US' || renderInput.locale === 'en-GB' || renderInput.locale === 'pt-BR' ? renderInput.locale : 'pt-BR', sourceModule: renderInput.source === 'reports' ? 'reports' : 'chat', title: typeof renderInput.title === 'string' ? renderInput.title : (document as ArtifactDocument).title, summary: typeof renderInput.summary === 'string' ? renderInput.summary : (document as ArtifactDocument).summary, generatedAt: new Date().toISOString() });
        } catch (error) {
          throw badRequest('INVALID_RENDER_DOCUMENT', error instanceof Error ? error.message : 'Document could not be rendered.');
        }
      } else {
        if (contentType !== spec.mime) throw new AppError(415, 'ARTIFACT_MIME_MISMATCH', 'The Content-Type does not match the selected file format.', { retryable: false });
        const declaredLength = Number(req.headers.get('content-length'));
        if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_BYTES) {
          throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Artifact files cannot exceed 8 MiB.', { retryable: false });
        }
        bytes = new Uint8Array(await req.arrayBuffer());
      }
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) {
        throw new AppError(bytes.byteLength > MAX_FILE_BYTES ? 413 : 400, 'INVALID_ARTIFACT_SIZE',
          bytes.byteLength > MAX_FILE_BYTES ? 'Artifact files cannot exceed 8 MiB.' : 'The artifact file is empty.',
          { retryable: false });
      }
      if (format === 'pdf' && (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-')) {
        throw badRequest('INVALID_ARTIFACT_CONTENT', 'The uploaded content is not a valid PDF file.');
      }
      if (format === 'png' && !(bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)) {
        throw badRequest('INVALID_ARTIFACT_CONTENT', 'The uploaded content is not a valid PNG file.');
      }

      const title = safeTitle((isRenderRequest && typeof renderInput.title === 'string' ? renderInput.title : url.searchParams.get('title')) ?? '');
      const summary = (isRenderRequest && typeof renderInput.summary === 'string' ? renderInput.summary : url.searchParams.get('summary') ?? '').trim().slice(0, 1000) || null;
      const sourceModule = (isRenderRequest && typeof renderInput.source === 'string' ? renderInput.source : url.searchParams.get('source')) ?? '';
      if (sourceModule !== 'chat' && sourceModule !== 'reports') throw badRequest('INVALID_ARTIFACT_SOURCE', 'Source must be chat or reports.');
      const conversationId = (isRenderRequest && typeof renderInput.conversationId === 'string' ? renderInput.conversationId : url.searchParams.get('conversationId'))?.trim().slice(0, 120) || null;
      const snapshotRaw = isRenderRequest && renderInput.snapshot && typeof renderInput.snapshot === 'object'
        ? JSON.stringify(renderInput.snapshot) : url.searchParams.get('snapshot');
      let snapshot: Record<string, unknown> = {};
      if (snapshotRaw) {
        if (snapshotRaw.length > 12_000) throw badRequest('INVALID_ARTIFACT_SNAPSHOT', 'Artifact snapshot metadata is too large.');
        try {
          const parsed: unknown = JSON.parse(snapshotRaw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not-object');
          snapshot = sanitizeSnapshot(parsed as Record<string, unknown>);
          if (JSON.stringify(snapshot).length > 12_000) throw new Error('snapshot-too-large');
        } catch { throw badRequest('INVALID_ARTIFACT_SNAPSHOT', 'Artifact snapshot must be a JSON object.'); }
      }
      const id = crypto.randomUUID();
      const storagePath = identity.orgId + '/' + id + '.' + spec.extension;
      const bodyBytes = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(bodyBytes).set(bytes);
      const digest = await crypto.subtle.digest('SHA-256', bodyBytes);
      const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      const uploadResponse = await supabaseFetch('/storage/v1/object/' + BUCKET + '/' + storagePath.split('/').map(encodeURIComponent).join('/'), {
        method: 'POST',
        headers: { 'content-type': spec.mime, 'x-upsert': 'false' },
        body: bodyBytes,
      });
      await upstreamJson<unknown>(uploadResponse, 'Supabase Storage upload');

      const row = {
        id, organization_id: identity.orgId, created_by: identity.userId, title, summary,
        format, mime_type: spec.mime, storage_path: storagePath, file_size_bytes: bytes.byteLength,
        content_sha256: sha256, source_module: sourceModule, conversation_id: conversationId,
        report_snapshot: snapshot, metadata: {
          editorialProfile: sourceModule === 'reports' ? 'reports_analytics' : 'chat_contextual',
          locale: isRenderRequest && (renderInput.locale === 'en-US' || renderInput.locale === 'en-GB' || renderInput.locale === 'pt-BR') ? renderInput.locale : 'pt-BR',
          rendererVersion: 2,
          contentPurpose: sourceModule === 'reports' ? 'aggregated_analytics' : 'contextual_ai_response',
        },
      };
      const insertResponse = await supabaseFetch('/rest/v1/ai_artifacts?select=id,title,summary,format,mime_type,file_size_bytes,content_sha256,source_module,conversation_id,created_at,updated_at', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=representation' },
        body: JSON.stringify(row),
      });
      let inserted: Array<Record<string, unknown>>;
      try {
        inserted = await upstreamJson<Array<Record<string, unknown>>>(insertResponse, 'Supabase artifact metadata');
      } catch (error) {
        // Compensate the object upload if metadata persistence fails.
        await supabaseFetch('/storage/v1/object/' + BUCKET + '/' + storagePath.split('/').map(encodeURIComponent).join('/'), { method: 'DELETE' }).catch(() => undefined);
        throw error;
      }
      return { status: 201, body: { artifact: inserted[0] ?? { id, title, format, file_size_bytes: bytes.byteLength, content_sha256: sha256 } } };
    }

    if (identity.role === 'viewer') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Viewer role cannot modify files.', { retryable: false });
    const id = url.searchParams.get('id') ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw badRequest('INVALID_ARTIFACT_ID', 'A valid artifact ID is required.');
    }

    const row = await readMetadata(identity.orgId, id, true);
    if (req.method === 'DELETE') {
      const objectPath = row.storage_path.split('/').map(encodeURIComponent).join('/');
      const storageDelete = await supabaseFetch('/storage/v1/object/' + BUCKET + '/' + objectPath, { method: 'DELETE' });
      if (!storageDelete.ok && storageDelete.status !== 404) {
        await upstreamJson<unknown>(storageDelete, 'Supabase artifact deletion');
      }
      const deleteQuery = new URLSearchParams({ id: 'eq.' + id, organization_id: 'eq.' + identity.orgId });
      const metadataDelete = await supabaseFetch('/rest/v1/ai_artifacts?' + deleteQuery.toString(), { method: 'DELETE' });
      if (!metadataDelete.ok) await upstreamJson<unknown>(metadataDelete, 'Supabase artifact metadata deletion');
      return { body: { deleted: true, id } };
    }
    let action = 'archive';
    if (req.headers.get('content-type')?.includes('application/json')) {
      const raw = await req.text();
      if (raw.length > 2000) throw badRequest('INVALID_ARTIFACT_ACTION', 'Invalid artifact action.');
      try {
        const payload = JSON.parse(raw) as { action?: unknown };
        if (typeof payload.action === 'string') action = payload.action;
      } catch { throw badRequest('INVALID_ARTIFACT_ACTION', 'Artifact action must be valid JSON.'); }
    }
    if (action !== 'archive' && action !== 'restore') throw badRequest('INVALID_ARTIFACT_ACTION', 'Unsupported artifact action.');
    if (action === 'archive' && row.is_archived) throw new AppError(409, 'ARTIFACT_ALREADY_ARCHIVED', 'The file is already archived.', { retryable: false });
    if (action === 'restore' && !row.is_archived) throw new AppError(409, 'ARTIFACT_NOT_ARCHIVED', 'The file is not archived.', { retryable: false });
    const patchQuery = new URLSearchParams({ id: 'eq.' + id, organization_id: 'eq.' + identity.orgId });
    const patchResponse = await supabaseFetch('/rest/v1/ai_artifacts?' + patchQuery.toString(), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify(action === 'restore'
        ? { is_archived: false, archived_at: null, updated_at: new Date().toISOString() }
        : { is_archived: true, archived_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
    });
    if (!patchResponse.ok) await upstreamJson<unknown>(patchResponse, 'Supabase artifact ' + action);
    // Restore clears archived_at, stopping the 60-day retention countdown.
    return { body: action === 'restore' ? { restored: true, id } : { archived: true, id } };
  },
});
