import type { IncomingMessage, ServerResponse } from 'node:http';

type VercelRequest = IncomingMessage & { body?: unknown };

type ApiError = {
  ok: false;
  error: { code: string; message: string; retryable: boolean };
};

function send(res: ServerResponse, status: number, payload: Record<string, unknown> | ApiError): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function fail(res: ServerResponse, status: number, code: string, message: string, retryable = false): void {
  send(res, status, { ok: false, error: { code, message, retryable } });
}

async function readBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body);
    if (req.body instanceof Uint8Array) return JSON.parse(new TextDecoder().decode(req.body));
    return req.body;
  }

  const chunks: Uint8Array[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
  }
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  if (!size) return null;

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * Vercel endpoint for organization provisioning.
 * The caller's Supabase access token is used for Auth verification and RPC.
 * Never use the service_role key here: authorization remains enforced by RLS
 * and the provision_organization database function.
 */
export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    fail(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !anonKey) {
    fail(res, 500, 'CONFIG_MISSING', 'Server configuration is incomplete.');
    return;
  }

  let supabaseOrigin: URL;
  try {
    supabaseOrigin = new URL(supabaseUrl);
    if (supabaseOrigin.protocol !== 'https:' && supabaseOrigin.hostname !== 'localhost') throw new Error('HTTPS is required');
  } catch {
    fail(res, 500, 'CONFIG_INVALID', 'Server configuration is invalid.');
    return;
  }

  const authHeader = req.headers.authorization || '';
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const accessToken = tokenMatch?.[1]?.trim();
  if (!accessToken || accessToken.length > 8192) {
    fail(res, 401, 'UNAUTHORIZED', 'A valid Supabase access token is required.');
    return;
  }

  let authResponse: Response;
  try {
    authResponse = await fetch(new URL('/auth/v1/user', supabaseOrigin), {
      headers: { apikey: anonKey, authorization: 'Bearer ' + accessToken, accept: 'application/json' },
    });
  } catch {
    fail(res, 503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication provider is unavailable.', true);
    return;
  }

  if (authResponse.status === 401 || authResponse.status === 403) {
    fail(res, 401, 'UNAUTHORIZED', 'Invalid or expired Supabase access token.');
    return;
  }
  if (!authResponse.ok) {
    fail(res, 503, 'AUTH_PROVIDER_UNAVAILABLE', 'Authentication provider is unavailable.', true);
    return;
  }

  let user: { id?: unknown };
  try {
    user = await authResponse.json() as { id?: unknown };
  } catch {
    fail(res, 503, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid response.', true);
    return;
  }
  if (!user || typeof user.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) {
    fail(res, 503, 'AUTH_PROVIDER_INVALID_RESPONSE', 'Authentication provider returned an invalid response.', true);
    return;
  }

  let input: unknown;
  try {
    input = await readBody(req);
  } catch {
    fail(res, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
    return;
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    fail(res, 400, 'INVALID_ORGANIZATION', 'Request body must be a JSON object.');
    return;
  }

  const data = input as Record<string, unknown>;
  if (typeof data.name !== 'string' || typeof data.slug !== 'string') {
    fail(res, 400, 'INVALID_ORGANIZATION', 'Organization name and slug are required.');
    return;
  }
  const name = data.name.trim();
  const slug = data.slug.trim().toLowerCase();
  if (name.length < 2 || name.length > 80) {
    fail(res, 400, 'INVALID_ORGANIZATION_NAME', 'Organization name must contain 2 to 80 characters.');
    return;
  }
  if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug)) {
    fail(res, 400, 'INVALID_ORGANIZATION_SLUG', 'Organization slug is invalid.');
    return;
  }

  let rpcResponse: Response;
  try {
    rpcResponse = await fetch(new URL('/rest/v1/rpc/provision_organization', supabaseOrigin), {
      method: 'POST',
      headers: {
        apikey: anonKey,
        authorization: 'Bearer ' + accessToken,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ p_name: name, p_slug: slug }),
    });
  } catch {
    fail(res, 503, 'PROVISIONING_UNAVAILABLE', 'Organization provisioning is temporarily unavailable.', true);
    return;
  }

  const rpcText = await rpcResponse.text();
  let rpcData: unknown = null;
  try {
    rpcData = rpcText ? JSON.parse(rpcText) : null;
  } catch {
    fail(res, 502, 'INVALID_PROVISIONING_RESPONSE', 'Organization provisioning returned an invalid response.', true);
    return;
  }

  if (!rpcResponse.ok) {
    const upstream = rpcData && typeof rpcData === 'object' ? rpcData as Record<string, unknown> : {};
    const code = typeof upstream.code === 'string' ? upstream.code : '';
    if (code === '23505') {
      fail(res, 409, 'ORGANIZATION_SLUG_TAKEN', 'This organization slug is already in use. Choose another slug.');
    } else if (code === '42501') {
      fail(res, 403, 'UPSTREAM_FORBIDDEN', 'The operation is not permitted.');
    } else {
      fail(res, 502, 'PROVISIONING_FAILED', 'Organization provisioning could not be completed.', true);
    }
    return;
  }

  const rows = Array.isArray(rpcData) ? rpcData : [];
  const row = rows[0] as Record<string, unknown> | undefined;
  if (!row || typeof row.organization_id !== 'string') {
    fail(res, 502, 'INVALID_PROVISIONING_RESPONSE', 'Organization provisioning returned an invalid response.', true);
    return;
  }

  send(res, 200, {
    ok: true,
    organization: {
      id: row.organization_id,
      name: row.organization_name,
      slug: row.organization_slug,
      role: row.membership_role,
    },
    created: row.created,
  });
}
