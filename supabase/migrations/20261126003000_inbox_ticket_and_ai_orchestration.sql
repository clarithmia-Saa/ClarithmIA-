-- Durable Inbox tickets and AI orchestration foundation.
create table if not exists public.inbox_tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null references public.organizations(id) on delete cascade,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  ticket_number bigint generated always as identity unique,
  title text not null check (char_length(btrim(title)) between 3 and 240),
  description text not null default '' check (char_length(description) <= 10000),
  category text not null default 'complaint' check (category in ('question','complaint','bug','negative_feedback','other')),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','waiting','resolved','closed')),
  assigned_team text check (assigned_team is null or assigned_team in ('product','engineering','support','design')),
  assigned_user_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, feedback_id)
);
create index if not exists inbox_tickets_org_status_updated_idx on public.inbox_tickets(organization_id,status,updated_at desc);
create index if not exists inbox_tickets_org_assignee_idx on public.inbox_tickets(organization_id,assigned_user_id,status);
create table if not exists public.inbox_ticket_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  ticket_id uuid not null references public.inbox_tickets(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now()
);
create index if not exists inbox_ticket_comments_ticket_idx on public.inbox_ticket_comments(organization_id,ticket_id,created_at);
create table if not exists public.inbox_ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  suggestion_type text not null check (suggestion_type in ('classification','ticket','assignment','priority','reply','summary','next_action')),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','superseded')),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload)='object'),
  model_name text,
  model_version text,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);
create index if not exists inbox_ai_suggestions_feedback_idx on public.inbox_ai_suggestions(organization_id,feedback_id,created_at desc);
create table if not exists public.inbox_ticket_activity (
  id bigint generated always as identity primary key,
  organization_id text not null,
  ticket_id uuid not null references public.inbox_tickets(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('created','updated','assigned','priority_changed','status_changed','comment_added','resolved','reopened','closed','ai_suggestion_accepted')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index if not exists inbox_ticket_activity_ticket_idx on public.inbox_ticket_activity(organization_id,ticket_id,created_at desc);

alter table public.inbox_tickets enable row level security;
alter table public.inbox_ticket_comments enable row level security;
alter table public.inbox_ai_suggestions enable row level security;
alter table public.inbox_ticket_activity enable row level security;

create policy inbox_tickets_select_member on public.inbox_tickets for select to authenticated
using (organization_id in (select private.current_user_org_ids()) and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id));
create policy inbox_tickets_write_editor on public.inbox_tickets for all to authenticated
using (private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id))
with check (private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id) and (created_by is null or created_by=(select auth.uid())));
create policy inbox_ticket_comments_select_member on public.inbox_ticket_comments for select to authenticated
using (organization_id in (select private.current_user_org_ids()) and exists(select 1 from public.inbox_tickets t where t.id=ticket_id and t.organization_id=inbox_ticket_comments.organization_id));
create policy inbox_ticket_comments_insert_editor on public.inbox_ticket_comments for insert to authenticated
with check (author_id=(select auth.uid()) and private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.inbox_tickets t where t.id=ticket_id and t.organization_id=inbox_ticket_comments.organization_id));
create policy inbox_ai_suggestions_select_member on public.inbox_ai_suggestions for select to authenticated
using (organization_id in (select private.current_user_org_ids()) and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_ai_suggestions.organization_id));
create policy inbox_ai_suggestions_write_editor on public.inbox_ai_suggestions for all to authenticated
using (private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_ai_suggestions.organization_id))
with check (private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_ai_suggestions.organization_id));
create policy inbox_ticket_activity_select_member on public.inbox_ticket_activity for select to authenticated
using (organization_id in (select private.current_user_org_ids()) and exists(select 1 from public.inbox_tickets t where t.id=ticket_id and t.organization_id=inbox_ticket_activity.organization_id));
create policy inbox_ticket_activity_insert_editor on public.inbox_ticket_activity for insert to authenticated
with check (actor_id=(select auth.uid()) and private.user_has_org_role(organization_id,'editor') and exists(select 1 from public.inbox_tickets t where t.id=ticket_id and t.organization_id=inbox_ticket_activity.organization_id));

grant select,insert,update,delete on public.inbox_tickets to authenticated;
grant select,insert on public.inbox_ticket_comments to authenticated;
grant select,insert,update,delete on public.inbox_ai_suggestions to authenticated;
grant select,insert on public.inbox_ticket_activity to authenticated;
grant usage,select on sequence public.inbox_tickets_ticket_number_seq to authenticated;
grant usage,select on sequence public.inbox_ticket_activity_id_seq to authenticated;
comment on table public.inbox_tickets is 'Internal work items created from actionable feedback; separate lifecycle from feedback resolution.';
comment on table public.inbox_ai_suggestions is 'Persisted AI recommendation queue; no model execution or automatic actions are enabled by this schema.';
