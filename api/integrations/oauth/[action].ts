import type { IncomingMessage, ServerResponse } from 'node:http';
import { refreshOAuthHandler, refreshDueOAuthHandler, revokeOAuthHandler } from '../../../server/functions/oauth-lifecycle.ts';
import oauthStartHandler from '../../../server/functions/oauth-start.ts';
import facebookPagesHandler from '../../../server/functions/facebook-pages.ts';
import { runWebHandler } from '../../../server/lib/vercel-adapter.ts';

export default function api(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  const action = new URL(req.url ?? '/', 'https://internal.invalid').pathname.split('/').filter(Boolean).at(-1);
  const handler = action === 'facebook-pages' ? facebookPagesHandler\n    : action === 'start' ? oauthStartHandler
    : action === 'refresh' ? refreshOAuthHandler
    : action === 'revoke' ? revokeOAuthHandler
    : action === 'refresh-due' ? refreshDueOAuthHandler
    : null;
  if (!handler) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: { code: 'OAUTH_ACTION_NOT_FOUND', message: 'OAuth action was not found.' } }));
    return Promise.resolve();
  }
  return runWebHandler(req, res, handler);
}
