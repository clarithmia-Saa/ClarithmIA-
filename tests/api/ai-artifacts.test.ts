import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import artifacts from '../../server/functions/ai-artifacts.ts';
import { BASE_ENV, jsonResponse, mockFetch, setEnv } from './helpers.ts';

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';
const ORG_A = '123e4567-e89b-42d3-a456-426614174001';
const ORG_B = '123e4567-e89b-42d3-a456-426614174002';
const TOKEN = 'header.payload.signature';
let restoreEnv: () => void = () => {};
let restoreFetch: () => void = () => {};

beforeEach(() => {
  restoreEnv = setEnv({ ...BASE_ENV, SUPABASE_URL: 'https://mock.supabase.co', SUPABASE_ANON_KEY: 'public-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'server-only-service-key' });
});
afterEach(() => { restoreEnv(); restoreFetch(); restoreFetch = () => {}; });

function mockBackend(role = 'admin', allowedOrg = ORG_A) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: BodyInit | null }> = [];
  let storedBytes = new Uint8Array();
  let metadata: Record<string, unknown> | null = null;
  const mock = mockFetch((url, init) => {
    const method = init.method ?? 'GET';
    calls.push({ url: url.href, method, headers: Object.fromEntries(new Headers(init.headers).entries()), body: init.body });
    if (url.pathname === '/auth/v1/user') return jsonResponse({ id: USER_ID });
    if (url.pathname === '/rest/v1/organization_members') {
      const requestedOrg = url.searchParams.get('organization_id')?.replace(/^eq\./, '');
      return jsonResponse(requestedOrg === allowedOrg ? [{ organization_id: allowedOrg, role }] : []);
    }
    if (url.pathname.startsWith('/storage/v1/object/ai-artifacts/' + ORG_A + '/')) {
      if (method === 'POST') { storedBytes = new Uint8Array(init.body as ArrayBuffer); return jsonResponse({ Key: 'uploaded' }); }
      if (method === 'GET') return new Response(storedBytes, { status: 200, headers: { 'content-type': 'application/pdf' } });
      if (method === 'DELETE') { storedBytes = new Uint8Array(); return jsonResponse({}); }
    }
    if (url.pathname === '/rest/v1/ai_artifacts' && method === 'POST') {
      const parsedMetadata = JSON.parse(String(init.body)) as Record<string, unknown>;
      metadata = parsedMetadata;
      return jsonResponse([{
        id: parsedMetadata.id, title: parsedMetadata.title, summary: parsedMetadata.summary, format: parsedMetadata.format,
        mime_type: parsedMetadata.mime_type, file_size_bytes: parsedMetadata.file_size_bytes,
        content_sha256: parsedMetadata.content_sha256, source_module: parsedMetadata.source_module,
        conversation_id: parsedMetadata.conversation_id, created_at: '2026-11-27T00:00:00Z', updated_at: '2026-11-27T00:00:00Z',
      }]);
    }
    if (url.pathname === '/rest/v1/ai_artifacts' && method === 'GET') {
      if (url.searchParams.get('id')) return jsonResponse(metadata ? [metadata] : []);
      return jsonResponse(metadata ? [{ id: metadata.id, title: metadata.title, format: metadata.format }] : []);
    }
    if (url.pathname === '/rest/v1/ai_artifacts' && method === 'PATCH') {
      if (metadata) Object.assign(metadata, JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse({});
    }
    if (url.pathname === '/rest/v1/ai_artifacts' && method === 'DELETE') { metadata = null; return jsonResponse({}); }
    return jsonResponse({ message: 'unexpected request' }, 404);
  });
  restoreFetch = mock.restore;
  return { calls, getMetadata: () => metadata, getStoredBytes: () => storedBytes, corruptStoredBytes: (length: number) => { storedBytes = new Uint8Array(length).fill(0x41); } };
}

function request(method: string, path = '', body?: BodyInit, extra: Record<string, string> = {}, org = ORG_A) {
  return new Request('https://app.test/api/ai/artifacts' + path, {
    method,
    headers: { authorization: 'Bearer ' + TOKEN, 'x-organization-id': org, ...extra },
    ...(body !== undefined ? { body } : {}),
  });
}

describe('AI Studio artifact service', () => {
  it('stores a valid PDF privately and persists tenant-scoped metadata with a SHA-256 digest', async () => {
    const backend = mockBackend();
    const bytes = new TextEncoder().encode('%PDF-1.7 test artifact');
    const response = await artifacts(request('POST', '?format=pdf&title=Weekly%20Report&source=chat', bytes, { 'content-type': 'application/pdf' }));
    assert.equal(response.status, 201);
    const body = await response.json() as any;
    assert.equal(body.ok, true);
    assert.equal(body.artifact.title, 'Weekly Report');
    assert.equal(body.artifact.format, 'pdf');
    assert.equal(backend.getMetadata()?.organization_id, ORG_A);
    assert.equal(backend.getMetadata()?.storage_path, ORG_A + '/' + body.artifact.id + '.pdf');
    assert.match(String(backend.getMetadata()?.content_sha256), /^[a-f0-9]{64}$/);
    assert.ok(backend.calls.some((call) => call.url.includes('/storage/v1/object/ai-artifacts/') && call.method === 'POST'));
    assert.ok(backend.calls.some((call) => call.url.includes('/rest/v1/ai_artifacts') && call.method === 'POST'));
    assert.ok(backend.calls.every((call) => call.headers.authorization !== 'Bearer public-anon-key'));

    const download = await artifacts(request('GET', '?id=' + body.artifact.id));
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'application/pdf');
    assert.equal(download.headers.get('x-artifact-sha256'), backend.getMetadata()?.content_sha256);
    assert.equal(new TextDecoder().decode(await download.arrayBuffer()), '%PDF-1.7 test artifact');
  });

  it('renders and stores XLSX and PDF from structured JSON input', async () => {
    const backend = mockBackend();
    const document = {
      title: 'Resumo semanal',
      columns: [{ key: 'channel', label: 'Canal' }, { key: 'count', label: 'Quantidade' }],
      rows: [{ channel: 'Instagram', count: 12 }],
    };
    const xlsx = await artifacts(new Request('https://app.test/api/ai/artifacts?format=xlsx', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + TOKEN, 'x-organization-id': ORG_A, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Resumo XLSX', source: 'reports', document }),
    }));
    assert.equal(xlsx.status, 201);
    assert.equal(backend.getMetadata()?.format, 'xlsx');
    assert.equal(backend.getStoredBytes()[0], 0x50);
    assert.equal(backend.getStoredBytes()[1], 0x4b);

    const pdf = await artifacts(new Request('https://app.test/api/ai/artifacts?format=pdf', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + TOKEN, 'x-organization-id': ORG_A, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Resumo PDF', source: 'reports', document }),
    }));
    assert.equal(pdf.status, 201);
    assert.equal(backend.getMetadata()?.format, 'pdf');
    assert.equal(new TextDecoder().decode(backend.getStoredBytes().slice(0, 5)), '%PDF-');
  });

  it('renders CSV with UTF-8 BOM, stable delimiters, escaping and formula-injection protection', async () => {
    const backend = mockBackend();
    const document = {
      columns: [{ key: 'channel', label: 'Canal' }, { key: 'comment', label: 'Comentário' }, { key: 'value', label: 'Valor' }],
      delimiter: ';' as const,
      rows: [
        { channel: 'Instagram', comment: 'Texto; com separador', value: '=1+1' },
        { channel: 'YouTube', comment: 'Disse "ótimo"', value: 12 },
      ],
    };
    const response = await artifacts(request('POST', '?format=csv&title=Resumo%20CSV&source=reports',
      JSON.stringify({ title: 'Resumo CSV', source: 'reports', document }), { 'content-type': 'application/json' }));
    assert.equal(response.status, 201);
    assert.equal(backend.getMetadata()?.format, 'csv');
    const uploaded = await response.json() as any;
    const download = await artifacts(request('GET', '?id=' + uploaded.artifact.id));
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition') ?? '', /filename="ClarithmIA - Resumo CSV\.csv"/);
    const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(backend.getStoredBytes());
    assert.ok(csv.startsWith('\uFEFFCanal;Comentário;Valor\r\n'));
    assert.ok(csv.includes('"Texto; com separador"'));
    assert.ok(csv.includes('"Disse ""ótimo"""'));
    assert.ok(csv.includes(";'=1+1"));
    assert.ok(csv.endsWith('\r\n'));
  });

  it('rejects a stored file whose SHA-256 no longer matches its metadata', async () => {
    const backend = mockBackend();
    const bytes = new TextEncoder().encode('%PDF-1.7 original artifact');
    const upload = await artifacts(request('POST', '?format=pdf&title=Integrity&source=chat', bytes, { 'content-type': 'application/pdf' }));
    assert.equal(upload.status, 201);
    const body = await upload.json() as any;
    backend.corruptStoredBytes(bytes.length);
    const download = await artifacts(request('GET', '?id=' + body.artifact.id));
    assert.equal(download.status, 502);
    const error = await download.json() as any;
    assert.equal(error.error.code, 'ARTIFACT_INTEGRITY_MISMATCH');
  });

  it('removes camelCase identity and contact fields from artifact snapshots', async () => {
    const backend = mockBackend();
    const snapshot = {
      authorName: 'Jane Example',
      userId: USER_ID,
      externalId: 'source-123',
      displayName: 'Jane',
      emailAddress: 'jane@example.com',
      sentiment: 'positive',
      safe_metric: 12,
    };
    const response = await artifacts(request('POST', '?format=pdf&title=Snapshot&source=reports&snapshot=' + encodeURIComponent(JSON.stringify(snapshot)),
      new TextEncoder().encode('%PDF-1.7 snapshot'), { 'content-type': 'application/pdf' }));
    assert.equal(response.status, 201);
    assert.deepEqual(backend.getMetadata()?.report_snapshot, { sentiment: 'positive', safe_metric: 12 });
  });

  it('rejects cross-tenant access before touching Storage or artifact rows', async () => {
    const backend = mockBackend('admin', ORG_A);
    const response = await artifacts(request('GET', '', undefined, {}, ORG_B));
    assert.equal(response.status, 403);
    assert.equal(backend.calls.some((call) => call.url.includes('/storage/v1/')), false);
    assert.equal(backend.calls.some((call) => call.url.includes('/rest/v1/ai_artifacts')), false);
  });

  it('blocks viewers from creating files', async () => {
    const backend = mockBackend('viewer');
    const response = await artifacts(request('POST', '?format=pdf&title=Nope&source=chat',
      new TextEncoder().encode('%PDF-1.7 test'), { 'content-type': 'application/pdf' }));
    assert.equal(response.status, 403);
    assert.equal(backend.calls.some((call) => call.url.includes('/storage/v1/')), false);
  });

  it('rejects a mismatched MIME type and malformed PDF before upload', async () => {
    const backend = mockBackend();
    const response = await artifacts(request('POST', '?format=pdf&title=Nope&source=chat',
      new TextEncoder().encode('not a PDF'), { 'content-type': 'text/plain' }));
    assert.equal(response.status, 415);
    assert.equal(backend.calls.some((call) => call.url.includes('/storage/v1/')), false);
  });

  it('lists only artifacts scoped to the authenticated organization', async () => {
    const backend = mockBackend();
    const response = await artifacts(request('GET'));
    assert.equal(response.status, 200);
    const call = backend.calls.find((item) => item.url.includes('/rest/v1/ai_artifacts?') && new URL(item.url).searchParams.get('is_archived') === 'eq.false');
    assert.ok(call);
    assert.ok(call.url.includes('organization_id=eq.' + ORG_A));
    assert.ok(call.url.includes('is_archived=eq.false'));
  });

  it('supports bounded offset pagination while keeping the organization filter', async () => {
    const backend = mockBackend();
    const response = await artifacts(request('GET', '?limit=25&offset=50'));
    assert.equal(response.status, 200);
    const body = await response.json() as any;
    assert.equal(body.hasMore, false);
    assert.equal(body.nextOffset, null);
    const call = backend.calls.find((item) => item.url.includes('/rest/v1/ai_artifacts?') && new URL(item.url).searchParams.get('is_archived') === 'eq.false');
    assert.ok(call);
    const query = new URL(call.url).searchParams;
    assert.equal(query.get('limit'), '26');
    assert.equal(query.get('offset'), '50');
    assert.equal(query.get('organization_id'), 'eq.' + ORG_A);
  });
  it('archives, restores and permanently deletes stored artifacts within the authorized organization', async () => {
    const backend = mockBackend();
    const upload = await artifacts(request('POST', '?format=pdf&title=Lifecycle&source=reports',
      new TextEncoder().encode('%PDF-1.7 lifecycle'), { 'content-type': 'application/pdf' }));
    assert.equal(upload.status, 201);
    const uploaded = await upload.json() as any;
    const id = uploaded.artifact.id;

    const archive = await artifacts(request('PATCH', '?id=' + id, JSON.stringify({ action: 'archive' }), { 'content-type': 'application/json' }));
    assert.equal(archive.status, 200);
    const archived = await archive.json() as any;
    assert.deepEqual({ ok: archived.ok, archived: archived.archived, id: archived.id }, { ok: true, archived: true, id });
    assert.equal(backend.getMetadata()?.is_archived, true);
    assert.equal(typeof backend.getMetadata()?.archived_at, 'string');

    const restore = await artifacts(request('PATCH', '?id=' + id, JSON.stringify({ action: 'restore' }), { 'content-type': 'application/json' }));
    assert.equal(restore.status, 200);
    const restored = await restore.json() as any;
    assert.deepEqual({ ok: restored.ok, restored: restored.restored, id: restored.id }, { ok: true, restored: true, id });
    assert.equal(backend.getMetadata()?.is_archived, false);
    assert.equal(backend.getMetadata()?.archived_at, null);

    const deletion = await artifacts(request('DELETE', '?id=' + id));
    assert.equal(deletion.status, 200);
    const deleted = await deletion.json() as any;
    assert.deepEqual({ ok: deleted.ok, deleted: deleted.deleted, id: deleted.id }, { ok: true, deleted: true, id });
    assert.equal(backend.getMetadata(), null);
    assert.ok(backend.calls.some((call) => call.method === 'DELETE' && call.url.includes('/storage/v1/object/ai-artifacts/' + ORG_A + '/' + id + '.pdf')));
    assert.ok(backend.calls.some((call) => call.method === 'DELETE' && call.url.includes('/rest/v1/ai_artifacts?') && call.url.includes('organization_id=eq.' + ORG_A)));
  });

  it('requires a real Supabase session rather than an internal connector key', async () => {
    const response = await artifacts(new Request('https://app.test/api/ai/artifacts', {
      headers: { 'x-api-key': 'internal-test-key-123456', 'x-organization-id': ORG_A },
    }));
    assert.equal(response.status, 401);
  });
});
