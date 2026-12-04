-- Shared Groq provider lease limiter.
-- Authorization is enforced by PostgreSQL EXECUTE grants, not by JWT claim inspection.
-- Supabase secret API keys are not JWTs and may not populate request.jwt.claim.role.

create schema if not exists private_ai;
revoke all on schema private_ai from public, anon, authenticated;

create table if not exists private_ai.provider_leases (
  lease_id uuid primary key,
  organization_id uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists provider_leases_expires_at_idx
  on private_ai.provider_leases (expires_at);

create index if not exists provider_leases_organization_expires_at_idx
  on private_ai.provider_leases (organization_id, expires_at);

revoke all on table private_ai.provider_leases from public, anon, authenticated;

create or replace function public.try_acquire_ai_provider_lease(
  p_lease_id uuid,
  p_organization_id uuid,
  p_max_global integer default 12,
  p_max_per_org integer default 2,
  p_ttl_seconds integer default 30
)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'private_ai'
as $function$
declare
  v_global_count integer;
  v_org_count integer;
  v_max_global integer := greatest(1, least(coalesce(p_max_global, 12), 100));
  v_max_per_org integer := greatest(1, least(coalesce(p_max_per_org, 2), 20));
  v_ttl integer := greatest(10, least(coalesce(p_ttl_seconds, 30), 90));
begin
  -- EXECUTE is granted only to service_role below. Do not inspect JWT claims:
  -- modern Supabase secret keys are not JWTs and do not populate that claim.
  perform pg_advisory_xact_lock(hashtextextended('clarithmia-ai-provider-global', 0));
  delete from private_ai.provider_leases where expires_at <= now();

  select count(*) into v_global_count
    from private_ai.provider_leases where expires_at > now();
  if v_global_count >= v_max_global then
    return false;
  end if;

  if p_organization_id is not null then
    select count(*) into v_org_count
      from private_ai.provider_leases
      where organization_id = p_organization_id and expires_at > now();
    if v_org_count >= v_max_per_org then
      return false;
    end if;
  end if;

  insert into private_ai.provider_leases (lease_id, organization_id, expires_at)
  values (p_lease_id, p_organization_id, now() + make_interval(secs => v_ttl));
  return true;
end;
$function$;

create or replace function public.release_ai_provider_lease(p_lease_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'private_ai'
as $function$
begin
  delete from private_ai.provider_leases where lease_id = p_lease_id;
  return found;
end;
$function$;

revoke all on function public.try_acquire_ai_provider_lease(uuid, uuid, integer, integer, integer)
  from public, anon, authenticated;
revoke all on function public.release_ai_provider_lease(uuid)
  from public, anon, authenticated;

grant execute on function public.try_acquire_ai_provider_lease(uuid, uuid, integer, integer, integer)
  to service_role;
grant execute on function public.release_ai_provider_lease(uuid)
  to service_role;
