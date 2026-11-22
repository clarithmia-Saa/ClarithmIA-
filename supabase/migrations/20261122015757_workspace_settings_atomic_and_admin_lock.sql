-- Atomic Workspace settings updates and concurrency-safe last-admin protection.
create or replace function public.update_workspace_settings(
 p_organization_id text,p_name text,p_slug text,p_timezone text,p_language text,
 p_weekly_digest boolean,p_activity_alerts boolean,p_automatic_tagging boolean
) returns boolean
language plpgsql security definer set search_path=''
as $function$
begin
 if (select auth.uid()) is null or not private.user_has_org_role(p_organization_id,'admin') then
  raise exception using errcode='42501',message='Only organization administrators can update workspace settings';
 end if;
 if p_name is null or char_length(btrim(p_name))<2 or char_length(btrim(p_name))>60 then
  raise exception using errcode='22023',message='Invalid workspace name';
 end if;
 if p_slug is null or p_slug !~ '^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$' then
  raise exception using errcode='22023',message='Invalid workspace slug';
 end if;
 if p_timezone is null or char_length(p_timezone)>80 or p_language not in ('en','pt') then
  raise exception using errcode='22023',message='Invalid workspace preferences';
 end if;
 update public.organizations set name=btrim(p_name),slug=p_slug,updated_at=now() where id=p_organization_id;
 if not found then raise exception using errcode='P0002',message='Workspace not found'; end if;
 insert into public.organization_settings(organization_id,timezone,language,weekly_digest,activity_alerts,automatic_tagging,updated_at)
 values(p_organization_id,p_timezone,p_language,p_weekly_digest,p_activity_alerts,p_automatic_tagging,now())
 on conflict(organization_id) do update set timezone=excluded.timezone,language=excluded.language,
 weekly_digest=excluded.weekly_digest,activity_alerts=excluded.activity_alerts,automatic_tagging=excluded.automatic_tagging,updated_at=now();
 return true;
end;$function$;
revoke all on function public.update_workspace_settings(text,text,text,text,text,boolean,boolean,boolean) from public,anon;
grant execute on function public.update_workspace_settings(text,text,text,text,text,boolean,boolean,boolean) to authenticated;

create or replace function private.prevent_last_admin_removal()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_remaining integer;
begin
 perform pg_advisory_xact_lock(hashtextextended(old.organization_id,0));
 if old.role='admin' and (tg_op='DELETE' or new.role<>'admin') then
  select count(*) into v_remaining from public.organization_members om
  where om.organization_id=old.organization_id and om.role='admin' and om.id<>old.id;
  if v_remaining=0 then raise exception using errcode='23514',message='An organization must retain at least one administrator'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;$function$;
revoke all on function private.prevent_last_admin_removal() from public,anon,authenticated;
