-- Canonicalize the former Ultra tier as Business without changing commercial terms.
begin;

-- Permit the new canonical code before moving existing subscriptions.
alter table public.billing_plans drop constraint if exists billing_plans_code_check;

-- Carry forward the exact price, limits and active state of the existing Ultra catalog row.
insert into public.billing_plans
  (code, display_name, monthly_price_cents, annual_monthly_equivalent_cents, seat_limit, feedback_limit, is_active)
select
  'business', 'Business', monthly_price_cents, annual_monthly_equivalent_cents,
  seat_limit, feedback_limit, is_active
from public.billing_plans
where code = 'ultra'
on conflict (code) do update set
  display_name = excluded.display_name,
  monthly_price_cents = excluded.monthly_price_cents,
  annual_monthly_equivalent_cents = excluded.annual_monthly_equivalent_cents,
  seat_limit = excluded.seat_limit,
  feedback_limit = excluded.feedback_limit,
  is_active = excluded.is_active,
  updated_at = now();

-- Preserve all subscription attributes; only the canonical plan key changes.
update public.organization_subscriptions
set plan_code = 'business', updated_at = now()
where plan_code = 'ultra';

delete from public.billing_plans where code = 'ultra';

alter table public.billing_plans
  add constraint billing_plans_code_check check (code in ('free','pro','business'));

-- Keep the Preview-only simulation RPC in sync with the new public plan code.
create or replace function public.simulate_billing_action(
  p_organization_id text,
  p_action text,
  p_plan_code text,
  p_cycle text,
  p_actor_user_id uuid,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_subscription public.organization_subscriptions%rowtype;
  v_event_type text;
  v_payload jsonb;
begin
  if p_organization_id is null or p_action not in ('change_plan','cancel','resume') then
    raise exception using errcode='22023', message='Invalid billing simulation action';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 16 or char_length(p_idempotency_key) > 128 then
    raise exception using errcode='22023', message='Invalid idempotency key';
  end if;

  select payload into v_payload from public.billing_events where idempotency_key=p_idempotency_key;
  if found then return v_payload; end if;

  select * into v_subscription from public.organization_subscriptions
  where organization_id=p_organization_id for update;
  if not found then raise exception using errcode='P0002', message='Organization subscription not found'; end if;
  if v_subscription.provider <> 'internal' then
    raise exception using errcode='55000', message='External provider subscriptions cannot be simulated';
  end if;

  if p_action = 'change_plan' then
    if p_plan_code not in ('free','pro','business') or p_cycle not in ('monthly','annual') then
      raise exception using errcode='22023', message='Invalid plan or billing cycle';
    end if;
    if not exists (select 1 from public.billing_plans where code=p_plan_code and is_active) then
      raise exception using errcode='22023', message='Plan is unavailable';
    end if;
    update public.organization_subscriptions set
      plan_code=p_plan_code,
      billing_cycle=p_cycle,
      status='active',
      provider='internal',
      provider_customer_id=null,
      provider_subscription_id=null,
      current_period_start=now(),
      current_period_end=case when p_plan_code='free' then null when p_cycle='annual' then now()+interval '1 year' else now()+interval '1 month' end,
      cancel_at_period_end=false,
      trial_ends_at=null,
      updated_at=now()
    where organization_id=p_organization_id;
    v_event_type := 'plan_changed';
  elsif p_action = 'cancel' then
    if v_subscription.plan_code='free' then raise exception using errcode='22023', message='Free plan cannot be canceled'; end if;
    update public.organization_subscriptions set status='canceling',cancel_at_period_end=true,updated_at=now()
    where organization_id=p_organization_id;
    v_event_type := 'subscription_canceled';
  else
    if v_subscription.status <> 'canceling' then raise exception using errcode='22023', message='Subscription is not scheduled for cancellation'; end if;
    update public.organization_subscriptions set status='active',cancel_at_period_end=false,updated_at=now()
    where organization_id=p_organization_id;
    v_event_type := 'subscription_resumed';
  end if;

  select jsonb_build_object(
    'organization_id',s.organization_id,'plan_code',s.plan_code,'billing_cycle',s.billing_cycle,
    'status',s.status,'provider',s.provider,'current_period_start',s.current_period_start,
    'current_period_end',s.current_period_end,'cancel_at_period_end',s.cancel_at_period_end
  ) into v_payload
  from public.organization_subscriptions s where s.organization_id=p_organization_id;

  insert into public.billing_events(organization_id,provider,event_type,idempotency_key,actor_user_id,payload)
  values(p_organization_id,'internal',v_event_type,p_idempotency_key,p_actor_user_id,v_payload);
  return v_payload;
end;
$function$;

revoke all on function public.simulate_billing_action(text,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.simulate_billing_action(text,text,text,text,uuid,text) to service_role;

commit;
