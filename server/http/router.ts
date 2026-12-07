import type { IncomingMessage } from 'node:http';
import organizationsHandler from '../functions/organizations.ts';
import dashboardHandler from '../functions/dashboard.ts';
import billingSimulationHandler from '../functions/billing-simulate.ts';
import feedbackHandler from '../functions/feedback.ts';
import reportsHandler from '../functions/reports.ts';
import searchHandler from '../functions/search.ts';
import sourcesHandler from '../functions/sources.ts';
import integrationsHandler from '../functions/integrations.ts';
import rotateSecretsHandler from '../functions/rotate-integration-secrets.ts';
import oauthStartHandler from '../functions/oauth-start.ts';
import oauthCallbackHandler from '../functions/oauth-callback.ts';
import facebookPagesHandler from '../functions/facebook-pages.ts';
import { refreshOAuthHandler, refreshDueOAuthHandler, revokeOAuthHandler } from '../functions/oauth-lifecycle.ts';
import xConnectorHandler from '../functions/connectors-x.ts';
import zendeskConnectorHandler from '../functions/connectors-zendesk.ts';
import instagramConnectorHandler from '../functions/connectors-instagram.ts';
import facebookConnectorHandler from '../functions/connectors-facebook.ts';
import youtubeConnectorHandler from '../functions/connectors-youtube.ts';
import webhookIncomingHandler from '../functions/webhooks-incoming.ts';
import webhookVerifyHandler from '../functions/webhooks-verify.ts';
import accountDeletionHandler from '../functions/account-deletion.ts';
import aiHandler from '../functions/ai.ts';
import aiArtifactsHandler from '../functions/ai-artifacts.ts';
import knowledgeIngestHandler from '../functions/knowledge-ingest.ts';

export type WebHandler = (request: Request) => Promise<Response>;

const exactRoutes = new Map<string, WebHandler>([
  ['/api/account/delete', accountDeletionHandler],
  ['/api/ai', aiHandler],
  ['/api/ai/artifacts', aiArtifactsHandler],
  ['/api/knowledge/ingest', knowledgeIngestHandler],
  ['/api/organizations', organizationsHandler],
  ['/api/billing/simulate', billingSimulationHandler],
  ['/api/dashboard', dashboardHandler],
  ['/api/feedback', feedbackHandler],
  ['/api/reports', reportsHandler],
  ['/api/search', searchHandler],
  ['/api/sources', sourcesHandler],
  ['/api/integrations', integrationsHandler],
  ['/api/integrations/rotate-secrets', rotateSecretsHandler],
  ['/api/integrations/oauth/start', oauthStartHandler],
  ['/api/integrations/oauth/refresh', refreshOAuthHandler],
  ['/api/integrations/oauth/refresh-due', refreshDueOAuthHandler],
  ['/api/integrations/oauth/revoke', revokeOAuthHandler],
  ['/api/integrations/oauth/facebook-pages', facebookPagesHandler],
  ['/api/webhooks/incoming', webhookIncomingHandler],
  ['/api/webhooks/verify', webhookVerifyHandler],
]);

export function resolveApiPath(input: string): string {
  const pathname = new URL(input, 'http://localhost').pathname;
  return pathname.replace(/\\/+$/, '') || '/';
}

export function resolveApiHandler(pathname: string): WebHandler | null {
  const exact = exactRoutes.get(pathname);
  if (exact) return exact;
  if (/^\\/api\\/integrations\\/oauth\\/callback\\/[^/]+$/.test(pathname)) return oauthCallbackHandler;
  const connector = /^\\/api\\/connectors\\/([^/]+)$/.exec(pathname)?.[1];
  if (connector === 'x' || connector === 'twitter') return xConnectorHandler;
  if (connector === 'zendesk') return zendeskConnectorHandler;
  if (connector === 'instagram') return instagramConnectorHandler;
  if (connector === 'facebook') return facebookConnectorHandler;
  if (connector === 'youtube') return youtubeConnectorHandler;
  return null;
}

export function requestLogFields(req: IncomingMessage, pathname: string, matched: boolean) {
  return { requestId: req.headers['x-request-id'] || null, method: req.method || 'GET', pathname, matched };
}
