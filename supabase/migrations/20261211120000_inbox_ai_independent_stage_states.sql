-- Persist independent Inbox AI analysis and reply lifecycle states.
alter table public.feedback
  add column if not exists analysis_status text not null default 'pending',
  add column if not exists reply_status text not null default 'not_required';

alter table public.feedback
  drop constraint if exists feedback_analysis_status_check,
  add constraint feedback_analysis_status_check
    check (analysis_status in ('pending','processing','completed','retryable_failed','terminal_failed')),
  drop constraint if exists feedback_reply_status_check,
  add constraint feedback_reply_status_check
    check (reply_status in ('not_required','not_eligible','pending','processing','draft_available','retryable_failed','terminal_failed'));

-- Backfill only analyses that are complete and compatible with the current schema.
update public.feedback
set analysis_status = case
  when analysis_schema_version = 'clarithmia.feedback.v1'
    and analysis_model is not null
    and sentiment_label is not null
    and sentiment_score is not null
    and category is not null
    and urgency_level is not null
    and urgency_score is not null
    and confidence is not null
    and summary is not null
  then 'completed'
  else 'pending'
end;

-- Existing AI drafts are preserved and reflected in the independent reply state.
update public.feedback f
set reply_status = case
  when exists (
    select 1 from public.inbox_replies r
    where r.organization_id = f.organization_id
      and r.feedback_id = f.id
      and r.reply_type = 'ai_recommended'
      and r.status = 'draft'
  ) then 'draft_available'
  when exists (
    select 1 from public.inbox_ai_jobs j
    where j.organization_id = f.organization_id
      and j.feedback_id = f.id
      and j.job_mode = 'full'
      and j.status in ('pending','processing')
  ) then 'pending'
  else 'not_required'
end;

comment on column public.feedback.analysis_status is
'Independent lifecycle of AI feedback analysis; completed analyses can be reused when reply generation retries.';
comment on column public.feedback.reply_status is
'Independent lifecycle of AI reply drafting; draft_available never implies that a reply was sent.';
