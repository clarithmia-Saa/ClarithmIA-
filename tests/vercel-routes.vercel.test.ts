import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import integrations from '../api/integrations.ts';
import sources from '../api/sources.ts';
import incomingWebhook from '../api/webhooks/incoming.ts';
import verifyWebhook from '../api/webhooks/verify.ts';
import twitterConnector from '../api/connectors/twitter.ts';
import zendeskConnector from '../api/connectors/zendesk.ts';
import rotateIntegrationSecrets from '../api/integrations/rotate-secrets.ts';

describe('Vercel API route packaging', () => {
  it('resolves every migrated route handler and its server dependencies', () => {
    const handlers = [
      integrations,
      sources,
      incomingWebhook,
      verifyWebhook,
      twitterConnector,
      zendeskConnector,
      rotateIntegrationSecrets,
    ];

    assert.equal(handlers.length, 7);
    for (const handler of handlers) {
      assert.equal(typeof handler, 'function');
    }
  });
});
