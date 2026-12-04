create extension if not exists pg_cron;

create or replace function private.generate_sentiment_digests()
returns integer language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
 v_today date := (now() at time zone 'UTC')::date;
 v_week_start date := date_trunc('week',(now() at time zone 'UTC'))::date;
 v_start date; v_end date; v_user record;
 v_positive integer; v_negative integer; v_other integer; v_total integer;
 v_positive_enabled boolean; v_negative_enabled boolean;
 v_language text; v_title text; v_body text; v_inserted integer := 0;
begin
 for v_user in
  select om.user_id,om.organization_id,coalesce(up.sentiment_frequency,'weekly') frequency,
         coalesce(up.notification_preferences,'{}'::jsonb) prefs,coalesce(up.language,'en') language
  from public.organization_members om
  left join public.user_preferences up on up.user_id=om.user_id
  where coalesce(up.sentiment_frequency,'weekly') in ('daily','weekly')
 loop
  if v_user.frequency='weekly' then
   if extract(isodow from (now() at time zone 'UTC'))<>1 then continue; end if;
   v_start:=v_week_start-7; v_end:=v_week_start;
  else
   v_start:=v_today-1; v_end:=v_today;
  end if;
  v_positive_enabled:=coalesce((v_user.prefs->>'highPositive')::boolean,true);
  v_negative_enabled:=coalesce((v_user.prefs->>'highNegative')::boolean,true);
  select count(*) filter(where lower(coalesce(f.sentiment_label,''))='positive' and v_positive_enabled)::integer,
         count(*) filter(where lower(coalesce(f.sentiment_label,''))='negative' and v_negative_enabled)::integer,
         count(*)::integer
   into v_positive,v_negative,v_total
  from public.feedback f
  where f.organization_id=v_user.organization_id
    and coalesce(f.received_at,f.created_at)>=(v_start::timestamp at time zone 'UTC')
    and coalesce(f.received_at,f.created_at)<(v_end::timestamp at time zone 'UTC');
  v_other:=greatest(v_total-v_positive-v_negative,0);
  if v_total=0 then continue; end if;
  v_language:=case when v_user.language='pt' then 'pt' else 'en' end;
  if v_language='pt' then
   v_title:=case when v_user.frequency='daily' then 'Resumo diário de sentimento' else 'Resumo semanal de sentimento' end;
   v_body:=format('No período: %s feedbacks analisados, %s positivos, %s negativos e %s sem classificação positiva ou negativa.',v_total,v_positive,v_negative,v_other);
  else
   v_title:=case when v_user.frequency='daily' then 'Daily sentiment summary' else 'Weekly sentiment summary' end;
   v_body:=format('In this period: %s feedback items analyzed, %s positive, %s negative and %s without a positive or negative classification.',v_total,v_positive,v_negative,v_other);
  end if;
  insert into public.notifications(user_id,organization_id,category,event_type,title,body,metadata,dedupe_key)
  values(v_user.user_id,v_user.organization_id,'sentiment',
   case when v_user.frequency='daily' then 'sentiment_digest_daily' else 'sentiment_digest_weekly' end,
   v_title,v_body,jsonb_build_object('frequency',v_user.frequency,'period_start',v_start,'period_end',v_end,'total_feedback',v_total,'positive',v_positive,'negative',v_negative,'neutral_or_other',v_other,'timezone','UTC'),
   'sentiment-digest:'||v_user.frequency||':'||v_user.organization_id||':'||v_user.user_id||':'||v_start::text)
  on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  if found then v_inserted:=v_inserted+1; end if;
 end loop;
 return v_inserted;
end $$;

revoke all on function private.generate_sentiment_digests() from public, anon, authenticated;
drop trigger if exists notifications_on_high_sentiment on public.feedback;
select cron.unschedule(jobid) from cron.job where jobname='clarithmia-sentiment-digests';
select cron.schedule('clarithmia-sentiment-digests','0 12 * * *','select private.generate_sentiment_digests();');
