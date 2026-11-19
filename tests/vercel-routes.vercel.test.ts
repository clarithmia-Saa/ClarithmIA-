import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';

import api from '../api/[...path].ts';

describe('Vercel API route packaging', () => {
  it('loads the consolidated API dispatcher', () => {
    assert.equal(typeof api, 'function');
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
        else if (info.isFile() && /\.(?:[cm]?js|tsx?)$/.test(entry)) {
          routes.push(relative(apiRoot, absolute));
        }
      }
    };
    walk(apiRoot);
    assert.ok(routes.length <= 12,
      \`Vercel Hobby supports at most 12 Serverless Functions; found \${routes.length}: \${routes.join(', ')}\`);
    assert.deepEqual(routes, ['[...path].ts'],
      'All API endpoints must be dispatched by the single catch-all function.');
  });
});
