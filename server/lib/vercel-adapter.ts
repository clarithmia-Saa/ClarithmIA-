import type { IncomingMessage, ServerResponse } from 'node:http';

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
    if (req.body !== undefined) {
      body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    } else {
      const chunks: Uint8Array[] = [];
      for await (const chunk of req) chunks.push(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
      const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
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
