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
