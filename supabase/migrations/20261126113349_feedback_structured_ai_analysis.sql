-- Versioned structured analysis payload for the future AI engine.
-- Nullable by design: legacy and heuristic analyses do not fabricate missing insights.
alter table public.feedback
  add column if not exists analysis_schema_version text,
  add column if not exists analysis_details jsonb;

alter table public.feedback
  drop constraint if exists feedback_analysis_details_object_check;

alter table public.feedback
  add constraint feedback_analysis_details_object_check
  check (analysis_details is null or jsonb_typeof(analysis_details) = 'object');

comment on column public.feedback.analysis_schema_version is
  'Version of the structured AI analysis contract; nullable for legacy records.';
comment on column public.feedback.analysis_details is
  'Optional structured intent, cause hypothesis, impact, recommendations, related patterns and confidence notes. Never populate with fabricated values.';
