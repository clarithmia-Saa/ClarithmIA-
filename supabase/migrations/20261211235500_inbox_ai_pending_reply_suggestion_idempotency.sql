-- Keep one authoritative pending reply suggestion per feedback and organization.
-- Existing duplicates were checked and none remain in the TEST database.
create unique index if not exists inbox_ai_suggestions_one_pending_reply_per_feedback_uidx
  on public.inbox_ai_suggestions (organization_id, feedback_id)
  where suggestion_type = 'reply' and status = 'pending';

comment on index public.inbox_ai_suggestions_one_pending_reply_per_feedback_uidx is
  'Prevents concurrent Inbox workers from creating duplicate pending reply suggestions for the same tenant feedback.';
