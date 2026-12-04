create or replace function public.cancel_account_deletion_request()
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_user_id uuid := auth.uid();
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 update public.account_deletion_requests set status='cancelled'
 where user_id=v_user_id and status='pending';
 if not found then raise exception 'No pending deletion request found' using errcode='P0002'; end if;
 return true;
end; $$;
revoke all on function public.cancel_account_deletion_request() from public,anon;
grant execute on function public.cancel_account_deletion_request() to authenticated;
