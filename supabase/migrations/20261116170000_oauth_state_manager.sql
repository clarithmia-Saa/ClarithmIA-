begin;

-- Short-lived server-side OAuth transactions. Raw OAuth state is never stored.
create table if not exists public.oauth_authorization_states (
  state_hash text primary key check (state_hash ~ '^[a-f0-9]{64}$'),
  organization_id text not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('x','zendesk','instagram','facebook','tiktok','youtube','linkedin','appstore','playstore')),
  integration_id uuid,
  code_verifier text not null check (char_length(code_verifier) between 43 and 128),
  redirect_uri text not null check (redirect_uri ~ '^https://'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (expires_at > created_at),
  foreign key (integration_id, organization_id)
    references public.organization_integrations(id, organization_id) on delete cascade
);

create index if not exists oauth_authorization_states_expiry_idx
  on public.oauth_authorization_states (expires_at);

alter table public.oauth_authorization_states enable row level security;
revoke all on public.oauth_authorization_states from public, anon, authenticated;
grant all on public.oauth_authorization_states to service_role;

commit;
