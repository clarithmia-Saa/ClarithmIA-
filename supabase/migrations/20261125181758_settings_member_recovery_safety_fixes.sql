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
 on conflict(member_id) do update set organization_id=excluded.organization_id,user_id=excluded.user_id,role=excluded.role,
 removed_by=excluded.removed_by,removed_at=excluded.removed_at,expires_at=excluded.expires_at;
 delete from public.organization_members where id=v_member.id and organization_id=p_organization_id;
 return true;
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
 insert into public.organization_members(id,organization_id,user_id,role)
 values(v_archive.member_id,v_archive.organization_id,v_archive.user_id,v_archive.role)
 on conflict(organization_id,user_id) do nothing;
 delete from public.organization_member_archive where member_id=p_member_id;
 return true;
end; $$;

create index if not exists organization_member_archive_user_idx on public.organization_member_archive(user_id);
create index if not exists organization_member_archive_removed_by_idx on public.organization_member_archive(removed_by);
