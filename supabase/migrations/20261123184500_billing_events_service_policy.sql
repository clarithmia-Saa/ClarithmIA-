begin;
drop policy if exists billing_events_service_role_all on public.billing_events;
create policy billing_events_service_role_all on public.billing_events
for all to service_role using (true) with check (true);
commit;