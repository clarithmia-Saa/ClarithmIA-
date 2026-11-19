import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import api, { resolveApiPath } from '../api/index.ts';

describe('Vercel API route packaging', () => {
  it('loads the consolidated API dispatcher', () => {
    assert.equal(typeof api, 'function');
  });

  it('resolves the rewritten OAuth start path', () => {
    assert.equal(resolveApiPath('/api/index?__path=integrations/oauth/start&integrationId=test'), '/api/integrations/oauth/start');
  });

  it('preserves direct API paths when no rewrite parameter is present', () => {
    assert.equal(resolveApiPath('/api/integrations'), '/api/integrations');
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
    routes.sort();
    assert.ok(routes.length <= 12,
      `Vercel Hobby supports at most 12 Serverless Functions; found ${routes.length}: ${routes.join(', ')}`);
    assert.deepEqual(routes, ['index.ts'],
      'All API endpoints must be dispatched by the single stable API entry function.');
  });
});
