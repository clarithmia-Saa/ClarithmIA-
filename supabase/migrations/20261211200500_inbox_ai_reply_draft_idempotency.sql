-- Prevent duplicate AI-recommended drafts when workers race or a retry follows an ambiguous insert result.
-- Existing drafts are preserved; the index only constrains future draft rows.
create unique index if not exists inbox_replies_one_ai_draft_per_feedback_uidx
  on public.inbox_replies (organization_id, feedback_id)
  where reply_type = 'ai_recommended' and status = 'draft';

comment on index public.inbox_replies_one_ai_draft_per_feedback_uidx is
  'Guarantees one authoritative AI-recommended draft per feedback/organization. Concurrent duplicate inserts fail rather than overwrite human edits; retries can read and reuse the winning draft.';
