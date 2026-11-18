begin;

create table if not exists public.facebook_oauth_states (
  state_hash text primary key check (state_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id text not null references public.organizations(id) on delete cascade,
  app_origin text not null,
  redirect_uri text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  constraint facebook_oauth_states_expiry_check check (expires_at > created_at)
);

create index if not exists facebook_oauth_states_expiry_idx
  on public.facebook_oauth_states (expires_at);

alter table public.facebook_oauth_states enable row level security;
revoke all on table public.facebook_oauth_states from public, anon, authenticated;
grant select, insert, update, delete on table public.facebook_oauth_states to service_role;

commit;
