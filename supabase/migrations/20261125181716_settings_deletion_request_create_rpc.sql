create or replace function public.request_account_deletion()
returns boolean language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_user_id uuid := auth.uid(); v_email text;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select email into v_email from auth.users where id=v_user_id;
 if v_email is null then raise exception 'Account email unavailable' using errcode='P0002'; end if;
 insert into public.account_deletion_requests(user_id,confirmation_email,status,requested_at)
 values(v_user_id,v_email,'pending',now())
 on conflict(user_id) do update set confirmation_email=excluded.confirmation_email,status='pending',requested_at=now();
 return true;
end; $$;
revoke all on function public.request_account_deletion() from public,anon;
grant execute on function public.request_account_deletion() to authenticated;
