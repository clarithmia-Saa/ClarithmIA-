-- Persistent, user-scoped notifications with preference-aware delivery.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id text references public.organizations(id) on delete cascade,
  category text not null check (category in ('sentiment','integrations','workspace','insights','product')),
  event_type text not null,
  title text not null check (char_length(btrim(title)) between 1 and 180),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists notifications_user_dedupe_uidx on public.notifications(user_id, dedupe_key) where dedupe_key is not null;
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);
create index if not exists notifications_user_unread_idx on public.notifications(user_id, created_at desc) where read_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from anon;
grant select, update, delete on public.notifications to authenticated;
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

create or replace function private.emit_organization_notification(p_organization_id text,p_category text,p_event_type text,p_title text,p_body text,p_dedupe_key text,p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = pg_catalog, public, private, pg_temp as $$
declare member_row record; preference_key text; enabled boolean;
begin
 preference_key := case p_category when 'sentiment' then case when p_event_type='sentiment_positive' then 'highPositive' else 'highNegative' end when 'integrations' then 'integrations' when 'workspace' then 'workspace' when 'insights' then 'insights' when 'product' then 'product' else null end;
 if preference_key is null then return; end if;
 for member_row in select om.user_id,coalesce(up.notification_preferences,'{}'::jsonb) prefs from public.organization_members om left join public.user_preferences up on up.user_id=om.user_id where om.organization_id=p_organization_id loop
  enabled := coalesce((member_row.prefs->>preference_key)::boolean,preference_key<>'product');
  if not enabled then continue; end if;
  insert into public.notifications(user_id,organization_id,category,event_type,title,body,metadata,dedupe_key)
  values(member_row.user_id,p_organization_id,p_category,p_event_type,p_title,p_body,coalesce(p_metadata,'{}'::jsonb),p_dedupe_key)
  on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
 end loop;
end $$;
revoke all on function private.emit_organization_notification(text,text,text,text,text,text,jsonb) from public,anon,authenticated;

create or replace function private.notify_failed_integration_sync() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare integration_name text;
begin
 if new.status not in ('failed','partial') or new.finished_at is null then return new; end if;
 select display_name into integration_name from public.organization_integrations where id=new.integration_id and organization_id=new.organization_id;
 perform private.emit_organization_notification(new.organization_id,'integrations','integration_sync_'||new.status,case when new.status='failed' then 'Falha na sincronização' else 'Sincronização parcial' end,coalesce(integration_name,'Uma integração')||case when new.status='failed' then ' não conseguiu concluir a sincronização.' else ' concluiu apenas parte da sincronização.' end,'sync:'||new.id::text,jsonb_build_object('integration_id',new.integration_id,'sync_run_id',new.id,'status',new.status));
 return new;
end $$;
revoke all on function private.notify_failed_integration_sync() from public,anon,authenticated;
drop trigger if exists notifications_on_sync_failure on public.integration_sync_runs;
create trigger notifications_on_sync_failure after insert or update of status,finished_at on public.integration_sync_runs for each row execute function private.notify_failed_integration_sync();

create or replace function private.notify_integration_status_error() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
begin
 if new.status='error' and old.status is distinct from new.status then
  perform private.emit_organization_notification(new.organization_id,'integrations','integration_error','Integração precisa de atenção',new.display_name||' apresentou um erro de conexão. Verifique a integração.','integration-error:'||new.id::text||':'||to_char(now() at time zone 'UTC','YYYY-MM-DD'),jsonb_build_object('integration_id',new.id,'provider',new.provider));
 end if; return new;
end $$;
revoke all on function private.notify_integration_status_error() from public,anon,authenticated;
drop trigger if exists notifications_on_integration_error on public.organization_integrations;
create trigger notifications_on_integration_error after update of status on public.organization_integrations for each row execute function private.notify_integration_status_error();

create or replace function private.notify_high_sentiment_feedback() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare sentiment_key text;
begin
 if new.sentiment_label not in ('positive','negative') or coalesce(new.confidence,0)<0.85 then return new; end if;
 sentiment_key:=case when new.sentiment_label='positive' then 'positive' else 'negative' end;
 perform private.emit_organization_notification(new.organization_id,'sentiment','sentiment_'||sentiment_key,case when sentiment_key='positive' then 'Sinal positivo identificado' else 'Atenção ao sentimento dos feedbacks' end,case when sentiment_key='positive' then 'A análise identificou um feedback com sentimento altamente positivo.' else 'A análise identificou um feedback com sentimento altamente negativo.' end,'sentiment:'||sentiment_key||':'||new.organization_id||':'||to_char(now() at time zone 'UTC','YYYY-MM-DD'),jsonb_build_object('feedback_id',new.id,'confidence',new.confidence));
 return new;
end $$;
revoke all on function private.notify_high_sentiment_feedback() from public,anon,authenticated;
drop trigger if exists notifications_on_high_sentiment on public.feedback;
create trigger notifications_on_high_sentiment after insert on public.feedback for each row execute function private.notify_high_sentiment_feedback();

create or replace function private.notify_workspace_invite() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
begin
 perform private.emit_organization_notification(new.organization_id,'workspace','workspace_invite_created','Convite de Workspace criado','Um novo convite para '||new.email||' foi criado para a equipe.','invite-created:'||new.id::text,jsonb_build_object('invite_id',new.id,'role',new.role));
 return new;
end $$;
revoke all on function private.notify_workspace_invite() from public,anon,authenticated;
drop trigger if exists notifications_on_workspace_invite on public.organization_invites;
create trigger notifications_on_workspace_invite after insert on public.organization_invites for each row execute function private.notify_workspace_invite();

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then alter publication supabase_realtime add table public.notifications; end if;
end $$;
