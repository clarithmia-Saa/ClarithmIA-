begin;

create table if not exists public.organization_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('x','zendesk','webhook','instagram','facebook','tiktok','youtube','linkedin','appstore','playstore')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  status text not null default 'disconnected' check (status in ('connected','disconnected','error','pending')),
  external_account_id text,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create unique index if not exists organization_integrations_provider_account_uidx
  on public.organization_integrations (organization_id, provider, coalesce(external_account_id, ''));
create index if not exists organization_integrations_org_status_idx
  on public.organization_integrations (organization_id, status);

create table if not exists public.integration_secrets (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null,
  organization_id text not null,
  secret_type text not null check (secret_type ~ '^[a-z][a-z0-9_]{0,63}$'),
  encrypted_value text not null,
  key_version smallint not null check (key_version > 0),
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  unique (integration_id, secret_type),
  foreign key (integration_id, organization_id)
    references public.organization_integrations(id, organization_id) on delete cascade
);
create index if not exists integration_secrets_org_idx on public.integration_secrets (organization_id);

create table if not exists public.integration_sync_runs (
  id uuid primary key default gen_random_uuid(),
  integration_id uuid not null,
  organization_id text not null,
  status text not null check (status in ('running','success','partial','failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  records_fetched integer not null default 0 check (records_fetched >= 0),
  records_persisted integer not null default 0 check (records_persisted >= 0),
  error_code text,
  error_message text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  foreign key (integration_id, organization_id)
    references public.organization_integrations(id, organization_id) on delete cascade
);
create index if not exists integration_sync_runs_org_started_idx on public.integration_sync_runs (organization_id, started_at desc);
create index if not exists integration_sync_runs_integration_started_idx on public.integration_sync_runs (integration_id, started_at desc);

alter table public.organization_integrations enable row level security;
alter table public.integration_secrets enable row level security;
alter table public.integration_sync_runs enable row level security;

drop policy if exists organization_integrations_select_member on public.organization_integrations;
create policy organization_integrations_select_member on public.organization_integrations
  for select to authenticated using (exists (
    select 1 from public.organization_members m
    where m.organization_id = organization_integrations.organization_id and m.user_id = (select auth.uid())
  ));
drop policy if exists integration_sync_runs_select_member on public.integration_sync_runs;
create policy integration_sync_runs_select_member on public.integration_sync_runs
  for select to authenticated using (exists (
    select 1 from public.organization_members m
    where m.organization_id = integration_sync_runs.organization_id and m.user_id = (select auth.uid())
  ));

-- Deliberately no authenticated policy or grants for integration_secrets.
revoke all on public.integration_secrets from anon, authenticated;
revoke all on public.organization_integrations from anon, authenticated;
revoke all on public.integration_sync_runs from anon, authenticated;
grant select on public.organization_integrations to authenticated;
grant select on public.integration_sync_runs to authenticated;
grant all on public.organization_integrations, public.integration_secrets, public.integration_sync_runs to service_role;

commit;
