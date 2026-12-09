import { requireInternalAuth, requireSourcesAuth, requireWebhookToken, type SourcesAuthIdentity } from './auth.ts';
import { intEnv, listEnv } from './env.ts';
import { methodNotAllowed, payloadTooLarge, toAppError } from './errors.ts';
import { createLogger, serializeError, type Logger } from './logger.ts';

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};


/** Reads a request body without buffering more than the configured byte limit. */
export async function readRequestBody(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw payloadTooLarge(maxBytes);
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw payloadTooLarge(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...extra } });
}

/** Accepts an upstream correlation id only when it is short and harmless. */
export function sanitizeRequestId(raw: string | null): string | null {
  if (!raw) return null;
  const value = raw.trim();
  return /^[A-Za-z0-9._-]{8,64}$/.test(value) ? value : null;
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const allowed = listEnv('CORS_ALLOWED_ORIGINS');
  if (!origin || allowed.length === 0) return {};
  if (!allowed.includes('*') && !allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': allowed.includes('*') ? '*' : origin,
    'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-api-key, x-organization-id, x-request-id, x-webhook-token, x-signature',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}

export interface HandlerContext {
  req: Request;
  authIdentity?: SourcesAuthIdentity;
  url: URL;
  requestId: string;
  log: Logger;
  startedAt: number;
  /** Absolute epoch (ms) after which upstream calls must stop. */
  deadlineAt: number;
}

export type HandlerResult = Response | { status?: number; body: Record<string, unknown>; headers?: Record<string, string> };

export interface HandlerOptions {
  /** Used in logs, e.g. `connector.zendesk`. */
  name: string;
  methods: readonly string[];
  auth: 'none' | 'internal' | 'webhook' | 'sources';
  /** Enables CORS headers for browser callers (connector endpoints only). */
  cors?: boolean;
  handle: (ctx: HandlerContext) => Promise<HandlerResult>;
}

/**
 * Wraps a route handler with: request ids, method guard, authentication, CORS,
 * uniform JSON envelopes, error mapping and structured request logs.
 */
export function createHandler(options: HandlerOptions): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const startedAt = Date.now();
    const requestId = sanitizeRequestId(req.headers.get('x-request-id')) ?? sanitizeRequestId(req.headers.get('x-nf-request-id')) ?? crypto.randomUUID();
    const log = createLogger({ fn: options.name, requestId });
    const url = new URL(req.url);
    const cors = options.cors ? corsHeaders(req) : {};
    let response: Response;
    let authIdentity: SourcesAuthIdentity | undefined;

    try {
      if (req.method === 'OPTIONS' && options.cors) {
        response = new Response(null, { status: 204, headers: { ...cors, 'cache-control': 'no-store' } });
      } else {
        if (!options.methods.includes(req.method)) throw methodNotAllowed(options.methods);
        if (options.auth === 'none') { /* Route performs its own session authentication. */ }
        else if (options.auth === 'internal') await requireInternalAuth(req);
        else if (options.auth === 'webhook') await requireWebhookToken(req);
        else if (options.auth === 'sources') authIdentity = await requireSourcesAuth(req);

        // Allow normal AI/database latency while keeping a hard ceiling below the Vercel function limit.
        const deadlineAt = startedAt + intEnv('REQUEST_DEADLINE_MS', 30000, 1000, 55000);
        const result = await options.handle({ req, authIdentity, url, requestId, log, startedAt, deadlineAt });
        response =
          result instanceof Response
            ? result
            : json({ ok: true, requestId, ...result.body }, result.status ?? 200, result.headers ?? {});
      }
    } catch (err) {
      const appError = toAppError(err);
      const event = appError.status >= 500 ? 'request.failed' : 'request.rejected';
      log[appError.status >= 500 ? 'error' : 'warn'](event, { status: appError.status, error: serializeError(err) });
      response = json(
        {
          ok: false,
          error: {
            code: appError.code,
            message: appError.expose ? appError.message : 'Unexpected server error.',
            requestId,
            retryable: appError.retryable,
            ...(appError.expose && appError.details ? { details: appError.details } : {}),
          },
        },
        appError.status,
        appError.headers,
      );
    }

    const headers = new Headers(response.headers);
    headers.set('x-request-id', requestId);
    for (const [key, value] of Object.entries(cors)) headers.set(key, value);
    const finalResponse = new Response(response.body, { status: response.status, headers });

    log.info('http.request', {
      method: req.method,
      path: url.pathname,
      status: finalResponse.status,
      durationMs: Date.now() - startedAt,
    });
    return finalResponse;
  };
}
