import type { IncomingMessage, ServerResponse } from 'node:http';
import { runWebHandler } from './_lib/adapter.ts';
import organizationsHandler from '../api/organizations.ts';
import dashboardHandler from '../server/functions/dashboard.ts';
import feedbackHandler from '../server/functions/feedback.ts';
import reportsHandler from '../server/functions/reports.ts';
import sourcesHandler from '../server/functions/sources.ts';
import integrationsHandler from '../server/functions/integrations.ts';
import rotateSecretsHandler from '../server/functions/rotate-integration-secrets.ts';
import oauthStartHandler from '../server/functions/oauth-start.ts';
import oauthCallbackHandler from '../server/functions/oauth-callback.ts';
import facebookPagesHandler from '../server/functions/facebook-pages.ts';
import { refreshOAuthHandler, refreshDueOAuthHandler, revokeOAuthHandler } from '../server/functions/oauth-lifecycle.ts';
import xConnectorHandler from '../server/functions/connectors-x.ts';
import zendeskConnectorHandler from '../server/functions/connectors-zendesk.ts';
import instagramConnectorHandler from '../server/functions/connectors-instagram.ts';
import facebookConnectorHandler from '../server/functions/connectors-facebook.ts';
import youtubeConnectorHandler from '../server/functions/connectors-youtube.ts';
import webhookIncomingHandler from '../server/functions/webhooks-incoming.ts';
import webhookVerifyHandler from '../server/functions/webhooks-verify.ts';

type VercelRequest = IncomingMessage & { body?: unknown };
type WebHandler = (request: Request) => Promise<Response>;

function notFound(res: ServerResponse): void {
  res.statusCode = 404;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({ ok: false, error: { code: 'API_ROUTE_NOT_FOUND', message: 'API route was not found.' } }));
}

/**
 * Single Vercel Serverless Function for the API.
 * Keeping dispatch centralized prevents the Hobby 12-function deployment cap
 * from being consumed by every small route file.
 */
export default async function api(req: VercelRequest, res: ServerResponse): Promise<void> {
  const pathname = new URL(req.url || '/', 'https://vercel.internal').pathname.replace(/\\/+$/, '') || '/';
  const method = req.method || 'GET';
  let handler: WebHandler | null = null;

  if (pathname === '/api/organizations') {
    await organizationsHandler(req, res);
    return;
  }
  if (pathname === '/api/dashboard') handler = dashboardHandler;
  else if (pathname === '/api/feedback') handler = feedbackHandler;
  else if (pathname === '/api/reports') handler = reportsHandler;
  else if (pathname === '/api/sources') handler = sourcesHandler;
  else if (pathname === '/api/integrations') handler = integrationsHandler;
  else if (pathname === '/api/integrations/rotate-secrets') handler = rotateSecretsHandler;
  else if (pathname === '/api/integrations/oauth/start') handler = oauthStartHandler;
  else if (pathname === '/api/integrations/oauth/refresh') handler = refreshOAuthHandler;
  else if (pathname === '/api/integrations/oauth/refresh-due') handler = refreshDueOAuthHandler;
  else if (pathname === '/api/integrations/oauth/revoke') handler = revokeOAuthHandler;
  else if (pathname === '/api/integrations/oauth/facebook-pages') handler = facebookPagesHandler;
  else if (/^\\/api\\/integrations\\/oauth\\/callback\\/[^/]+$/.test(pathname)) handler = oauthCallbackHandler;
  else if (pathname === '/api/webhooks/incoming') handler = webhookIncomingHandler;
  else if (pathname === '/api/webhooks/verify') handler = webhookVerifyHandler;
  else {
    const connector = /^\\/api\\/connectors\\/([^/]+)$/.exec(pathname)?.[1];
    if (connector === 'x' || connector === 'twitter') handler = xConnectorHandler;
    else if (connector === 'zendesk') handler = zendeskConnectorHandler;
    else if (connector === 'instagram') handler = instagramConnectorHandler;
    else if (connector === 'facebook') handler = facebookConnectorHandler;
    else if (connector === 'youtube') handler = youtubeConnectorHandler;
  }

  if (!handler) {
    notFound(res);
    return;
  }
  // Webhook bodies are signed over the original bytes; disable Vercel body parsing
  // in this single-function route and let the shared adapter pass the raw stream.
  if (pathname === '/api/webhooks/incoming' || pathname === '/api/webhooks/verify') {
    // bodyParser is disabled in the function config below.
  }
  await runWebHandler(req, res, handler);
}

export const config = { api: { bodyParser: false } };
