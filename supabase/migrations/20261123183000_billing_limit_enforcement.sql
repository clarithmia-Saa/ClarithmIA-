begin;

create or replace function private.enforce_organization_feedback_limit()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_limit integer;
  v_plan text;
  v_status text;
  v_period_end timestamptz;
  v_used bigint;
begin
  if tg_op = 'INSERT' and exists (select 1 from public.feedback f where f.dedupe_key = new.dedupe_key) then
    return new;
  end if;
  select s.plan_code, s.status, s.current_period_end into v_plan, v_status, v_period_end
  from public.organization_subscriptions s where s.organization_id = new.organization_id;
  if not found then v_plan := 'free'; v_status := 'active'; v_period_end := null; end if;
  if v_status not in ('active','trialing','past_due','canceling') or (v_period_end is not null and v_period_end <= now()) then v_plan := 'free'; end if;
  select p.feedback_limit into v_limit from public.billing_plans p where p.code = v_plan and p.is_active;
  if not found then select p.feedback_limit into v_limit from public.billing_plans p where p.code = 'free'; end if;
  if v_limit is null then return new; end if;
  select count(*) into v_used from public.feedback f
  where f.organization_id = new.organization_id
    and f.received_at >= date_trunc('month', now())
    and f.received_at < date_trunc('month', now()) + interval '1 month'
    and (tg_op <> 'UPDATE' or f.id <> new.id);
  if v_used >= v_limit then raise exception using errcode = 'P0001', message = 'BILLING_FEEDBACK_LIMIT_REACHED'; end if;
  return new;
end;
$function$;

create or replace function private.enforce_organization_seat_limit()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_limit integer;
  v_plan text;
  v_status text;
  v_period_end timestamptz;
  v_used bigint;
begin
  if exists (select 1 from public.organization_members om where om.organization_id = new.organization_id and om.user_id = new.user_id and (tg_op <> 'UPDATE' or om.id <> new.id)) then return new; end if;
  select s.plan_code, s.status, s.current_period_end into v_plan, v_status, v_period_end
  from public.organization_subscriptions s where s.organization_id = new.organization_id;
  if not found then v_plan := 'free'; v_status := 'active'; v_period_end := null; end if;
  if v_status not in ('active','trialing','past_due','canceling') or (v_period_end is not null and v_period_end <= now()) then v_plan := 'free'; end if;
  select p.seat_limit into v_limit from public.billing_plans p where p.code = v_plan and p.is_active;
  if not found then select p.seat_limit into v_limit from public.billing_plans p where p.code = 'free'; end if;
  if v_limit is null then return new; end if;
  select count(*) into v_used from public.organization_members om where om.organization_id = new.organization_id and (tg_op <> 'UPDATE' or om.id <> new.id);
  if v_used >= v_limit then raise exception using errcode = 'P0001', message = 'BILLING_SEAT_LIMIT_REACHED'; end if;
  return new;
end;
$function$;

revoke all on function private.enforce_organization_feedback_limit() from public, anon, authenticated;
revoke all on function private.enforce_organization_seat_limit() from public, anon, authenticated;
drop trigger if exists feedback_enforce_billing_limit on public.feedback;
create trigger feedback_enforce_billing_limit before insert or update of organization_id, dedupe_key, received_at on public.feedback for each row execute function private.enforce_organization_feedback_limit();
drop trigger if exists organization_members_enforce_billing_limit on public.organization_members;
create trigger organization_members_enforce_billing_limit before insert or update of organization_id, user_id on public.organization_members for each row execute function private.enforce_organization_seat_limit();

commit;
