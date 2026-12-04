-- Inbox domain foundation: durable work state, private team notes, reply drafts and automation preferences.
-- AI generation and provider delivery are intentionally not implemented in this phase.

create table if not exists public.inbox_feedback_state (
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  assigned_team text check (assigned_team is null or assigned_team in ('product','engineering','support','design')),
  assigned_user_id uuid references auth.users(id) on delete set null,
  ticket_reference text,
  is_escalated boolean not null default false,
  is_roadmap boolean not null default false,
  is_resolved boolean not null default false,
  resolved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, feedback_id)
);
create index if not exists inbox_feedback_state_org_updated_idx
  on public.inbox_feedback_state (organization_id, updated_at desc);

create table if not exists public.inbox_internal_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_internal_comments_feedback_idx
  on public.inbox_internal_comments (organization_id, feedback_id, created_at asc);

create table if not exists public.inbox_replies (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  reply_type text not null default 'manual' check (reply_type in ('manual','ai_recommended','ai_automatic')),
  status text not null default 'draft' check (status in ('draft','queued','sent','failed','cancelled')),
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  provider_message_id text,
  failure_reason text,
  context_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(context_snapshot) = 'object'),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_replies_feedback_idx
  on public.inbox_replies (organization_id, feedback_id, created_at desc);
create unique index if not exists inbox_replies_provider_message_uidx
  on public.inbox_replies (organization_id, provider_message_id)
  where provider_message_id is not null;

create table if not exists public.inbox_activity (
  id bigint generated always as identity primary key,
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('state_updated','comment_added','reply_drafted','reply_sent','reply_failed','reply_cancelled')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists inbox_activity_feedback_idx
  on public.inbox_activity (organization_id, feedback_id, created_at desc);

create table if not exists public.inbox_workspace_settings (
  organization_id text primary key references public.organizations(id) on delete cascade,
  default_ai_reply_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.inbox_feedback_state enable row level security;
alter table public.inbox_internal_comments enable row level security;
alter table public.inbox_replies enable row level security;
alter table public.inbox_activity enable row level security;
alter table public.inbox_workspace_settings enable row level security;

drop policy if exists inbox_state_select_member on public.inbox_feedback_state;
create policy inbox_state_select_member on public.inbox_feedback_state
  for select to authenticated
  using (
    organization_id in (select private.current_user_org_ids())
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_feedback_state.organization_id)
  );
drop policy if exists inbox_state_write_editor on public.inbox_feedback_state;
create policy inbox_state_write_editor on public.inbox_feedback_state
  for all to authenticated
  using (
    private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_feedback_state.organization_id)
  )
  with check (
    private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_feedback_state.organization_id)
  );

drop policy if exists inbox_comments_select_member on public.inbox_internal_comments;
create policy inbox_comments_select_member on public.inbox_internal_comments
  for select to authenticated
  using (
    organization_id in (select private.current_user_org_ids())
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_internal_comments.organization_id)
  );
drop policy if exists inbox_comments_insert_editor on public.inbox_internal_comments;
create policy inbox_comments_insert_editor on public.inbox_internal_comments
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_internal_comments.organization_id)
  );

drop policy if exists inbox_replies_select_member on public.inbox_replies;
create policy inbox_replies_select_member on public.inbox_replies
  for select to authenticated
  using (
    organization_id in (select private.current_user_org_ids())
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_replies.organization_id)
  );
drop policy if exists inbox_replies_write_editor on public.inbox_replies;
create policy inbox_replies_write_editor on public.inbox_replies
  for all to authenticated
  using (
    private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_replies.organization_id)
  )
  with check (
    author_id = (select auth.uid())
    and private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_replies.organization_id)
  );

drop policy if exists inbox_activity_select_member on public.inbox_activity;
create policy inbox_activity_select_member on public.inbox_activity
  for select to authenticated
  using (
    organization_id in (select private.current_user_org_ids())
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_activity.organization_id)
  );
drop policy if exists inbox_activity_insert_editor on public.inbox_activity;
create policy inbox_activity_insert_editor on public.inbox_activity
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and private.user_has_org_role(organization_id, 'editor')
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = inbox_activity.organization_id)
  );

drop policy if exists inbox_workspace_settings_select_member on public.inbox_workspace_settings;
create policy inbox_workspace_settings_select_member on public.inbox_workspace_settings
  for select to authenticated
  using (organization_id in (select private.current_user_org_ids()));
drop policy if exists inbox_workspace_settings_write_admin on public.inbox_workspace_settings;
create policy inbox_workspace_settings_write_admin on public.inbox_workspace_settings
  for all to authenticated
  using (private.user_has_org_role(organization_id, 'admin'))
  with check (private.user_has_org_role(organization_id, 'admin'));

grant select, insert, update, delete on public.inbox_feedback_state to authenticated;
grant select, insert on public.inbox_internal_comments to authenticated;
grant select, insert, update, delete on public.inbox_replies to authenticated;
grant select, insert on public.inbox_activity to authenticated;
grant select, insert, update on public.inbox_workspace_settings to authenticated;
grant usage, select on sequence public.inbox_activity_id_seq to authenticated;

comment on table public.inbox_feedback_state is 'Persistent operational state for each feedback item in the Inbox; independent from AI analysis.';
comment on table public.inbox_internal_comments is 'Private team-only notes attached to feedback; never sent to the source platform.';
comment on table public.inbox_replies is 'Reply drafts and delivery history; AI fields are reserved for future integration, no sending is performed by this phase.';
comment on table public.inbox_workspace_settings is 'Workspace defaults for future AI reply automation; disabled by default.';
