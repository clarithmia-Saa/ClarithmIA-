-- Keep pending AI reply suggestions synchronized with the authoritative draft.
-- The draft row lock serializes suggestion creation against concurrent human edits.

create or replace function public.sync_pending_reply_suggestion_from_draft()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  authoritative_body text;
  authoritative_model text;
begin
  if new.suggestion_type <> 'reply' or new.status <> 'pending' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.organization_id || ':' || new.feedback_id::text, 0));

  select r.body, nullif(r.context_snapshot ->> 'model', '')
    into authoritative_body, authoritative_model
  from public.inbox_replies r
  where r.organization_id = new.organization_id
    and r.feedback_id = new.feedback_id
    and r.reply_type = 'ai_recommended'
    and r.status = 'draft'
  order by r.updated_at desc, r.created_at desc
  limit 1;

  if found then
    new.payload := jsonb_set(coalesce(new.payload, '{}'::jsonb), '{reply}', to_jsonb(authoritative_body), true);
    new.model_name := coalesce(authoritative_model, new.model_name);
  end if;

  return new;
end;
$function$;

drop trigger if exists inbox_ai_suggestion_sync_from_draft on public.inbox_ai_suggestions;
create trigger inbox_ai_suggestion_sync_from_draft
before insert or update on public.inbox_ai_suggestions
for each row execute function public.sync_pending_reply_suggestion_from_draft();

create or replace function public.sync_pending_reply_suggestions_after_draft_edit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if new.reply_type = 'ai_recommended'
     and new.status = 'draft'
     and (old.body is distinct from new.body
       or old.context_snapshot is distinct from new.context_snapshot) then
    perform pg_advisory_xact_lock(hashtextextended(new.organization_id || ':' || new.feedback_id::text, 0));

    update public.inbox_ai_suggestions s
    set payload = jsonb_set(coalesce(s.payload, '{}'::jsonb), '{reply}', to_jsonb(new.body), true),
        model_name = coalesce(nullif(new.context_snapshot ->> 'model', ''), s.model_name)
    where s.organization_id = new.organization_id
      and s.feedback_id = new.feedback_id
      and s.suggestion_type = 'reply'
      and s.status = 'pending';
  end if;

  return new;
end;
$function$;

drop trigger if exists inbox_reply_sync_pending_suggestions on public.inbox_replies;
create trigger inbox_reply_sync_pending_suggestions
after update on public.inbox_replies
for each row execute function public.sync_pending_reply_suggestions_after_draft_edit();

comment on function public.sync_pending_reply_suggestion_from_draft() is
  'Serializes pending reply suggestion writes against the authoritative AI draft and copies its latest body/model.';
comment on function public.sync_pending_reply_suggestions_after_draft_edit() is
  'Keeps pending reply suggestions synchronized when a human edits an AI-recommended draft.';
