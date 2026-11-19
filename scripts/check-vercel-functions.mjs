import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const apiRoot = join(process.cwd(), 'api');
const routes = [];

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    if (entry.startsWith('_') || entry.startsWith('.')) continue;
    const absolute = join(directory, entry);
    const info = statSync(absolute);
    if (info.isDirectory()) walk(absolute);
    else if (info.isFile() && /\.(?:[cm]?js|tsx?)$/.test(entry)) {
      routes.push(relative(apiRoot, absolute));
    }
  }
}

walk(apiRoot);
routes.sort();

const maxFunctions = 12;
if (routes.length > maxFunctions) {
  console.error(`Vercel Hobby allows at most ${maxFunctions} Serverless Functions; found ${routes.length}: ${routes.join(', ')}`);
  process.exit(1);
}
if (routes.length !== 1 || routes[0] !== '[...path].ts') {
  console.error(`Expected a single API catch-all function to prevent function-count regressions; found: ${routes.join(', ') || '(none)'}`);
  process.exit(1);
}
console.log(`Vercel function preflight passed: ${routes.length}/${maxFunctions} API function.`);
