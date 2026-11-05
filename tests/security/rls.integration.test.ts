import assert from 'node:assert/strict';
import { test } from 'node:test';

const config = {
  url: process.env.SUPABASE_TEST_URL,
  anonKey: process.env.SUPABASE_TEST_ANON_KEY,
  userAToken: process.env.SUPABASE_TEST_USER_A_TOKEN,
  userBToken: process.env.SUPABASE_TEST_USER_B_TOKEN,
  organizationA: process.env.SUPABASE_TEST_ORG_A_ID,
  organizationB: process.env.SUPABASE_TEST_ORG_B_ID,
};

const configured = Object.values(config).every((value) => typeof value === 'string' && value.length > 0);
const skipReason = 'Configure the dedicated Supabase test project URL, anon key, two user access tokens and two organization IDs.';

function endpoint(table: string, filters: Record<string, string>): URL {
  const base = config.url!.replace(/\/+$/, '');
  const url = new URL(`${base}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(filters)) url.searchParams.set(key, value);
  return url;
}

async function selectRows(table: string, token: string, filters: Record<string, string>): Promise<Record<string, unknown>[]> {
  const response = await fetch(endpoint(table, filters), {
    method: 'GET',
    headers: {
      apikey: config.anonKey!,
      authorization: `Bearer ${token}`,
      accept: 'application/json',
    },
  });
  const body = await response.text();
  assert.equal(response.status, 200, `Supabase read ${table} returned HTTP ${response.status}: ${body.slice(0, 300)}`);
  const parsed: unknown = JSON.parse(body);
  assert.ok(Array.isArray(parsed), `Supabase read ${table} did not return an array`);
  return parsed as Record<string, unknown>[];
}

test('integration configuration is explicitly isolated to the test project', { skip: !configured && skipReason }, () => {
  assert.ok(config.url && config.anonKey);
  const parsed = new URL(config.url);
  assert.equal(parsed.protocol, 'https:', 'Use HTTPS for the test Supabase project');
  assert.notEqual(parsed.hostname, 'tawvmtfqvcniaoqovpzq.supabase.co', 'Production Supabase is forbidden in this suite');
  assert.ok(config.organizationA !== config.organizationB, 'The two fixtures must belong to distinct organizations');
});

test('user A can read organization A but cannot read organization B', { skip: !configured && skipReason }, async () => {
  const own = await selectRows('organizations', config.userAToken!, { select: 'id', id: `eq.${config.organizationA}` });
  const cross = await selectRows('organizations', config.userAToken!, { select: 'id', id: `eq.${config.organizationB}` });
  assert.equal(own.length, 1, 'User A must be a member of organization A');
  assert.equal(cross.length, 0, 'User A must not read organization B');
});

test('user B can read organization B but cannot read organization A', { skip: !configured && skipReason }, async () => {
  const own = await selectRows('organizations', config.userBToken!, { select: 'id', id: `eq.${config.organizationB}` });
  const cross = await selectRows('organizations', config.userBToken!, { select: 'id', id: `eq.${config.organizationA}` });
  assert.equal(own.length, 1, 'User B must be a member of organization B');
  assert.equal(cross.length, 0, 'User B must not read organization A');
});

test('organization membership rows are isolated in both directions', { skip: !configured && skipReason }, async () => {
  const aOwn = await selectRows('organization_members', config.userAToken!, {
    select: 'organization_id', organization_id: `eq.${config.organizationA}`,
  });
  const aCross = await selectRows('organization_members', config.userAToken!, {
    select: 'organization_id', organization_id: `eq.${config.organizationB}`,
  });
  const bOwn = await selectRows('organization_members', config.userBToken!, {
    select: 'organization_id', organization_id: `eq.${config.organizationB}`,
  });
  const bCross = await selectRows('organization_members', config.userBToken!, {
    select: 'organization_id', organization_id: `eq.${config.organizationA}`,
  });

  assert.ok(aOwn.length > 0, 'User A must see its organization membership');
  assert.equal(aCross.length, 0, 'User A must not see organization B memberships');
  assert.ok(bOwn.length > 0, 'User B must see its organization membership');
  assert.equal(bCross.length, 0, 'User B must not see organization A memberships');
});
