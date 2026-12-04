-- Reconcile the schema drift identified between the test and primary projects.
-- Preserve environment-specific data; this migration changes only constraints,
-- one obsolete policy and an unused legacy trigger function.

-- The tested project no longer exposes an UPDATE policy for deletion requests.
drop policy if exists account_deletion_request_update_self
  on public.account_deletion_requests;

-- This legacy function has no trigger, caller or dependent object in either project.
drop function if exists private.notify_high_sentiment_feedback();

-- Keep user preference validation identical in both environments.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.user_preferences'::regclass
      and conname = 'user_preferences_language_check'
  ) then
    alter table public.user_preferences
      add constraint user_preferences_language_check
      check (language in ('en', 'pt')) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.user_preferences'::regclass
      and conname = 'user_preferences_sentiment_frequency_check'
  ) then
    alter table public.user_preferences
      add constraint user_preferences_sentiment_frequency_check
      check (sentiment_frequency in ('weekly', 'daily', 'off')) not valid;
  end if;
end
$$;

alter table public.user_preferences
  validate constraint user_preferences_language_check;
alter table public.user_preferences
  validate constraint user_preferences_sentiment_frequency_check;
