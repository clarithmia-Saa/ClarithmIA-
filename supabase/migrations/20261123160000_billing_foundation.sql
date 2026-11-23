-- Billing foundation: organization-scoped plans and subscriptions.

begin;
create table if not exists public.billing_plans (
  code text primary key check (code in ('free','pro','ultra')),
  display_name text not null,
  monthly_price_cents integer not null check (monthly_price_cents >= 0),
  annual_monthly_equivalent_cents integer not null check (annual_monthly_equivalent_cents >= 0),
  seat_limit integer check (seat_limit is null or seat_limit > 0),
  feedback_limit integer check (feedback_limit is null or feedback_limit > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.billing_plans
  (code, display_name, monthly_price_cents, annual_monthly_equivalent_cents, seat_limit, feedback_limit)
values ('free','Free',0,0,3,1000),('pro','Pro',4900,3900,15,25000),('ultra','Ultra',14900,11900,null,null)
on conflict (code) do update set display_name=excluded.display_name,monthly_price_cents=excluded.monthly_price_cents,
annual_monthly_equivalent_cents=excluded.annual_monthly_equivalent_cents,seat_limit=excluded.seat_limit,
feedback_limit=excluded.feedback_limit,updated_at=now();
create table if not exists public.organization_subscriptions (
  organization_id text primary key references public.organizations(id) on delete cascade,
  plan_code text not null default 'free' references public.billing_plans(code),
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly','annual')),
  status text not null default 'active' check (status in ('active','trialing','past_due','canceling','canceled','expired')),
  provider text not null default 'internal' check (provider in ('internal','creem')),
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_subscriptions_provider_ids_check check (
    (provider='internal' and provider_customer_id is null and provider_subscription_id is null) or provider='creem'
  ),
  constraint organization_subscriptions_cancel_state_check check (not cancel_at_period_end or status='canceling')
);
create unique index if not exists organization_subscriptions_provider_subscription_uidx
on public.organization_subscriptions(provider,provider_subscription_id) where provider_subscription_id is not null;
create index if not exists organization_subscriptions_plan_status_idx on public.organization_subscriptions(plan_code,status);
alter table public.billing_plans enable row level security;
alter table public.organization_subscriptions enable row level security;
revoke all on public.billing_plans from public,anon,authenticated;
revoke all on public.organization_subscriptions from public,anon,authenticated;
grant select on public.billing_plans to authenticated;
grant select on public.organization_subscriptions to authenticated;
drop policy if exists billing_plans_authenticated_read on public.billing_plans;
create policy billing_plans_authenticated_read on public.billing_plans for select to authenticated using (is_active);
drop policy if exists organization_subscriptions_member_read on public.organization_subscriptions;
create policy organization_subscriptions_member_read on public.organization_subscriptions for select to authenticated
using ((select private.user_has_org_role(organization_id,'viewer')));
create or replace function private.create_default_organization_subscription()
returns trigger language plpgsql security definer set search_path=''
as $function$
begin
 insert into public.organization_subscriptions(organization_id,plan_code,billing_cycle,status,provider)
 values(new.id,'free','monthly','active','internal') on conflict(organization_id) do nothing;
 return new;
end;$function$;
revoke all on function private.create_default_organization_subscription() from public,anon,authenticated;
drop trigger if exists organizations_create_default_subscription on public.organizations;
create trigger organizations_create_default_subscription after insert on public.organizations
for each row execute function private.create_default_organization_subscription();
insert into public.organization_subscriptions(organization_id,plan_code,billing_cycle,status,provider)
select id,'free','monthly','active','internal' from public.organizations on conflict(organization_id) do nothing;
commit;
