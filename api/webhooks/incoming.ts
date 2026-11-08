import type { IncomingMessage, ServerResponse } from 'node:http';
import handler from '../../server/functions/webhooks-incoming.ts';
import { runWebHandler } from '../../server/lib/vercel-adapter.ts';

export default function api(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  return runWebHandler(req, res, handler);
}

export const config = { api: { bodyParser: false } };
