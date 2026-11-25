drop policy if exists account_deletion_request_update_self on public.account_deletion_requests;
create policy account_deletion_request_update_self on public.account_deletion_requests
for update to authenticated
using (user_id=(select auth.uid()) and status in ('pending','cancelled'))
with check (user_id=(select auth.uid()) and status in ('pending','cancelled'));
