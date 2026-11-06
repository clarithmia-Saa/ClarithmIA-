import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

type VercelRequest = IncomingMessage & { body?: unknown };
type ApiError = { ok: false; error: { code: string; message: string; retryable: boolean; requestId: string } };
type OrganizationRow = {
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  membership_role: 'admin' | 'editor' | 'viewer';
  created: boolean;
};

const MAX_BODY_BYTES = 16 * 1024;
const REQUEST_DEADLINE_MS = 8_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;

function send(res: ServerResponse, status: number, payload: Record<string, unknown> | ApiError, requestId: string): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-request-id', requestId);
  res.end(JSON.stringify(payload));
}

function fail(res: ServerResponse, status: number, code: string, message: string, requestId: string, retryable = false): void {
  send(res, status, { ok: false, error: { code, message, retryable, requestId } }, requestId);
}

class BodyTooLargeError extends Error {}
class InvalidBodyError extends Error {}

async function readBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' || req.body instanceof Uint8Array
      ? req.body
      : JSON.stringify(req.body);
    const size = typeof raw === 'string' ? new TextEncoder().encode(raw).byteLength : raw.byteLength;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    try {
      if (typeof req.body === 'string') return JSON.parse(req.body);
      if (req.body instanceof Uint8Array) return JSON.parse(new TextDecoder().decode(req.body));
      return req.body;
    } catch {
      throw new InvalidBodyError();
    }
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    size += bytes.byteLength;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(bytes);
  }
  if (!size) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new InvalidBodyError();
  }
}

async function readJsonWithDeadline<T = unknown>(response: Response, deadlineAt: number): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) throw new DOMException('Request deadline exceeded', 'TimeoutError');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      response.json() as Promise<T>,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new DOMException('Upstream response timed out', 'TimeoutError')), remaining);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchWithDeadline(url: URL, init: RequestInit, deadlineAt: number): Promise<Response> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) throw new DOMException('Request deadline exceeded', 'TimeoutError');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(remaining, 6_000));
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new DOMException('Upstream request timed out', 'TimeoutError');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function logFailure(requestId: string, stage: string, error: unknown): void {
  const name = error instanceof Error ? error.name : 'UnknownError';
  // Never log bearer tokens, request bodies, or upstream response bodies.
  console.error(JSON.stringify({ event: 'organization.provisioning.failure', requestId, stage, errorName: name }));
}

function mapRpcError(code: string, constraint: string, requestId: string, res: ServerResponse): boolean {
  if (code === '23505' && /slug/i.test(constraint)) {
    fail(res, 409, 'ORGANIZATION_SLUG_TAKEN', 'This organization slug is already in use. Choose another slug.', requestId);
    return true;
  }
  const mappings: Record<string, { status: number; code: string; message: string }> = {
    '23505': { status: 409, code: 'RESOURCE_CONFLICT', message: 'The request conflicts with an existing resource.' },
    '23503': { status: 409, code: 'RESOURCE_CONFLICT', message: 'The request conflicts with an existing relationship.' },
    '21000': { status: 409, code: 'ORGANIZATION_STATE_CONFLICT', message: 'This account has an organization state that requires attention.' },
    '22023': { status: 400, code: 'INVALID_ARGUMENT', message: 'The organization details are invalid.' },
    '22P02': { status: 400, code: 'INVALID_ARGUMENT', message: 'The organization details are invalid.' },
    '28000': { status: 401, code: 'UPSTREAM_AUTH_FAILED', message: 'Authentication is required for this operation.' },
    '42501': { status: 403, code: 'UPSTREAM_FORBIDDEN', message: 'The operation is not permitted.' },
  };
  const mapped = mappings[code];
  if (mapped) {
    fail(res, mapped.status, mapped.code, mapped.message, requestId, false);
    return true;
  }
  return false;
}

/**
 * Vercel endpoint for organization provisioning.
 * Uses only the public anon key and the caller's access token; never service_role.
 */
export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  const requestId = randomUUID();
  const deadlineAt = Date.now() + REQUEST_DEADLINE_MS;

  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST.', requestId);
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !anonKey) {
    fail(res, 500, 'CONFIG_MISSING', 'Server configuration is incomplete.', requestId);
    return;
  }

  let supabaseOrigin: URL;
  try {
    supabaseOrigin = new URL(supabaseUrl);
    if ((supabaseOrigin.protocol !== 'https:' && !(supabaseOrigin.protocol === 'http:' && supabaseOrigin.hostname === 'localhost')) ||
        supabaseOrigin.username || supabaseOrigin.password || supabaseOrigin.pathname !== '/' ||
        supabaseOrigin.search || supabaseOrigin.hash) throw new Error('Invalid Supabase URL');
  } catch {
    fail(res, 500, 'CONFIG_INVALID', 'Server configuration is invalid.', requestId);
    return;
  }

  const authHeader = req.headers.authorization || '';
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const accessToken = tokenMatch?.[1]?.trim();
  if (!accessToken || accessToken.length > 8192) {
    fail(res, 401, 'UNAUTHORIZED', 'A valid Supabase access token is required.', requestId);
    return;
  }

  let authResponse: Response;
  try {
    authResponse = await fetchWithDeadline(new URL('/auth/v1/user', supabaseOrigin), {
      headers: { apikey: anonKey, authorization: 'Bearer ' + accessToken, accept: 'application/json' },
    }, deadlineAt);
  } catch (error) {
    logFailure(requestId, 'auth', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    fail(res, timedOut ? 504 : 503, timedOut ? 'AUTH_PROVIDER_TIMEOUT' : 'AUTH_PROVIDER_UNAVAILABLE',
      timedOut ? 'Authentication provider timed out. Try again.' : 'Authentication provider is unavailable. Try again.',
      requestId, true);
    return;
  }

  if (authResponse.status === 401 || authResponse.status === 403) {
    fail(res, 401, 'UNAUTHORIZED', 'Invalid or expired Supabase access token.', requestId);
    return;
  }
  if (!authResponse.ok) {
    logFailure(requestId, 'auth_http_' + authResponse.status, new Error('Auth upstream status'));
    fail(res, 503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication provider is unavailable. Try again.', requestId, true);
    return;
  }

  let user: { id?: unknown };
  try {
    user = await readJsonWithDeadline<{ id?: unknown }>(authResponse, deadlineAt);
  } catch (error) {
    logFailure(requestId, 'auth_response_json', error);
    fail(res, 502, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid response.', requestId, true);
    return;
  }
  if (!user || typeof user.id !== 'string' || !UUID_RE.test(user.id)) {
    fail(res, 502, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid response.', requestId, true);
    return;
  }

  let input: unknown;
  try {
    input = await readBody(req);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      fail(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 16 KB limit.', requestId);
    } else {
      fail(res, 400, 'INVALID_JSON', 'Request body must be valid JSON.', requestId);
    }
    return;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail(res, 400, 'INVALID_ORGANIZATION', 'Request body must be a JSON object.', requestId);
    return;
  }

  const data = input as Record<string, unknown>;
  if (typeof data.name !== 'string' || typeof data.slug !== 'string') {
    fail(res, 400, 'INVALID_ORGANIZATION', 'Organization name and slug are required.', requestId);
    return;
  }
  const name = data.name.trim();
  const slug = data.slug.trim().toLowerCase();
  if (name.length < 2 || name.length > 80) {
    fail(res, 400, 'INVALID_ORGANIZATION_NAME', 'Organization name must contain 2 to 80 characters.', requestId);
    return;
  }
  if (!SLUG_RE.test(slug)) {
    fail(res, 400, 'INVALID_ORGANIZATION_SLUG', 'Organization slug is invalid.', requestId);
    return;
  }

  let rpcResponse: Response;
  try {
    rpcResponse = await fetchWithDeadline(new URL('/rest/v1/rpc/provision_organization', supabaseOrigin), {
      method: 'POST',
      headers: {
        apikey: anonKey,
        authorization: 'Bearer ' + accessToken,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ p_name: name, p_slug: slug }),
    }, deadlineAt);
  } catch (error) {
    logFailure(requestId, 'provisioning', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    fail(res, timedOut ? 504 : 503, timedOut ? 'PROVISIONING_TIMEOUT' : 'PROVISIONING_UNAVAILABLE',
      timedOut ? 'Organization provisioning timed out. Try again.' : 'Organization provisioning is temporarily unavailable.',
      requestId, true);
    return;
  }

  let rpcData: unknown;
  try {
    rpcData = await readJsonWithDeadline(rpcResponse, deadlineAt);
  } catch (error) {
    logFailure(requestId, 'rpc_response_json', error);
    fail(res, 502, 'INVALID_PROVISIONING_RESPONSE', 'Organization provisioning returned an invalid response.', requestId, true);
    return;
  }

  if (!rpcResponse.ok) {
    const upstream = rpcData && typeof rpcData === 'object' ? rpcData as Record<string, unknown> : {};
    const code = typeof upstream.code === 'string' ? upstream.code : '';
    const constraint = typeof upstream.constraint === 'string' ? upstream.constraint : '';
    if (!mapRpcError(code, constraint, requestId, res)) {
      logFailure(requestId, 'rpc_error_' + (code || rpcResponse.status), new Error('RPC upstream error'));
      fail(res, 502, 'PROVISIONING_FAILED', 'Organization provisioning could not be completed. Try again.', requestId, true);
    }
    return;
  }

  const rows = Array.isArray(rpcData) ? rpcData : [];
  const row = rows[0] as Partial<OrganizationRow> | undefined;
  if (!row || typeof row.organization_id !== 'string' || !UUID_RE.test(row.organization_id) ||
      typeof row.organization_name !== 'string' || row.organization_name.length < 2 || row.organization_name.length > 80 ||
      typeof row.organization_slug !== 'string' || !SLUG_RE.test(row.organization_slug) ||
      !['admin', 'editor', 'viewer'].includes(String(row.membership_role)) ||
      typeof row.created !== 'boolean') {
    fail(res, 502, 'INVALID_PROVISIONING_RESPONSE', 'Organization provisioning returned an invalid response.', requestId, true);
    return;
  }

  send(res, 200, {
    ok: true,
    requestId,
    organization: {
      id: row.organization_id,
      name: row.organization_name,
      slug: row.organization_slug,
      role: row.membership_role,
    },
    created: row.created,
  }, requestId);
}
