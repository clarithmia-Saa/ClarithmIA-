begin;

create or replace function public.manage_organization_integration(
  p_operation text,
  p_organization_id text,
  p_integration_id uuid default null,
  p_provider text default null,
  p_display_name text default null,
  p_external_account_id text default null,
  p_config jsonb default '{}'::jsonb,
  p_secrets jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_row public.organization_integrations%rowtype;
  v_secret jsonb;
  v_source_platform text;
  v_source_disconnected boolean := false;
begin
  if p_organization_id is null or p_organization_id = '' then
    raise exception using errcode = '22023', message = 'organization_id is required';
  end if;

  if p_operation = 'create' then
    if p_provider not in ('x','zendesk','webhook','instagram','facebook','tiktok','youtube','linkedin','appstore','playstore')
       or p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 100 then
      raise exception using errcode = '22023', message = 'invalid integration input';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_organization_id || ':' || p_provider, 0));
    v_id := coalesce(p_integration_id, gen_random_uuid());
    insert into public.organization_integrations
      (id, organization_id, provider, display_name, external_account_id, config, status)
    values
      (v_id, p_organization_id, p_provider, btrim(p_display_name), p_external_account_id, coalesce(p_config,'{}'::jsonb), 'pending');
  elsif p_operation in ('replace_secrets','update','delete','disconnect') then
    v_id := p_integration_id;
    if v_id is null then
      raise exception using errcode = 'P0002', message = 'integration not found';
    end if;

    if p_operation = 'disconnect' then
      -- Acquire the tenant/provider lock before the row lock. Creation uses
      -- the same order, preventing deadlocks with the provider's unique index.
      select i.provider into v_source_platform
      from public.organization_integrations i
      where i.id = v_id and i.organization_id = p_organization_id;

      if not found then
        raise exception using errcode = 'P0002', message = 'integration not found';
      end if;

      perform pg_advisory_xact_lock(hashtextextended(p_organization_id || ':' || v_source_platform, 0));
    end if;

    select * into v_row
    from public.organization_integrations i
    where i.id = v_id and i.organization_id = p_organization_id
    for update;

    if not found then
      raise exception using errcode = 'P0002', message = 'integration not found';
    end if;

    if p_operation = 'delete' then
      delete from public.organization_integrations
      where id = v_id and organization_id = p_organization_id;
      return jsonb_build_object('deleted', true);
    elsif p_operation = 'disconnect' then
      delete from public.integration_secrets
      where integration_id = v_id and organization_id = p_organization_id;

      update public.organization_integrations
      set status = 'disconnected', updated_at = now()
      where id = v_id and organization_id = p_organization_id;

      v_source_platform := case when v_row.provider = 'zendesk' then 'support' else v_row.provider end;

      if not exists (
        select 1
        from public.organization_integrations i
        where i.organization_id = p_organization_id
          and i.provider = v_row.provider
          and i.status <> 'disconnected'
      ) then
        update public.sources s
        set status = 'disconnected',
            connected = false,
            last_sync_at = null,
            updated_at = now()
        where s.organization_id = p_organization_id
          and s.platform = v_source_platform;
        v_source_disconnected := found;
      end if;
    elsif p_operation = 'update' then
      update public.organization_integrations
      set display_name = coalesce(nullif(btrim(p_display_name), ''), display_name),
          external_account_id = coalesce(nullif(btrim(p_external_account_id), ''), external_account_id),
          config = coalesce(p_config, config),
          updated_at = now()
      where id = v_id and organization_id = p_organization_id;
    end if;
  else
    raise exception using errcode = '22023', message = 'unsupported operation';
  end if;

  if jsonb_typeof(coalesce(p_secrets,'[]'::jsonb)) <> 'array' then
    raise exception using errcode = '22023', message = 'secrets must be an array';
  end if;

  for v_secret in select value from jsonb_array_elements(coalesce(p_secrets,'[]'::jsonb))
  loop
    if coalesce(v_secret->>'secret_type','') !~ '^[a-z][a-z0-9_]{0,63}$'
       or coalesce(v_secret->>'encrypted_value','') = ''
       or coalesce((v_secret->>'key_version')::integer,0) < 1
       or (v_secret->>'key_version')::integer > 32767 then
      raise exception using errcode = '22023', message = 'invalid encrypted secret';
    end if;
    insert into public.integration_secrets
      (integration_id, organization_id, secret_type, encrypted_value, key_version, rotated_at)
    values
      (v_id, p_organization_id, v_secret->>'secret_type', v_secret->>'encrypted_value',
       (v_secret->>'key_version')::smallint, now())
    on conflict (integration_id, secret_type) do update
      set encrypted_value = excluded.encrypted_value,
          key_version = excluded.key_version,
          rotated_at = now();
  end loop;

  select * into v_row
  from public.organization_integrations
  where id = v_id and organization_id = p_organization_id;

  return jsonb_build_object(
    'id', v_row.id,
    'organization_id', v_row.organization_id,
    'provider', v_row.provider,
    'display_name', v_row.display_name,
    'status', v_row.status,
    'external_account_id', v_row.external_account_id,
    'config', v_row.config,
    'last_sync_at', v_row.last_sync_at,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at,
    'source_disconnected', v_source_disconnected
  );
end;
$$;

revoke all on function public.manage_organization_integration(text,text,uuid,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.manage_organization_integration(text,text,uuid,text,text,text,jsonb,jsonb) to service_role;

commit;
