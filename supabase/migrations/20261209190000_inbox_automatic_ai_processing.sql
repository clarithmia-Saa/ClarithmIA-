-- Durable, tenant-scoped automatic Inbox AI processing.
create table if not exists public.inbox_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id text not null,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  lease_expires_at timestamptz,
  completed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, feedback_id)
);
create index if not exists inbox_ai_jobs_ready_idx
  on public.inbox_ai_jobs(status, next_attempt_at, created_at)
  where status in ('pending','processing');
create index if not exists inbox_ai_jobs_org_status_idx
  on public.inbox_ai_jobs(organization_id, status, created_at desc);
alter table public.inbox_ai_jobs enable row level security;
revoke all on public.inbox_ai_jobs from anon, authenticated;
grant all on public.inbox_ai_jobs to service_role;

create or replace function public.enqueue_inbox_ai_job()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.inbox_ai_jobs (organization_id, feedback_id)
  values (new.organization_id, new.id)
  on conflict (organization_id, feedback_id) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_inbox_ai_job() from public, anon, authenticated;
drop trigger if exists feedback_enqueue_inbox_ai on public.feedback;
create trigger feedback_enqueue_inbox_ai after insert on public.feedback
for each row execute function public.enqueue_inbox_ai_job();

insert into public.inbox_ai_jobs (organization_id, feedback_id)
select organization_id, id from public.feedback
where analysis_schema_version is null or analysis_model = 'clarithmia-sim-1'
on conflict (organization_id, feedback_id) do nothing;

create or replace function public.claim_inbox_ai_jobs(p_limit integer default 3)
returns setof public.inbox_ai_jobs language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  with candidates as (
    select j.id from public.inbox_ai_jobs j
    where ((j.status = 'pending' and j.next_attempt_at <= now())
      or (j.status = 'processing' and j.lease_expires_at < now()))
      and j.attempt_count < 5
    order by j.created_at for update skip locked
    limit greatest(1, least(coalesce(p_limit, 3), 5))
  )
  update public.inbox_ai_jobs j
  set status = 'processing', attempt_count = j.attempt_count + 1,
      locked_at = now(), lease_expires_at = now() + interval '4 minutes', updated_at = now()
  from candidates c where j.id = c.id returning j.*;
end;
$$;

create or replace function public.fail_inbox_ai_job(p_job_id uuid, p_error text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.inbox_ai_jobs
  set status = case when attempt_count >= 5 then 'failed' else 'pending' end,
      next_attempt_at = now() + make_interval(secs => least(1800, 30 * (2 ^ greatest(0, attempt_count - 1))::integer)),
      locked_at = null, lease_expires_at = null,
      last_error = left(coalesce(p_error, 'AI processing failed'), 500), updated_at = now()
  where id = p_job_id and status = 'processing';
end;
$$;
revoke all on function public.claim_inbox_ai_jobs(integer) from public, anon, authenticated;
revoke all on function public.fail_inbox_ai_job(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_inbox_ai_jobs(integer) to service_role;
grant execute on function public.fail_inbox_ai_job(uuid, text) to service_role;
comment on table public.inbox_ai_jobs is 'Durable queue for automatic feedback analysis and AI reply drafts. Failures retry with bounded exponential backoff; messages are never sent automatically.';
