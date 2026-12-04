import type { IncomingMessage, ServerResponse } from 'node:http';
import { intEnv } from '../../server/lib/env.ts';

type VercelRequest = IncomingMessage & { body?: unknown };

export async function runWebHandler(
  req: VercelRequest,
  res: ServerResponse,
  handler: (request: Request) => Promise<Response>,
): Promise<void> {
  const protocol = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] || 'https';
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url || '/', protocol + '://' + host);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
    else headers.set(key, value);
  }
  let body: BodyInit | undefined;
  if (!['GET', 'HEAD'].includes(req.method || 'GET')) {
    const maxBytes = intEnv('API_MAX_BODY_BYTES', 1_048_576, 1024, 10_000_000);
    const declared = Number(req.headers['content-length']);
    const rejectLargeBody = () => {
      res.statusCode = 413;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds the configured limit.' } }));
    };
    if (Number.isFinite(declared) && declared > maxBytes) {
      rejectLargeBody();
      return;
    }
    if (req.body !== undefined) {
      const serialized = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (Buffer.byteLength(serialized) > maxBytes) {
        rejectLargeBody();
        return;
      }
      body = serialized;
    } else {
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of req) {
        const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
        size += bytes.byteLength;
        if (size > maxBytes) {
          rejectLargeBody();
          return;
        }
        chunks.push(bytes);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      body = bytes;
    }
  }
  const request = new Request(url, { method: req.method || 'GET', headers, ...(body !== undefined ? { body } : {}) });
  const response = await handler(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}
