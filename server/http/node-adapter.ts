import type { IncomingMessage, ServerResponse } from 'node:http';
import { TLSSocket } from 'node:tls';
import { intEnv } from '../lib/env.ts';
import type { WebHandler } from './router.ts';

type NodeRequest = IncomingMessage & { body?: unknown };

function sendPayloadTooLarge(res: ServerResponse): void {
  res.statusCode = 413;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({ ok: false, error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds the configured limit.' } }));
}

export async function runNodeWebHandler(req: NodeRequest, res: ServerResponse, handler: WebHandler): Promise<void> {
  const host = req.headers.host || 'localhost';
  const protocol = req.socket instanceof TLSSocket ? 'https' : 'http';
  const url = new URL(req.url || '/', `${protocol}://${host}`);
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
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.resume();
      sendPayloadTooLarge(res);
      return;
    }
    if (req.body !== undefined) {
      const serialized = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (Buffer.byteLength(serialized) > maxBytes) {
        sendPayloadTooLarge(res);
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
          sendPayloadTooLarge(res);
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
  const payload = Buffer.from(await response.arrayBuffer());
  res.end(req.method === 'HEAD' ? undefined : payload);
}
