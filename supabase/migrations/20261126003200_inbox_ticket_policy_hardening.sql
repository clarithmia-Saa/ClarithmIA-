
drop policy if exists inbox_tickets_write_editor on public.inbox_tickets;
drop policy if exists inbox_tickets_insert_editor on public.inbox_tickets;
drop policy if exists inbox_tickets_update_editor on public.inbox_tickets;
drop policy if exists inbox_tickets_delete_editor on public.inbox_tickets;

create policy inbox_tickets_insert_editor on public.inbox_tickets for insert to authenticated
with check (
  private.user_has_org_role(organization_id,'editor')
  and created_by=(select auth.uid())
  and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id)
);
create policy inbox_tickets_update_editor on public.inbox_tickets for update to authenticated
using (
  private.user_has_org_role(organization_id,'editor')
  and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id)
)
with check (
  private.user_has_org_role(organization_id,'editor')
  and exists(select 1 from public.feedback f where f.id=feedback_id and f.organization_id=inbox_tickets.organization_id)
);
create policy inbox_tickets_delete_editor on public.inbox_tickets for delete to authenticated
using (private.user_has_org_role(organization_id,'admin'));

create or replace function public.inbox_protect_ticket_identity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.feedback_id is distinct from old.feedback_id
    or new.ticket_number is distinct from old.ticket_number
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at then
    raise exception 'Ticket identity fields are immutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists inbox_ticket_identity_guard on public.inbox_tickets;
create trigger inbox_ticket_identity_guard before update on public.inbox_tickets
for each row execute function public.inbox_protect_ticket_identity();
revoke all on function public.inbox_protect_ticket_identity() from public, anon;
