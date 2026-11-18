import type { IncomingMessage, ServerResponse } from 'node:http';
import xConnector from '../../server/functions/connectors-x.ts';
import zendeskConnector from '../../server/functions/connectors-zendesk.ts';
import youtubeConnector from '../../server/functions/connectors-youtube.ts';
import instagramConnector from '../../server/functions/connectors-instagram.ts';
import facebookConnector from '../../server/functions/connectors-facebook.ts';
import { runWebHandler } from '../../server/lib/vercel-adapter.ts';

type ConnectorRequest = IncomingMessage & { body?: unknown };

export default function api(req: ConnectorRequest, res: ServerResponse): Promise<void> {
  const pathname = new URL(req.url || '/', 'https://vercel.internal').pathname;
  const provider = pathname.split('/').filter(Boolean).at(-1);

  if (provider === 'x') return runWebHandler(req, res, xConnector);
  if (provider === 'zendesk') return runWebHandler(req, res, zendeskConnector);
  if (provider === 'youtube') return runWebHandler(req, res, youtubeConnector);
  if (provider === 'instagram') return runWebHandler(req, res, instagramConnector);
  if (provider === 'facebook') return runWebHandler(req, res, facebookConnector);

  res.statusCode = 404;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: { code: 'CONNECTOR_NOT_FOUND', message: 'Connector route was not found.' } }));
  return Promise.resolve();
}
