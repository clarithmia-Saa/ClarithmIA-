
create or replace function public.inbox_record_ticket_activity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_event text;
declare v_details jsonb;
begin
  if tg_op = 'INSERT' then
    v_event := 'created';
    v_details := jsonb_build_object('status', new.status, 'priority', new.priority, 'category', new.category);
    insert into public.inbox_ticket_activity(organization_id,ticket_id,actor_id,event_type,details)
    values(new.organization_id,new.id,auth.uid(),'created',v_details);
    insert into public.inbox_activity(organization_id,feedback_id,actor_id,event_type,details)
    values(new.organization_id,new.feedback_id,auth.uid(),'state_updated',jsonb_build_object('action','ticket_created','ticket_id',new.id,'ticket_number',new.ticket_number));
    return new;
  end if;
  v_event := case
    when old.status is distinct from new.status and new.status = 'resolved' then 'resolved'
    when old.status is distinct from new.status and old.status in ('resolved','closed') and new.status in ('open','in_progress','waiting') then 'reopened'
    when old.status is distinct from new.status and new.status = 'closed' then 'closed'
    when old.status is distinct from new.status then 'status_changed'
    when old.priority is distinct from new.priority then 'priority_changed'
    when old.assigned_team is distinct from new.assigned_team or old.assigned_user_id is distinct from new.assigned_user_id then 'assigned'
    else 'updated'
  end;
  v_details := jsonb_build_object(
    'previous_status',old.status,'status',new.status,
    'previous_priority',old.priority,'priority',new.priority,
    'previous_team',old.assigned_team,'team',new.assigned_team,
    'previous_assignee',old.assigned_user_id,'assignee',new.assigned_user_id
  );
  insert into public.inbox_ticket_activity(organization_id,ticket_id,actor_id,event_type,details)
  values(new.organization_id,new.id,auth.uid(),v_event,v_details);
  return new;
end;
$$;

create or replace function public.inbox_record_ticket_comment_activity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.inbox_ticket_activity(organization_id,ticket_id,actor_id,event_type,details)
  values(new.organization_id,new.ticket_id,new.author_id,'comment_added',jsonb_build_object('comment_id',new.id));
  return new;
end;
$$;

create or replace function public.inbox_record_feedback_note_activity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  insert into public.inbox_activity(organization_id,feedback_id,actor_id,event_type,details)
  values(new.organization_id,new.feedback_id,new.author_id,'comment_added',jsonb_build_object('comment_id',new.id,'visibility','internal'));
  return new;
end;
$$;

create or replace function public.inbox_record_reply_activity()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare v_event text;
begin
  v_event := case new.status
    when 'sent' then 'reply_sent'
    when 'failed' then 'reply_failed'
    when 'cancelled' then 'reply_cancelled'
    else 'reply_drafted'
  end;
  insert into public.inbox_activity(organization_id,feedback_id,actor_id,event_type,details)
  values(new.organization_id,new.feedback_id,new.author_id,v_event,jsonb_build_object('reply_id',new.id,'reply_type',new.reply_type,'status',new.status));
  return new;
end;
$$;

drop trigger if exists inbox_ticket_activity_after_write on public.inbox_tickets;
create trigger inbox_ticket_activity_after_write after insert or update on public.inbox_tickets
for each row execute function public.inbox_record_ticket_activity();
drop trigger if exists inbox_ticket_comment_activity_after_insert on public.inbox_ticket_comments;
create trigger inbox_ticket_comment_activity_after_insert after insert on public.inbox_ticket_comments
for each row execute function public.inbox_record_ticket_comment_activity();
drop trigger if exists inbox_feedback_note_activity_after_insert on public.inbox_internal_comments;
create trigger inbox_feedback_note_activity_after_insert after insert on public.inbox_internal_comments
for each row execute function public.inbox_record_feedback_note_activity();
drop trigger if exists inbox_reply_activity_after_write on public.inbox_replies;
create trigger inbox_reply_activity_after_write after insert or update of status on public.inbox_replies
for each row execute function public.inbox_record_reply_activity();

revoke all on function public.inbox_record_ticket_activity() from public, anon;
revoke all on function public.inbox_record_ticket_comment_activity() from public, anon;
revoke all on function public.inbox_record_feedback_note_activity() from public, anon;
revoke all on function public.inbox_record_reply_activity() from public, anon;
