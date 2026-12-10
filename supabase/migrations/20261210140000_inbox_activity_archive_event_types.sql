alter table public.inbox_activity
  drop constraint if exists inbox_activity_event_type_check;

alter table public.inbox_activity
  add constraint inbox_activity_event_type_check
  check (event_type in (
    'state_updated',
    'comment_added',
    'reply_drafted',
    'reply_sent',
    'reply_failed',
    'reply_cancelled',
    'feedback_archived',
    'feedback_unarchived'
  ));
