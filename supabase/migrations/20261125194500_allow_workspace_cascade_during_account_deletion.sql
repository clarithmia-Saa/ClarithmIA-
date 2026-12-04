create or replace function private.prevent_last_admin_removal()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare v_remaining integer;
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(old.organization_id, 0));
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    select count(*) into v_remaining from public.organization_members om
    where om.organization_id = old.organization_id and om.role = 'admin' and om.id <> old.id;
    if v_remaining = 0 then
      raise exception using errcode='23514', message='An organization must retain at least one administrator';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
