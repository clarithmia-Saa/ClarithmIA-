import type { IncomingMessage, ServerResponse } from 'node:http';

type VercelRequest = IncomingMessage & { body?: unknown };

function send(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(payload));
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
  const size = chunks.reduce((n, chunk) => n + chunk.byteLength, 0);
  if (!size) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * Vercel endpoint for organization provisioning.
 * Uses the caller's Supabase access token for both Auth verification and RPC,
 * preserving the database's authorization/RLS boundary without service_role.
 */
export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    send(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.', retryable: false } });
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !anonKey) {
    send(res, 500, { ok: false, error: { code: 'CONFIG_MISSING', message: 'Server configuration is incomplete.', retryable: false } });
    return;
  }

  const authHeader = req.headers.authorization || '';
  const tokenMatch = /^Bearer\\s+(.+)$/i.exec(authHeader.trim());
  const accessToken = tokenMatch?.[1]?.trim();
  if (!accessToken) {
    send(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'A valid Supabase access token is required.', retryable: false } });
    return;
  }

  try {
    const authResponse = await fetch(supabaseUrl + '/auth/v1/user', {
      headers: { apikey: anonKey, authorization: 'Bearer ' + accessToken, accept: 'application/json' },
    });
    if (authResponse.status === 401 || authResponse.status === 403) {
      send(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Invalid or expired Supabase access token.', retryable: false } });
      return;
    }
    if (!authResponse.ok) {
      send(res, 503, { ok: false, error: { code: 'AUTH_PROVIDER_UNAVAILABLE', message: 'Authentication provider is unavailable.', retryable: true } });
      return;
    }
    const user = await authResponse.json() as { id?: unknown };
    if (!user || typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) {
      send(res, 503, { ok: false, error: { code: 'AUTH_PROVIDER_INVALID_RESPONSE', message: 'Authentication provider returned an invalid response.', retryable: true } });
      return;
    }

    let input: unknown;
    try { input = await readBody(req); }
    catch {
      send(res, 400, { ok: false, error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.', retryable: false } });
      return;
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      send(res, 400, { ok: false, error: { code: 'INVALID_ORGANIZATION', message: 'Request body must be a JSON object.', retryable: false } });
      return;
    }
    const data = input as Record<string, unknown>;
    if (typeof data.name !== 'string' || typeof data.slug !== 'string') {
      send(res, 400, { ok: false, error: { code: 'INVALID_ORGANIZATION', message: 'Organization name and slug are required.', retryable: false } });
      return;
    }
    const name = data.name.trim();
    const slug = data.slug.trim().toLowerCase();
    if (name.length < 2 || name.length > 80) {
      send(res, 400, { ok: false, error: { code: 'INVALID_ORGANIZATION_NAME', message: 'Organization name must contain 2 to 80 characters.', retryable: false } });
      return;
    }
    if (!/^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug)) {
      send(res, 400, { ok: false, error: { code: 'INVALID_ORGANIZATION_SLUG', message: 'Organization slug is invalid.', retryable: false } });
      return;
    }

    const rpcResponse = await fetch(supabaseUrl + '/rest/v1/rpc/provision_organization', {
      method: 'POST',
      headers: {
        apikey: anonKey,
        authorization: 'Bearer ' + accessToken,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ p_name: name, p_slug: slug }),
    });
    const rpcText = await rpcResponse.text();
    let rpcData: unknown = null;
    try { rpcData = rpcText ? JSON.parse(rpcText) : null; } catch { /* handled below */ }

    if (!rpcResponse.ok) {
      const upstream = rpcData && typeof rpcData === 'object' ? rpcData as Record<string, unknown> : {};
      const code = typeof upstream.code === 'string' ? upstream.code : '';
      if (code === '23505') {
        send(res, 409, { ok: false, error: { code: 'ORGANIZATION_SLUG_TAKEN', message: 'This organization slug is already in use. Choose another slug.', retryable: false } });
      } else if (code === '42501') {
        send(res, 403, { ok: false, error: { code: 'UPSTREAM_FORBIDDEN', message: 'The operation is not permitted.', retryable: false } });
      } else {
        send(res, 502, { ok: false, error: { code: 'PROVISIONING_FAILED', message: 'Organization provisioning could not be completed.', retryable: true } });
      }
      return;
    }

    const rows = Array.isArray(rpcData) ? rpcData : [];
    const row = rows[0] as Record<string, unknown> | undefined;
    if (!row || typeof row.organization_id !== 'string') {
      send(res, 502, { ok: false, error: { code: 'INVALID_PROVISIONING_RESPONSE', message: 'Organization provisioning returned an invalid response.', retryable: true } });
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
  } catch {
    send(res, 500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Could not configure the organization. Please try again.', retryable: false } });
  }
}
