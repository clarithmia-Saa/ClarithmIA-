import type { IncomingMessage, ServerResponse } from 'node:http';
import organizationHandler from '../netlify/functions/organizations.ts';

type VercelRequest = IncomingMessage & { body?: unknown };

async function readRequestBody(req: VercelRequest): Promise<Uint8Array | undefined> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return new TextEncoder().encode(req.body);
    if (req.body instanceof Uint8Array) return req.body;
    return new TextEncoder().encode(JSON.stringify(req.body));
  }

  const chunks: Uint8Array[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
  }
  if (chunks.length === 0) return undefined;

  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * Vercel Node.js adapter for the existing, security-reviewed organization
 * provisioning handler. It deliberately reuses the same auth, validation,
 * RPC and JSON error handling as the Netlify implementation.
 */
export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  // The Preview already has these branch-scoped public Supabase settings.
  // Expose them under the server-side names expected by the shared handler.
  process.env.SUPABASE_URL ??= process.env.VITE_SUPABASE_URL;
  process.env.SUPABASE_ANON_KEY ??= process.env.VITE_SUPABASE_ANON_KEY;

  try {
    const protocol = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const requestUrl = new URL(req.url || '/api/organizations', protocol + '://' + host);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) headers.set(name, value.join(', '));
      else if (typeof value === 'string') headers.set(name, value);
    }

    const method = req.method || 'GET';
    const body = method === 'GET' || method === 'HEAD' ? undefined : await readRequestBody(req);
    const request = new Request(requestUrl, {
      method,
      headers,
      ...(body ? { body } : {}),
    });

    const response = await organizationHandler(request);
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    const responseBody = new Uint8Array(await response.arrayBuffer());
    res.end(Buffer.from(responseBody));
  } catch {
    // Keep unexpected adapter failures in the same JSON contract as the API.
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Não foi possível concluir a configuração da organização. Tente novamente.',
        retryable: false,
      },
    }));
  }
}
