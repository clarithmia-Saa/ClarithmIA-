begin;
drop policy if exists sources_tenant_isolation_modify on public.sources;
create policy sources_tenant_isolation_insert
  on public.sources for insert to authenticated
  with check (public.user_has_org_role(organization_id, 'editor'));
create policy sources_tenant_isolation_update
  on public.sources for update to authenticated
  using (public.user_has_org_role(organization_id, 'editor'))
  with check (public.user_has_org_role(organization_id, 'editor'));
create policy sources_tenant_isolation_delete
  on public.sources for delete to authenticated
  using (public.user_has_org_role(organization_id, 'editor'));
commit;