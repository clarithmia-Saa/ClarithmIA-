-- Correct historical archive timestamps using the first recorded archive event.
-- This fixes earlier re-archive cycles that had reset the stored 90-day deadline.
drop trigger if exists preserve_inbox_archive_window on public.inbox_feedback_state;

with first_archive as (
  select organization_id, feedback_id, min(created_at) as first_archived_at
  from public.inbox_activity
  where event_type = 'feedback_archived'
  group by organization_id, feedback_id
)
update public.inbox_feedback_state s
set archived_at = a.first_archived_at,
    archive_expires_at = a.first_archived_at + interval '90 days'
from first_archive a
where a.organization_id = s.organization_id
  and a.feedback_id = s.feedback_id
  and (
    s.archived_at is distinct from a.first_archived_at
    or s.archive_expires_at is distinct from a.first_archived_at + interval '90 days'
  );

create trigger preserve_inbox_archive_window
before insert or update on public.inbox_feedback_state
for each row execute function public.preserve_inbox_archive_window();
