alter table public.inbox_ai_jobs
  add column if not exists job_mode text not null default 'full';

alter table public.inbox_ai_jobs
  drop constraint if exists inbox_ai_jobs_job_mode_check;
alter table public.inbox_ai_jobs
  add constraint inbox_ai_jobs_job_mode_check
  check (job_mode in ('full', 'analysis_only'));

comment on column public.inbox_ai_jobs.job_mode is
'full processes analysis plus reply artifacts; analysis_only updates feedback analysis without touching replies or suggestions.';
