-- Align the main Supabase project with the tested account-deletion and settings schema.
-- Idempotent schema/function sync only; no tenant or user data is copied.
create table if not exists public.organization_member_archive (
 member_id uuid primary key,
 organization_id text not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check(role in ('admin','editor','viewer')),
 removed_by uuid not null references auth.users(id),
 removed_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '7 days')
);
create index if not exists organization_member_archive_org_expiry_idx on public.organization_member_archive(organization_id,expires_at);
create index if not exists organization_member_archive_user_idx on public.organization_member_archive(user_id);
create index if not exists organization_member_archive_removed_by_idx on public.organization_member_archive(removed_by);
alter table public.organization_member_archive enable row level security;
revoke all on public.organization_member_archive from anon,authenticated;

alter table public.organization_settings add column if not exists privacy_settings jsonb not null default '{"feedback":true,"reports":true,"insights":true,"integrations":false}'::jsonb;
alter table public.organization_settings drop constraint if exists organization_settings_privacy_settings_object;
alter table public.organization_settings add constraint organization_settings_privacy_settings_object check(jsonb_typeof(privacy_settings)='object');

create table if not exists public.account_deletion_requests(
 user_id uuid primary key references auth.users(id) on delete cascade,
 requested_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','cancelled','completed')),
 confirmation_email text not null
);
alter table public.account_deletion_requests enable row level security;
drop policy if exists account_deletion_request_select_self on public.account_deletion_requests;
create policy account_deletion_request_select_self on public.account_deletion_requests for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists account_deletion_request_insert_self on public.account_deletion_requests;
create policy account_deletion_request_insert_self on public.account_deletion_requests for insert to authenticated with check(user_id=(select auth.uid()) and status='pending');
drop policy if exists account_deletion_request_update_self on public.account_deletion_requests;
create policy account_deletion_request_update_self on public.account_deletion_requests for update to authenticated using(user_id=(select auth.uid()) and status in ('pending','cancelled')) with check(user_id=(select auth.uid()) and status in ('pending','cancelled'));
grant select,insert,update on public.account_deletion_requests to authenticated;
revoke delete on public.account_deletion_requests from anon,authenticated;

alter table public.user_preferences enable row level security;
drop policy if exists user_preferences_select_self on public.user_preferences;
create policy user_preferences_select_self on public.user_preferences for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists user_preferences_insert_self on public.user_preferences;
create policy user_preferences_insert_self on public.user_preferences for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists user_preferences_update_self on public.user_preferences;
create policy user_preferences_update_self on public.user_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
grant select,insert,update on public.user_preferences to authenticated;

create or replace function public.archive_organization_member(p_organization_id text,p_member_id uuid)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_member public.organization_members%rowtype; v_admin_count integer;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 select * into v_member from public.organization_members where id=p_member_id and organization_id=p_organization_id for update;
 if not found then raise exception 'Member not found' using errcode='P0002'; end if;
 if v_member.user_id=v_actor then raise exception 'You cannot remove your own membership here' using errcode='23514'; end if;
 if v_member.role='admin' then
  select count(*) into v_admin_count from public.organization_members where organization_id=p_organization_id and role='admin';
  if v_admin_count<=1 then raise exception 'Cannot remove the last workspace administrator' using errcode='23514'; end if;
 end if;
 insert into public.organization_member_archive(member_id,organization_id,user_id,role,removed_by,removed_at,expires_at)
 values(v_member.id,v_member.organization_id,v_member.user_id,v_member.role,v_actor,now(),now()+interval '7 days')
 on conflict(member_id) do update set organization_id=excluded.organization_id,user_id=excluded.user_id,role=excluded.role,removed_by=excluded.removed_by,removed_at=excluded.removed_at,expires_at=excluded.expires_at;
 delete from public.organization_members where id=v_member.id and organization_id=p_organization_id;
 return true;
end; $$;

create or replace function public.list_archived_organization_members(p_organization_id text)
returns table(member_id uuid,user_id uuid,email text,full_name text,role text,removed_at timestamptz,expires_at timestamptz)
language plpgsql security definer set search_path=public,private,auth,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 delete from public.organization_member_archive a where a.organization_id=p_organization_id and a.expires_at<=now();
 return query select a.member_id,a.user_id,u.email,coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name',''),a.role,a.removed_at,a.expires_at
 from public.organization_member_archive a join auth.users u on u.id=a.user_id
 where a.organization_id=p_organization_id and a.expires_at>now() order by a.removed_at desc;
end; $$;

create or replace function public.restore_archived_organization_member(p_organization_id text,p_member_id uuid)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_archive public.organization_member_archive%rowtype;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 select * into v_archive from public.organization_member_archive where member_id=p_member_id and organization_id=p_organization_id for update;
 if not found or v_archive.expires_at<=now() then
  delete from public.organization_member_archive where member_id=p_member_id and organization_id=p_organization_id;
  raise exception 'Recovery period expired or member not found' using errcode='P0002';
 end if;
 insert into public.organization_members(id,organization_id,user_id,role) values(v_archive.member_id,v_archive.organization_id,v_archive.user_id,v_archive.role)
 on conflict(organization_id,user_id) do nothing;
 delete from public.organization_member_archive where member_id=p_member_id;
 return true;
end; $$;

create or replace function public.list_settings_integration_secret_metadata(p_organization_id text)
returns table(integration_id uuid,provider text,display_name text,secret_types text[],created_at timestamptz,rotated_at timestamptz)
language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 return query select i.id,i.provider,i.display_name,coalesce(array_agg(s.secret_type order by s.secret_type) filter(where s.id is not null),array[]::text[]),min(s.created_at),max(s.rotated_at)
 from public.organization_integrations i left join public.integration_secrets s on s.integration_id=i.id and s.organization_id=i.organization_id
 where i.organization_id=p_organization_id group by i.id,i.provider,i.display_name order by i.display_name;
end; $$;

create or replace function public.update_workspace_privacy(p_organization_id text,p_privacy_settings jsonb)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 if jsonb_typeof(p_privacy_settings)<>'object' or not(p_privacy_settings ?& array['feedback','reports','insights','integrations']) then raise exception 'Invalid privacy settings' using errcode='22023'; end if;
 update public.organization_settings set privacy_settings=jsonb_build_object('feedback',(p_privacy_settings->>'feedback')::boolean,'reports',(p_privacy_settings->>'reports')::boolean,'insights',(p_privacy_settings->>'insights')::boolean,'integrations',(p_privacy_settings->>'integrations')::boolean),updated_at=now() where organization_id=p_organization_id;
 if not found then insert into public.organization_settings(organization_id,privacy_settings) values(p_organization_id,p_privacy_settings); end if;
 return true;
end; $$;

create or replace function public.cancel_account_deletion_request()
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_user_id uuid:=auth.uid();
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 update public.account_deletion_requests set status='cancelled' where user_id=v_user_id and status='pending';
 if not found then raise exception 'No pending deletion request found' using errcode='P0002'; end if;
 return true;
end; $$;

create or replace function public.request_account_deletion()
returns boolean language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_user_id uuid:=auth.uid(); v_email text;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select email into v_email from auth.users where id=v_user_id;
 if v_email is null then raise exception 'Account email unavailable' using errcode='P0002'; end if;
 insert into public.account_deletion_requests(user_id,confirmation_email,status,requested_at) values(v_user_id,v_email,'pending',now())
 on conflict(user_id) do update set confirmation_email=excluded.confirmation_email,status='pending',requested_at=now();
 return true;
end; $$;

create or replace function public.check_account_deletion(p_user_id uuid,p_delete_workspace_ids text[] default '{}'::text[])
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_blockers jsonb; v_invalid text[];
begin
 if p_user_id is null then raise exception 'User id is required' using errcode='22023'; end if;
 if not exists(select 1 from auth.users where id=p_user_id) then return jsonb_build_object('ok',true,'already_deleted',true); end if;
 if not exists(select 1 from public.account_deletion_requests where user_id=p_user_id and status='pending') then return jsonb_build_object('ok',false,'code','DELETION_REQUEST_REQUIRED'); end if;
 select array_agg(x) into v_invalid from unnest(coalesce(p_delete_workspace_ids,'{}'::text[])) x
 where not exists(select 1 from public.organization_members m where m.user_id=p_user_id and m.role='admin' and m.organization_id=x);
 if coalesce(array_length(v_invalid,1),0)>0 then return jsonb_build_object('ok',false,'code','INVALID_WORKSPACE_SELECTION'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('organization_id',o.id,'organization_name',o.name) order by o.name),'[]'::jsonb) into v_blockers
 from public.organization_members mine join public.organizations o on o.id=mine.organization_id
 where mine.user_id=p_user_id and mine.role='admin' and not (mine.organization_id=any(coalesce(p_delete_workspace_ids,'{}'::text[])))
 and not exists(select 1 from public.organization_members other_admin where other_admin.organization_id=mine.organization_id and other_admin.role='admin' and other_admin.user_id<>p_user_id);
 if jsonb_array_length(v_blockers)>0 then return jsonb_build_object('ok',false,'code','WORKSPACE_ADMIN_TRANSFER_REQUIRED','organizations',v_blockers); end if;
 return jsonb_build_object('ok',true,'already_deleted',false);
end; $$;

create or replace function public.prepare_account_deletion(p_user_id uuid,p_delete_workspace_ids text[] default '{}'::text[])
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_check jsonb; v_deleted_workspaces integer:=0; v_archived integer:=0; v_invites integer:=0; v_oauth integer:=0; v_preferences integer:=0; v_memberships integer:=0;
begin
 if p_user_id is null then raise exception 'User id is required' using errcode='22023'; end if;
 if not exists(select 1 from auth.users where id=p_user_id) then return jsonb_build_object('ok',true,'already_deleted',true); end if;
 v_check:=public.check_account_deletion(p_user_id,coalesce(p_delete_workspace_ids,'{}'::text[]));
 if v_check->>'ok' is distinct from 'true' then return v_check; end if;
 if coalesce(array_length(p_delete_workspace_ids,1),0)>0 then
  delete from public.feedback where organization_id=any(p_delete_workspace_ids);
  delete from public.sources where organization_id=any(p_delete_workspace_ids);
  delete from public.organizations where id=any(p_delete_workspace_ids);
  get diagnostics v_deleted_workspaces=row_count;
 end if;
 delete from public.organization_member_archive where user_id=p_user_id or removed_by=p_user_id;
 get diagnostics v_archived=row_count;
 delete from public.organization_invites where invited_by=p_user_id;
 get diagnostics v_invites=row_count;
 delete from public.oauth_authorization_states where user_id=p_user_id;
 get diagnostics v_oauth=row_count;
 delete from public.user_preferences where user_id=p_user_id;
 get diagnostics v_preferences=row_count;
 delete from public.organization_members where user_id=p_user_id;
 get diagnostics v_memberships=row_count;
 return jsonb_build_object('ok',true,'already_deleted',false,'deleted_workspaces',v_deleted_workspaces,'removed',jsonb_build_object('archived_members',v_archived,'invitations',v_invites,'oauth_states',v_oauth,'preferences',v_preferences,'organization_memberships',v_memberships));
end; $$;

create or replace function private.prevent_last_admin_removal()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_remaining integer;
begin
 if pg_trigger_depth()>1 then if tg_op='DELETE' then return old; end if; return new; end if;
 perform pg_advisory_xact_lock(hashtextextended(old.organization_id,0));
 if old.role='admin' and (tg_op='DELETE' or new.role<>'admin') then
  select count(*) into v_remaining from public.organization_members om where om.organization_id=old.organization_id and om.role='admin' and om.id<>old.id;
  if v_remaining=0 then raise exception using errcode='23514',message='An organization must retain at least one administrator'; end if;
 end if;
 if tg_op='DELETE' then return old; end if; return new;
end; $function$;

revoke all on function public.archive_organization_member(text,uuid) from public,anon;
revoke all on function public.list_archived_organization_members(text) from public,anon;
revoke all on function public.restore_archived_organization_member(text,uuid) from public,anon;
revoke all on function public.list_settings_integration_secret_metadata(text) from public,anon;
revoke all on function public.update_workspace_privacy(text,jsonb) from public,anon;
revoke all on function public.request_account_deletion() from public,anon;
revoke all on function public.cancel_account_deletion_request() from public,anon;
revoke all on function public.check_account_deletion(uuid,text[]) from public,anon,authenticated;
revoke all on function public.prepare_account_deletion(uuid,text[]) from public,anon,authenticated;
grant execute on function public.archive_organization_member(text,uuid) to authenticated;
grant execute on function public.list_archived_organization_members(text) to authenticated;
grant execute on function public.restore_archived_organization_member(text,uuid) to authenticated;
grant execute on function public.list_settings_integration_secret_metadata(text) to authenticated;
grant execute on function public.update_workspace_privacy(text,jsonb) to authenticated;
grant execute on function public.request_account_deletion() to authenticated;
grant execute on function public.cancel_account_deletion_request() to authenticated;
grant execute on function public.check_account_deletion(uuid,text[]) to service_role;
grant execute on function public.prepare_account_deletion(uuid,text[]) to service_role;
