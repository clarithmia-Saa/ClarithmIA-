-- Personal settings are isolated per authenticated Supabase user.
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  language text not null default 'en' check (language in ('en','pt')),
  notification_preferences jsonb not null default '{"highPositive":true,"highNegative":true,"insights":true,"integrations":true,"workspace":true,"product":false}'::jsonb,
  sentiment_frequency text not null default 'weekly' check (sentiment_frequency in ('weekly','daily','off')),
  privacy_preferences jsonb not null default '{"feedback":true,"reports":true,"insights":true,"integrations":false}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_preferences enable row level security;

drop policy if exists user_preferences_select_self on public.user_preferences;
create policy user_preferences_select_self on public.user_preferences
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists user_preferences_insert_self on public.user_preferences;
create policy user_preferences_insert_self on public.user_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists user_preferences_update_self on public.user_preferences;
create policy user_preferences_update_self on public.user_preferences
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.user_preferences from anon;
grant select, insert, update on public.user_preferences to authenticated;
