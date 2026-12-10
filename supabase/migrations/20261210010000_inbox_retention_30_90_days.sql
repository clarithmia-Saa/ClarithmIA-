-- ClarithmIA Inbox retention: redact raw feedback at 30 days and individual intelligence at 90 days.
create or replace function public.apply_inbox_retention()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw integer := 0;
  v_intel integer := 0;
  v_suggestions integer := 0;
  v_tickets integer := 0;
  v_activity integer := 0;
  v_jobs integer := 0;
  v_replies integer := 0;
begin
  -- Stop queued work before redacting the source content.
  update public.inbox_ai_jobs j
     set status = 'failed',
         attempt_count = greatest(j.attempt_count, 5),
         locked_at = null,
         lease_expires_at = null,
         last_error = 'Skipped: source feedback expired under 30-day retention policy.',
         updated_at = now()
    from public.feedback f
   where f.id = j.feedback_id
     and f.organization_id = j.organization_id
     and f.received_at <= now() - interval '30 days'
     and j.status in ('pending', 'processing');
  get diagnostics v_jobs = row_count;

  -- Redact raw feedback and personal/source identifiers; keep the feedback row
  -- so operational state, tickets, comments and activity relations survive.
  update public.feedback
     set dedupe_key = 'retained:' || id::text,
         external_id = 'retained:' || id::text,
         author_name = 'Autor anonimizado',
         author_handle = null,
         author_email = null,
         subject = null,
         text = '[Conteúdo removido após 30 dias]',
         rating = null,
         url = null,
         language = null,
         metadata = '{}'::jsonb
   where received_at <= now() - interval '30 days'
     and text <> '[Conteúdo removido após 30 dias]';
  get diagnostics v_raw = row_count;

  -- Redact feedback-derived text in ticket and timeline records, preserving
  -- ticket identity, status, assignment, priority, resolution and human comments.
  update public.inbox_tickets t
     set title = 'Feedback expirado',
         description = '[Conteúdo removido após 30 dias]'
    from public.feedback f
   where f.id = t.feedback_id
     and f.organization_id = t.organization_id
     and f.received_at <= now() - interval '30 days'
     and (t.title <> 'Feedback expirado' or t.description <> '[Conteúdo removido após 30 dias]');
  get diagnostics v_tickets = row_count;

  update public.inbox_activity a
     set details = '{}'::jsonb
    from public.feedback f
   where f.id = a.feedback_id
     and f.organization_id = a.organization_id
     and f.received_at <= now() - interval '30 days'
     and a.details <> '{}'::jsonb;

  update public.inbox_ticket_activity a
     set details = '{}'::jsonb
    from public.inbox_tickets t
    join public.feedback f on f.id = t.feedback_id and f.organization_id = t.organization_id
   where a.ticket_id = t.id
     and f.received_at <= now() - interval '30 days'
     and a.details <> '{}'::jsonb;
  get diagnostics v_activity = row_count;

  -- AI drafts are derived from the original message; retain sent/manual reply
  -- history but clear unsent AI draft text and its prompt/context snapshot.
  update public.inbox_replies r
     set body = '[Rascunho expirado após 30 dias]',
         context_snapshot = '{}'::jsonb,
         updated_at = now()
    from public.feedback f
   where f.id = r.feedback_id
     and f.organization_id = r.organization_id
     and f.received_at <= now() - interval '30 days'
     and r.reply_type = 'ai_recommended'
     and r.status = 'draft'
     and r.body <> '[Rascunho expirado após 30 dias]';
  get diagnostics v_replies = row_count;

  -- Intelligence is retained only while the source feedback is within 90 days.
  update public.feedback
     set sentiment_label = 'neutral',
         sentiment_score = 0,
         category = 'other',
         topics = '[]'::jsonb,
         urgency_score = 0,
         urgency_level = 'low',
         urgency_reasons = '[]'::jsonb,
         confidence = 0,
         summary = '[Inteligência expirada após 90 dias]',
         analysis_model = 'retention-expired',
         analysis_schema_version = 'retention-expired',
         analysis_details = null,
         synced_at = now()
   where received_at <= now() - interval '90 days'
     and analysis_model <> 'retention-expired';
  get diagnostics v_intel = row_count;

  update public.inbox_ai_suggestions s
     set payload = '{}'::jsonb,
         status = 'superseded'
    from public.feedback f
   where f.id = s.feedback_id
     and f.organization_id = s.organization_id
     and f.received_at <= now() - interval '90 days'
     and (s.payload <> '{}'::jsonb or s.status <> 'superseded');
  get diagnostics v_suggestions = row_count;

  return jsonb_build_object(
    'raw_feedback_redacted', v_raw,
    'tickets_redacted', v_tickets,
    'activity_details_redacted', v_activity,
    'ai_drafts_redacted', v_replies,
    'intelligence_expired', v_intel,
    'suggestions_expired', v_suggestions,
    'queued_jobs_stopped', v_jobs
  );
end;
$$;

revoke all on function public.apply_inbox_retention() from public, anon, authenticated;
grant execute on function public.apply_inbox_retention() to service_role;

comment on function public.apply_inbox_retention() is
'Daily Inbox retention: redact raw feedback at 30 days and individual AI intelligence at 90 days from received_at. Preserves ticket identity, workflow state, assignments and human-authored comments.';

-- Idempotently replace only this Inbox retention schedule.
do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'clarithmia-inbox-retention' limit 1;
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  perform cron.schedule(
    'clarithmia-inbox-retention',
    '30 3 * * *',
    'select public.apply_inbox_retention();'
  );
end;
$$;
