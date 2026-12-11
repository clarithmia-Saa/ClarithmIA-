-- Prevent connector upserts from downgrading a previously valid AI analysis.
-- Sync may still refresh source/content metadata; only analysis columns are guarded.
create or replace function public.preserve_feedback_analysis_on_sync()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    -- The current connector fallback is deterministic/simulated. It must never
    -- replace a persisted provider analysis or a versioned analysis payload.
    if new.analysis_model = 'clarithmia-sim-1'
       and (
         (old.analysis_model is not null and old.analysis_model <> 'clarithmia-sim-1')
         or old.analysis_schema_version is not null
       ) then
      new.sentiment_label := old.sentiment_label;
      new.sentiment_score := old.sentiment_score;
      new.category := old.category;
      new.topics := old.topics;
      new.urgency_score := old.urgency_score;
      new.urgency_level := old.urgency_level;
      new.urgency_reasons := old.urgency_reasons;
      new.confidence := old.confidence;
      new.summary := old.summary;
      new.analysis_model := old.analysis_model;
      new.analysis_schema_version := old.analysis_schema_version;
      new.analysis_details := old.analysis_details;
      return new;
    end if;

    -- Also prevent sparse payloads from erasing populated fields, regardless
    -- of which connector/provider produced the incoming row.
    if new.sentiment_label is null then new.sentiment_label := old.sentiment_label; end if;
    if new.sentiment_score is null then new.sentiment_score := old.sentiment_score; end if;
    if new.category is null or btrim(new.category) = '' then new.category := old.category; end if;
    if new.topics is null or new.topics = '[]'::jsonb then new.topics := old.topics; end if;
    if new.urgency_score is null then new.urgency_score := old.urgency_score; end if;
    if new.urgency_level is null then new.urgency_level := old.urgency_level; end if;
    if new.urgency_reasons is null or new.urgency_reasons = '[]'::jsonb then new.urgency_reasons := old.urgency_reasons; end if;
    if new.confidence is null then new.confidence := old.confidence; end if;
    if new.summary is null or btrim(new.summary) = '' then new.summary := old.summary; end if;
    if new.analysis_model is null or btrim(new.analysis_model) = '' then new.analysis_model := old.analysis_model; end if;
    if new.analysis_schema_version is null then new.analysis_schema_version := old.analysis_schema_version; end if;
    if new.analysis_details is null or new.analysis_details = '{}'::jsonb then new.analysis_details := old.analysis_details; end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_preserve_feedback_analysis_on_sync on public.feedback;
create trigger trg_preserve_feedback_analysis_on_sync
before update on public.feedback
for each row
execute function public.preserve_feedback_analysis_on_sync();

comment on function public.preserve_feedback_analysis_on_sync() is
'Preserves valid stored AI analysis when connector upserts send simulated or sparse analysis fields.';
