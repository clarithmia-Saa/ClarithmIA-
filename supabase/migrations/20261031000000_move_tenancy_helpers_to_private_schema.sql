begin;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.current_user_org_ids()
returns setof text
language sql
security definer
stable
set search_path = ''
as $function$
  select om.organization_id
  from public.organization_members as om
  where om.user_id = (select auth.uid());
$function$;

create or replace function private.user_has_org_role(target_org_id text, min_role text)
returns boolean
language sql
security definer
stable
set search_path = ''
as $function$
  select coalesce(bool_or(
    case min_role
      when 'viewer' then om.role in ('admin', 'editor', 'viewer')
      when 'editor' then om.role in ('admin', 'editor')
      when 'admin' then om.role = 'admin'
      else false
    end
  ), false)
  from public.organization_members as om
  where om.organization_id = target_org_id
    and om.user_id = (select auth.uid());
$function$;

revoke all on function private.current_user_org_ids() from public, anon;
revoke all on function private.user_has_org_role(text, text) from public, anon;
grant execute on function private.current_user_org_ids() to authenticated;
grant execute on function private.user_has_org_role(text, text) to authenticated;

drop policy if exists org_select_own on public.organizations;
create policy org_select_own on public.organizations
  for select to authenticated
  using (id in (select private.current_user_org_ids()));

drop policy if exists feedback_tenant_isolation_select on public.feedback;
create policy feedback_tenant_isolation_select on public.feedback
  for select to authenticated
  using (organization_id in (select private.current_user_org_ids()));

drop policy if exists sources_tenant_isolation_select on public.sources;
create policy sources_tenant_isolation_select on public.sources
  for select to authenticated
  using (organization_id in (select private.current_user_org_ids()));

drop policy if exists sources_tenant_isolation_insert on public.sources;
create policy sources_tenant_isolation_insert on public.sources
  for insert to authenticated
  with check (private.user_has_org_role(organization_id, 'editor'));

drop policy if exists sources_tenant_isolation_update on public.sources;
create policy sources_tenant_isolation_update on public.sources
  for update to authenticated
  using (private.user_has_org_role(organization_id, 'editor'))
  with check (private.user_has_org_role(organization_id, 'editor'));

drop policy if exists sources_tenant_isolation_delete on public.sources;
create policy sources_tenant_isolation_delete on public.sources
  for delete to authenticated
  using (private.user_has_org_role(organization_id, 'editor'));

drop function if exists public.current_user_org_ids();
drop function if exists public.user_has_org_role(text, text);
commit;