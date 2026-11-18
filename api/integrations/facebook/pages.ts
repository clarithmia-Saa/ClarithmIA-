import type { IncomingMessage, ServerResponse } from 'node:http';
import facebookPages from '../../../server/functions/facebook-pages.ts';
import { runWebHandler } from '../../../server/lib/vercel-adapter.ts';
export default function api(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  return runWebHandler(req, res, facebookPages);
}
