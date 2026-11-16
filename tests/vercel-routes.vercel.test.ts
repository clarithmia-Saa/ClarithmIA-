import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import integrations from '../api/integrations.ts';
import sources from '../api/sources.ts';
import incomingWebhook from '../api/webhooks/incoming.ts';
import verifyWebhook from '../api/webhooks/verify.ts';
import connector from '../api/connectors/[provider].ts';
import rotateIntegrationSecrets from '../api/integrations/rotate-secrets.ts';

describe('Vercel API route packaging', () => {
  it('resolves every migrated route handler and its server dependencies', () => {
    const handlers = [
      integrations,
      sources,
      incomingWebhook,
      verifyWebhook,
      connector,
      rotateIntegrationSecrets,
    ];

    assert.equal(handlers.length, 6);
    for (const handler of handlers) {
      assert.equal(typeof handler, 'function');
    }
  });

  it('keeps deployable API routes within the Vercel Hobby function limit', () => {
    const apiRoot = join(process.cwd(), 'api');
    const routes: string[] = [];
    const walk = (directory: string) => {
      for (const entry of readdirSync(directory)) {
        if (entry.startsWith('_') || entry.startsWith('.')) continue;
        const absolute = join(directory, entry);
        const info = statSync(absolute);
        if (info.isDirectory()) walk(absolute);
        else if (info.isFile() && /\\.(?:[cm]?js|tsx?)$/.test(entry)) {
          routes.push(relative(apiRoot, absolute));
        }
      }
    };
    walk(apiRoot);
    assert.ok(routes.length <= 12,
      `Vercel Hobby supports at most 12 Serverless Functions; found ${routes.length}: ${routes.join(', ')}`);
  });

});
