create or replace function public.check_account_deletion(p_user_id uuid,p_delete_workspace_ids text[] default '{}'::text[])
returns jsonb language plpgsql security definer set search_path=public,auth,pg_temp as $$
declare v_blockers jsonb; v_invalid text[];
begin
 if p_user_id is null then raise exception 'User id is required' using errcode='22023'; end if;
 if not exists(select 1 from auth.users where id=p_user_id) then return jsonb_build_object('ok',true,'already_deleted',true); end if;
 if not exists(select 1 from public.account_deletion_requests where user_id=p_user_id and status='pending') then return jsonb_build_object('ok',false,'code','DELETION_REQUEST_REQUIRED'); end if;
 select array_agg(x) into v_invalid from unnest(coalesce(p_delete_workspace_ids,'{}'::text[])) x
 where not exists(select 1 from public.organization_members m where m.user_id=p_user_id and m.role='admin' and m.organization_id=x);
 if coalesce(array_length(v_invalid,1),0)>0 then return jsonb_build_object('ok',false,'code','INVALID_WORKSPACE_SELECTION'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('organization_id',o.id,'organization_name',o.name) order by o.name),'[]'::jsonb) into v_blockers
 from public.organization_members mine join public.organizations o on o.id=mine.organization_id
 where mine.user_id=p_user_id and mine.role='admin'
 and not (mine.organization_id=any(coalesce(p_delete_workspace_ids,'{}'::text[])))
 and not exists(select 1 from public.organization_members other_admin where other_admin.organization_id=mine.organization_id and other_admin.role='admin' and other_admin.user_id<>p_user_id);
 if jsonb_array_length(v_blockers)>0 then return jsonb_build_object('ok',false,'code','WORKSPACE_ADMIN_TRANSFER_REQUIRED','organizations',v_blockers); end if;
 return jsonb_build_object('ok',true,'already_deleted',false);
end; $$;
revoke all on function public.check_account_deletion(uuid,text[]) from public,anon,authenticated;
grant execute on function public.check_account_deletion(uuid,text[]) to service_role;
