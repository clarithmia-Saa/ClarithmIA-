-- Workspace & Team backend foundation
-- Organization settings, team directory permissions, invitation records and admin safeguards.
create table if not exists public.organization_settings (
 organization_id text primary key references public.organizations(id) on delete cascade,
 timezone text not null default 'America/Sao_Paulo',
 language text not null default 'en' check (language in ('en','pt')),
 weekly_digest boolean not null default true,
 activity_alerts boolean not null default true,
 automatic_tagging boolean not null default false,
 updated_at timestamptz not null default now()
);
alter table public.organization_settings enable row level security;
revoke all on public.organization_settings from anon, authenticated;
grant select,insert,update,delete on public.organization_settings to authenticated;
create table if not exists public.organization_invites (
 id uuid primary key default gen_random_uuid(),
 organization_id text not null references public.organizations(id) on delete cascade,
 email text not null,
 role text not null check (role in ('admin','editor','viewer')),
 token_hash text not null unique,
 status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
 invited_by uuid not null references auth.users(id) on delete restrict,
 expires_at timestamptz not null default (now()+interval '7 days'),
 accepted_at timestamptz,
 created_at timestamptz not null default now(),
 constraint organization_invites_email_normalized check (email=lower(btrim(email))),
 constraint organization_invites_token_hash_length check (char_length(token_hash)=64)
);
create unique index if not exists organization_invites_one_pending_email on public.organization_invites(organization_id,email) where status='pending';
create index if not exists organization_invites_org_status_idx on public.organization_invites(organization_id,status,created_at desc);
alter table public.organization_invites enable row level security;
revoke all on public.organization_invites from anon,authenticated;
grant select,insert,update,delete on public.organization_invites to authenticated;
drop policy if exists org_members_select_own on public.organization_members;
drop policy if exists org_members_select_org on public.organization_members;
create policy org_members_select_org on public.organization_members for select to authenticated using ((select private.user_has_org_role(organization_id,'viewer')));
drop policy if exists org_members_admin_insert on public.organization_members;
create policy org_members_admin_insert on public.organization_members for insert to authenticated with check ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_members_admin_update on public.organization_members;
create policy org_members_admin_update on public.organization_members for update to authenticated using ((select private.user_has_org_role(organization_id,'admin'))) with check ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_members_admin_delete on public.organization_members;
create policy org_members_admin_delete on public.organization_members for delete to authenticated using ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_update_admin on public.organizations;
create policy org_update_admin on public.organizations for update to authenticated using ((select private.user_has_org_role(id,'admin'))) with check ((select private.user_has_org_role(id,'admin')));
drop policy if exists org_settings_select_member on public.organization_settings;
create policy org_settings_select_member on public.organization_settings for select to authenticated using ((select private.user_has_org_role(organization_id,'viewer')));
drop policy if exists org_settings_insert_admin on public.organization_settings;
create policy org_settings_insert_admin on public.organization_settings for insert to authenticated with check ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_settings_update_admin on public.organization_settings;
create policy org_settings_update_admin on public.organization_settings for update to authenticated using ((select private.user_has_org_role(organization_id,'admin'))) with check ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_settings_delete_admin on public.organization_settings;
create policy org_settings_delete_admin on public.organization_settings for delete to authenticated using ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_invites_select_admin on public.organization_invites;
create policy org_invites_select_admin on public.organization_invites for select to authenticated using ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_invites_insert_admin on public.organization_invites;
create policy org_invites_insert_admin on public.organization_invites for insert to authenticated with check ((select private.user_has_org_role(organization_id,'admin')) and invited_by=(select auth.uid()));
drop policy if exists org_invites_update_admin on public.organization_invites;
create policy org_invites_update_admin on public.organization_invites for update to authenticated using ((select private.user_has_org_role(organization_id,'admin'))) with check ((select private.user_has_org_role(organization_id,'admin')));
drop policy if exists org_invites_delete_admin on public.organization_invites;
create policy org_invites_delete_admin on public.organization_invites for delete to authenticated using ((select private.user_has_org_role(organization_id,'admin')));
create or replace function public.list_organization_members(p_organization_id text)
returns table(member_id uuid,user_id uuid,email text,full_name text,role text,created_at timestamptz)
language plpgsql security definer set search_path=''
as $function$
begin
 if (select auth.uid()) is null or not private.user_has_org_role(p_organization_id,'viewer') then
  raise exception using errcode='42501',message='Not authorized to view this organization team';
 end if;
 return query select om.id,om.user_id,u.email::text,
  coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),split_part(u.email,'@',1))::text,
  om.role,om.created_at from public.organization_members om join auth.users u on u.id=om.user_id
  where om.organization_id=p_organization_id order by om.created_at asc;
end;$function$;
revoke all on function public.list_organization_members(text) from public,anon;
grant execute on function public.list_organization_members(text) to authenticated;
create or replace function private.prevent_last_admin_removal()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_remaining integer;
begin
 if old.role='admin' and (tg_op='DELETE' or new.role<>'admin') then
  select count(*) into v_remaining from public.organization_members om
  where om.organization_id=old.organization_id and om.role='admin' and om.id<>old.id;
  if v_remaining=0 then raise exception using errcode='23514',message='An organization must retain at least one administrator'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;$function$;
revoke all on function private.prevent_last_admin_removal() from public,anon,authenticated;
drop trigger if exists organization_members_prevent_last_admin on public.organization_members;
create trigger organization_members_prevent_last_admin before update of role or delete on public.organization_members for each row execute function private.prevent_last_admin_removal();
