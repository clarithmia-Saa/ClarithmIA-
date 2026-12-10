-- Preserve the first archive window across every restore/re-archive cycle.
-- The source-content 30-day retention remains anchored to feedback.received_at.
alter table public.inbox_feedback_state
  drop constraint if exists inbox_feedback_state_archive_consistency;

alter table public.inbox_feedback_state
  add constraint inbox_feedback_state_archive_consistency check (
    (
      is_archived = false
      and (
        (archived_at is null and archive_expires_at is null)
        or (
          archived_at is not null
          and archive_expires_at is not null
          and archive_expires_at > archived_at
          and archive_expires_at <= archived_at + interval '90 days'
        )
      )
    )
    or (
      is_archived = true
      and archived_at is not null
      and archive_expires_at is not null
      and archive_expires_at > archived_at
      and archive_expires_at <= archived_at + interval '90 days'
    )
  );


with first_archive as (
  select organization_id, feedback_id, min(created_at) as first_archived_at
  from public.inbox_activity
  where event_type = 'feedback_archived'
  group by organization_id, feedback_id
)
update public.inbox_feedback_state s
set archived_at = coalesce(s.archived_at, a.first_archived_at),
    archive_expires_at = coalesce(s.archive_expires_at, coalesce(s.archived_at, a.first_archived_at) + interval '90 days')
from first_archive a
where a.organization_id = s.organization_id
  and a.feedback_id = s.feedback_id
  and (s.archived_at is null or s.archive_expires_at is null);


-- A restored record keeps its first archive timestamps for the next archive cycle.
-- The historical window is retained even while is_archived=false.
-- Keep the original archive timestamps even when the daily retention job
-- automatically returns expired archived items to the normal Inbox view.
create or replace function public.preserve_inbox_archive_window()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' and old.archived_at is not null then
    new.archived_at := old.archived_at;
    new.archive_expires_at := old.archive_expires_at;
  elsif new.is_archived and new.archived_at is null then
    new.archived_at := now();
    new.archive_expires_at := new.archived_at + interval '90 days';
  end if;
  return new;
end
$function$;

drop trigger if exists preserve_inbox_archive_window on public.inbox_feedback_state;
create trigger preserve_inbox_archive_window
before insert or update on public.inbox_feedback_state
for each row execute function public.preserve_inbox_archive_window();

create or replace function public.archive_inbox_feedback(p_organization_id text, p_feedback_id bigint)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_now timestamptz := now();
  v_first_archived_at timestamptz;
  v_archive_expires_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not private.user_has_org_role(p_organization_id, 'editor') then
    raise exception 'Insufficient organization role' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.feedback f
     where f.id = p_feedback_id and f.organization_id = p_organization_id
  ) then
    raise exception 'Feedback not found in organization' using errcode = 'P0002';
  end if;

  select s.archived_at, s.archive_expires_at
    into v_first_archived_at, v_archive_expires_at
    from public.inbox_feedback_state s
   where s.organization_id = p_organization_id
     and s.feedback_id = p_feedback_id
   for update;

  v_first_archived_at := coalesce(v_first_archived_at, v_now);
  v_archive_expires_at := coalesce(v_archive_expires_at, v_first_archived_at + interval '90 days');

  if v_archive_expires_at <= v_now then
    raise exception 'The original 90-day archive period has expired' using errcode = '22023';
  end if;

  insert into public.inbox_feedback_state
    (organization_id, feedback_id, is_archived, archived_at, archive_expires_at, created_by, updated_by, updated_at)
  values
    (p_organization_id, p_feedback_id, true, v_first_archived_at, v_archive_expires_at, auth.uid(), auth.uid(), v_now)
  on conflict (organization_id, feedback_id) do update
    set is_archived = true,
        archived_at = coalesce(public.inbox_feedback_state.archived_at, excluded.archived_at),
        archive_expires_at = coalesce(public.inbox_feedback_state.archive_expires_at, excluded.archive_expires_at),
        updated_by = auth.uid(),
        updated_at = v_now;

  insert into public.inbox_activity (organization_id, feedback_id, actor_id, event_type, details)
  values (p_organization_id, p_feedback_id, auth.uid(), 'feedback_archived',
          jsonb_build_object('expires_at', v_archive_expires_at, 'first_archived_at', v_first_archived_at));

  return jsonb_build_object('archived', true, 'expires_at', v_archive_expires_at, 'first_archived_at', v_first_archived_at);
end
$function$;

create or replace function public.unarchive_inbox_feedback(p_organization_id text, p_feedback_id bigint)
returns jsonb
language plpgsql
set search_path = ''
as $function$
declare
  v_archive_expires_at timestamptz;
  v_first_archived_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not private.user_has_org_role(p_organization_id, 'editor') then
    raise exception 'Insufficient organization role' using errcode = '42501';
  end if;

  update public.inbox_feedback_state
     set is_archived = false,
         updated_by = auth.uid(),
         updated_at = now()
   where organization_id = p_organization_id
     and feedback_id = p_feedback_id
     and is_archived = true
  returning archived_at, archive_expires_at into v_first_archived_at, v_archive_expires_at;

  if not found then
    raise exception 'Archived feedback not found' using errcode = 'P0002';
  end if;

  insert into public.inbox_activity (organization_id, feedback_id, actor_id, event_type, details)
  values (p_organization_id, p_feedback_id, auth.uid(), 'feedback_unarchived',
          jsonb_build_object('first_archived_at', v_first_archived_at, 'expires_at', v_archive_expires_at));

  return jsonb_build_object('archived', false, 'expires_at', v_archive_expires_at, 'first_archived_at', v_first_archived_at);
end
$function$;
