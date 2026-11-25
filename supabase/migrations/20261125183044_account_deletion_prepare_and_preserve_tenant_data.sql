-- Version recorded in the test project's Supabase migration history.
-- Permanent account deletion, preserving shared organization data.
create or replace function public.prepare_account_deletion(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,auth,pg_temp
as $$
declare
  v_blockers jsonb;
  v_archived integer := 0;
  v_invites integer := 0;
  v_oauth integer := 0;
  v_preferences integer := 0;
  v_memberships integer := 0;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode='22023';
  end if;

  if not exists (select 1 from auth.users where id=p_user_id) then
    return jsonb_build_object('ok',true,'already_deleted',true);
  end if;

  if not exists (
    select 1 from public.account_deletion_requests
    where user_id=p_user_id and status='pending'
  ) then
    return jsonb_build_object('ok',false,'code','DELETION_REQUEST_REQUIRED');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'organization_id',o.id,
    'organization_name',o.name
  ) order by o.name),'[]'::jsonb)
  into v_blockers
  from public.organization_members mine
  join public.organizations o on o.id=mine.organization_id
  where mine.user_id=p_user_id
    and not exists (
      select 1 from public.organization_members other_admin
      where other_admin.organization_id=mine.organization_id
        and other_admin.role='admin'
        and other_admin.user_id<>p_user_id
    );

  if jsonb_array_length(v_blockers)>0 then
    return jsonb_build_object(
      'ok',false,
      'code','WORKSPACE_ADMIN_TRANSFER_REQUIRED',
      'organizations',v_blockers
    );
  end if;

  delete from public.organization_member_archive
   where user_id=p_user_id or removed_by=p_user_id;
  get diagnostics v_archived = row_count;

  delete from public.organization_invites where invited_by=p_user_id;
  get diagnostics v_invites = row_count;

  delete from public.oauth_authorization_states where user_id=p_user_id;
  get diagnostics v_oauth = row_count;

  delete from public.user_preferences where user_id=p_user_id;
  get diagnostics v_preferences = row_count;

  delete from public.organization_members where user_id=p_user_id;
  get diagnostics v_memberships = row_count;

  return jsonb_build_object(
    'ok',true,
    'already_deleted',false,
    'removed',jsonb_build_object(
      'archived_members',v_archived,
      'invitations',v_invites,
      'oauth_states',v_oauth,
      'preferences',v_preferences,
      'organization_memberships',v_memberships
    )
  );
end;
$$;

revoke all on function public.prepare_account_deletion(uuid) from public,anon,authenticated;
grant execute on function public.prepare_account_deletion(uuid) to service_role;
