-- Settings backend: member recovery, integration metadata, workspace privacy and account deletion requests.
create table if not exists public.organization_member_archive (
  member_id uuid primary key,
  organization_id text not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','editor','viewer')),
  removed_by uuid not null references auth.users(id),
  removed_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);
create index if not exists organization_member_archive_org_expiry_idx on public.organization_member_archive (organization_id, expires_at);
alter table public.organization_member_archive enable row level security;
revoke all on public.organization_member_archive from anon, authenticated;

create or replace function public.archive_organization_member(p_organization_id text,p_member_id uuid)
returns boolean language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_actor uuid:=auth.uid(); v_member public.organization_members%rowtype;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not private.user_has_org_role(p_organization_id,'admin') then raise exception 'Admin role required' using errcode='42501'; end if;
 select * into v_member from public.organization_members where id=p_member_id and organization_id=p_organization_id for update;
 if not found then raise exception 'Member not found' using errcode='P0002'; end if;
 if v_member.user_id=v_actor then raise exception 'You cannot remove your own membership here' using errcode='23514'; end if;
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
 insert into public.organization_members(id,organization_id,user_id,role) values(v_archive.member_id,v_archive.organization_id,v_archive.user_id,v_archive.role);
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

revoke all on function public.archive_organization_member(text,uuid) from public,anon;
revoke all on function public.list_archived_organization_members(text) from public,anon;
revoke all on function public.restore_archived_organization_member(text,uuid) from public,anon;
revoke all on function public.list_settings_integration_secret_metadata(text) from public,anon;
grant execute on function public.archive_organization_member(text,uuid) to authenticated;
grant execute on function public.list_archived_organization_members(text) to authenticated;
grant execute on function public.restore_archived_organization_member(text,uuid) to authenticated;
grant execute on function public.list_settings_integration_secret_metadata(text) to authenticated;

alter table public.organization_settings add column if not exists privacy_settings jsonb not null default '{"feedback":true,"reports":true,"insights":true,"integrations":false}'::jsonb;
alter table public.organization_settings drop constraint if exists organization_settings_privacy_settings_object;
alter table public.organization_settings add constraint organization_settings_privacy_settings_object check(jsonb_typeof(privacy_settings)='object');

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
revoke all on function public.update_workspace_privacy(text,jsonb) from public,anon;
grant execute on function public.update_workspace_privacy(text,jsonb) to authenticated;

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
