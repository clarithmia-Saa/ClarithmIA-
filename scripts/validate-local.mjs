#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const full = args.has('--full');
const quick = args.has('--quick') || !full;
const requireEnv = args.has('--require-env');
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
let failures = 0;
let skipped = 0;

function report(status, label, detail = '') {
  const line = `[${status}] ${label}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  if (status === 'FAIL') failures++;
  if (status === 'SKIP') skipped++;
}

function run(label, command, commandArgs) {
  console.log(`\n> ${label}\n$ ${command} ${commandArgs.join(' ')}`);
  const result = spawnSync(command, commandArgs, { stdio: 'inherit', shell: isWin, env: process.env });
  if (result.error) return report('FAIL', label, result.error.message);
  if (result.status !== 0) return report('FAIL', label, `exit code ${result.status ?? 'unknown'}`);
  report('PASS', label);
}

const requiredGroups = [
  { label: 'Supabase TEST API', names: ['SUPABASE_TEST_URL', 'SUPABASE_TEST_ANON_KEY'] },
  { label: 'Supabase TEST benchmark', names: ['SUPABASE_TEST_URL', 'SUPABASE_TEST_SERVICE_ROLE_KEY'] },
  { label: 'Supabase PRIMARY benchmark', names: ['SUPABASE_PRIMARY_URL', 'SUPABASE_PRIMARY_SERVICE_ROLE_KEY'] },
  { label: 'RLS integration fixtures', names: ['SUPABASE_TEST_URL', 'SUPABASE_TEST_ANON_KEY', 'SUPABASE_TEST_USER_A_EMAIL', 'SUPABASE_TEST_USER_A_PASSWORD', 'SUPABASE_TEST_USER_B_EMAIL', 'SUPABASE_TEST_USER_B_PASSWORD', 'SUPABASE_TEST_ORG_A_ID', 'SUPABASE_TEST_ORG_B_ID'] },
  { label: 'Vercel Preview HTTP tests', names: ['VERCEL_TOKEN', 'VERCEL_AUTOMATION_BYPASS_SECRET', 'SUPABASE_TEST_URL', 'SUPABASE_TEST_ANON_KEY', 'SUPABASE_TEST_USER_A_EMAIL', 'SUPABASE_TEST_USER_A_PASSWORD', 'SUPABASE_TEST_USER_B_EMAIL', 'SUPABASE_TEST_USER_B_PASSWORD', 'SUPABASE_TEST_ORG_A_ID', 'SUPABASE_TEST_ORG_B_ID'] },
  { label: 'Knowledge scheduler', names: ['SUPABASE_PRIMARY_URL', 'SUPABASE_PRIMARY_SERVICE_ROLE_KEY', 'SUPABASE_TEST_URL', 'SUPABASE_TEST_SERVICE_ROLE_KEY'] },
];

console.log('ClarithmIA Local Validator');
console.log(`Mode: ${full ? 'FULL' : 'QUICK'} | Node: ${process.version}`);
if (Number(process.versions.node.split('.')[0]) !== 22) report('FAIL', 'Node.js version', 'project requires Node 22.x');
else report('PASS', 'Node.js version');

for (const group of requiredGroups) {
  const missing = group.names.filter((name) => !process.env[name]?.trim());
  if (missing.length === 0) report('PASS', `Environment: ${group.label}`);
  else report(requireEnv && full ? 'FAIL' : 'SKIP', `Environment: ${group.label}`, `missing variable names: ${missing.join(', ')}`);
}

async function probeSupabase(label, urlName, keyName, expectedRef) {
  const baseValue = process.env[urlName]?.trim();
  const key = process.env[keyName]?.trim();
  if (!baseValue || !key) {
    report('SKIP', `Supabase connectivity: ${label}`, `requires ${urlName} and ${keyName}`);
    return;
  }
  try {
    const base = new URL(baseValue);
    if (base.protocol !== 'https:') throw new Error('URL must use HTTPS');
    if (expectedRef && base.hostname !== `${expectedRef}.supabase.co`) throw new Error('URL host does not match the expected project reference');
    const response = await fetch(new URL('/rest/v1/', base), {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: 'application/openapi+json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`Supabase REST returned HTTP ${response.status}`);
    report('PASS', `Supabase connectivity: ${label}`, 'HTTPS and API key accepted');
  } catch (error) {
    report('FAIL', `Supabase connectivity: ${label}`, error instanceof Error ? error.message : 'request failed');
  }
}

await probeSupabase('TEST', 'SUPABASE_TEST_URL', 'SUPABASE_TEST_SERVICE_ROLE_KEY', 'gzxvyfhaxeyurdkqdvwm');
await probeSupabase('PRIMARY', 'SUPABASE_PRIMARY_URL', 'SUPABASE_PRIMARY_SERVICE_ROLE_KEY', 'tawvmtfqvcniaoqovpzq');

const commands = quick
  ? [
      ['Lint', 'run', ['lint']],
      ['Frontend typecheck', 'run', ['typecheck']],
      ['API typecheck', 'run', ['typecheck:api']],
      ['API tests', 'run', ['test:api']],
      ['Vercel function limit', 'run', ['check:vercel-functions']],
    ]
  : [
      ['Dependency audit', 'audit', ['--audit-level=high']],
      ['Lint', 'run', ['lint']],
      ['Frontend typecheck', 'run', ['typecheck']],
      ['Vercel typecheck', 'run', ['typecheck:vercel']],
      ['API typecheck', 'run', ['typecheck:api']],
      ['Test typecheck', 'run', ['typecheck:tests']],
      ['API tests', 'run', ['test:api']],
      ['Vercel API tests', 'run', ['test:api:vercel']],
      ['Password policy tests', 'run', ['test:password']],
      ['Password recovery tests', 'run', ['test:recovery']],
      ['Vercel function limit', 'run', ['check:vercel-functions']],
      ['Production build', 'run', ['build']],
    ];

for (const [label, subcommand, subargs] of commands) run(label, npm, [subcommand, ...subargs]);

if (full) {
  const rlsVars = requiredGroups.find((group) => group.label === 'RLS integration fixtures').names;
  if (rlsVars.every((name) => process.env[name]?.trim())) {
    try {
      const base = new URL(process.env.SUPABASE_TEST_URL);
      if (base.hostname !== 'gzxvyfhaxeyurdkqdvwm.supabase.co') throw new Error('RLS suite is restricted to the TEST Supabase project');
      async function authenticate(email, password) {
        const response = await fetch(new URL('/auth/v1/token?grant_type=password', base), {
          method: 'POST',
          headers: { apikey: process.env.SUPABASE_TEST_ANON_KEY, 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error(`Test-user authentication failed with HTTP ${response.status}`);
        const body = await response.json();
        if (typeof body.access_token !== 'string') throw new Error('Supabase did not return an access token');
        return body.access_token;
      }
      const [tokenA, tokenB] = await Promise.all([
        authenticate(process.env.SUPABASE_TEST_USER_A_EMAIL, process.env.SUPABASE_TEST_USER_A_PASSWORD),
        authenticate(process.env.SUPABASE_TEST_USER_B_EMAIL, process.env.SUPABASE_TEST_USER_B_PASSWORD),
      ]);
      if (tokenA === tokenB) throw new Error('The two RLS fixtures authenticated as the same identity');
      const result = spawnSync(npm, ['run', 'test:security:integration'], {
        stdio: 'inherit', shell: isWin,
        env: { ...process.env, SUPABASE_TEST_USER_A_TOKEN: tokenA, SUPABASE_TEST_USER_B_TOKEN: tokenB },
      });
      if (result.error || result.status !== 0) report('FAIL', 'Supabase RLS integration tests (TEST only)', result.error?.message ?? `exit code ${result.status}`);
      else report('PASS', 'Supabase RLS integration tests (TEST only)');
    } catch (error) {
      report('FAIL', 'Supabase RLS integration tests (TEST only)', error instanceof Error ? error.message : 'authentication failed');
    }
  } else {
    report(requireEnv ? 'FAIL' : 'SKIP', 'Supabase RLS integration tests (TEST only)', 'RLS fixture variables are incomplete');
  }

  const benchmarkOutputs = {};
  const benchmarkPairs = [
    ['TEST', 'SUPABASE_TEST_URL', 'SUPABASE_TEST_SERVICE_ROLE_KEY'],
    ['PRIMARY', 'SUPABASE_PRIMARY_URL', 'SUPABASE_PRIMARY_SERVICE_ROLE_KEY'],
  ];
  for (const [label, urlName, keyName] of benchmarkPairs) {
    if (process.env[urlName]?.trim() && process.env[keyName]?.trim()) {
      const env = { ...process.env, SUPABASE_URL: process.env[urlName], SUPABASE_SERVICE_ROLE_KEY: process.env[keyName], KNOWLEDGE_BENCHMARK_PROJECT: label.toLowerCase() };
      console.log(`\n> Knowledge relevance benchmark — ${label}`);
      const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/knowledge-relevance-benchmark.ts'], { encoding: 'utf8', env });
      if (result.stdout) process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      if (result.error || result.status !== 0) report('FAIL', `Knowledge benchmark: ${label}`, result.error?.message ?? `exit code ${result.status}`);
      else {
        try {
          benchmarkOutputs[label] = JSON.parse(result.stdout);
          report('PASS', `Knowledge benchmark: ${label}`);
        } catch {
          report('FAIL', `Knowledge benchmark: ${label}`, 'benchmark output was not valid JSON');
        }
      }
    } else report(requireEnv ? 'FAIL' : 'SKIP', `Knowledge benchmark: ${label}`, `requires ${urlName} and ${keyName}`);
  }
}

console.log(`\nSummary: ${failures} failed, ${skipped} skipped.`);
if (skipped) console.log('SKIP means the check could not run in this environment; it is not a pass.');
if (failures) process.exitCode = 1;
