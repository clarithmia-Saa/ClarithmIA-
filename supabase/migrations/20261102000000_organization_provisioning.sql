-- Secure atomic organization provisioning.
begin;
create or replace function public.provision_organization(p_name text, p_slug text)
returns table (organization_id text, organization_name text, organization_slug text, membership_role text, created boolean)
language plpgsql security definer set search_path = '' as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_count integer;
  v_org_id text;
  v_name text := btrim(p_name);
  v_slug text := lower(btrim(p_slug));
begin
  if v_user_id is null then raise exception using errcode = '28000', message = 'Authentication required'; end if;
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception using errcode = '22023', message = 'Invalid organization name'; end if;
  if v_slug is null or v_slug !~ '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' then raise exception using errcode = '22023', message = 'Invalid organization slug'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user_id::text, 0));
  select count(*) into v_count from public.organization_members om where om.user_id = v_user_id;
  if v_count > 1 then raise exception using errcode = '21000', message = 'Multiple organization memberships require explicit selection';
  elsif v_count = 1 then
    select om.organization_id into v_org_id from public.organization_members om where om.user_id = v_user_id;
    return query select o.id, o.name, o.slug, om.role, false from public.organizations o join public.organization_members om on om.organization_id = o.id where o.id = v_org_id and om.user_id = v_user_id;
    if not found then raise exception using errcode = '23503', message = 'Existing organization membership is invalid'; end if;
    return;
  end if;
  v_org_id := gen_random_uuid()::text;
  insert into public.organizations(id,name,slug) values(v_org_id,v_name,v_slug);
  insert into public.organization_members(organization_id,user_id,role) values(v_org_id,v_user_id,'admin');
  return query select o.id,o.name,o.slug,om.role,true from public.organizations o join public.organization_members om on om.organization_id=o.id where o.id=v_org_id and om.user_id=v_user_id;
end;
$function$;
revoke all on function public.provision_organization(text,text) from public, anon, service_role;
grant execute on function public.provision_organization(text,text) to authenticated;
commit;
