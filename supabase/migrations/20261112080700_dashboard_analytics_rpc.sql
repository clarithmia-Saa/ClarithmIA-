-- ClarithmIA Dashboard analytics read model.
-- SECURITY INVOKER preserves the existing tenant RLS policies.

create or replace function public.dashboard_analytics(
  p_organization_id text,
  p_from timestamptz,
  p_to timestamptz,
  p_source text default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set timezone = 'UTC'
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_organization_id is null or not exists (
    select 1
    from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = (select auth.uid())
  ) then
    raise exception 'Not authorized for this organization' using errcode = '42501';
  end if;

  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;

  if p_to - p_from > interval '366 days' then
    raise exception 'Date range cannot exceed 366 days' using errcode = '22023';
  end if;

  with filtered_feedback as (
    select f.id, f.created_at, f.sentiment_label, f.urgency_level
    from public.feedback f
    where f.organization_id = p_organization_id
      and f.created_at >= p_from
      and f.created_at < p_to
      and (p_source is null or f.source = p_source)
  ),
  kpis as (
    select
      count(*)::bigint as total_feedback,
      count(*) filter (where sentiment_label = 'positive')::bigint as positive_count,
      count(*) filter (where sentiment_label = 'neutral')::bigint as neutral_count,
      count(*) filter (where sentiment_label = 'negative')::bigint as negative_count,
      count(*) filter (where urgency_level in ('high', 'critical'))::bigint as high_urgency_count,
      count(*) filter (where urgency_level = 'critical')::bigint as critical_count
    from filtered_feedback
  ),
  daily as (
    select
      (date_trunc('day', created_at at time zone 'UTC'))::date as day,
      count(*)::bigint as total,
      count(*) filter (where sentiment_label = 'positive')::bigint as positive,
      count(*) filter (where sentiment_label = 'neutral')::bigint as neutral,
      count(*) filter (where sentiment_label = 'negative')::bigint as negative
    from filtered_feedback
    group by 1
  ),
  days as (
    select generate_series(
      (p_from at time zone 'UTC')::date,
      ((p_to - interval '1 microsecond') at time zone 'UTC')::date,
      interval '1 day'
    )::date as day
  ),
  integration_rows as (
    select
      oi.id,
      oi.provider,
      oi.display_name,
      oi.status,
      oi.last_sync_at,
      latest.status as latest_sync_status,
      latest.started_at as latest_sync_started_at,
      latest.finished_at as latest_sync_finished_at,
      coalesce(latest.records_fetched, 0) as latest_records_fetched,
      coalesce(latest.records_persisted, 0) as latest_records_persisted,
      latest.error_code as latest_sync_error_code
    from public.organization_integrations oi
    left join lateral (
      select r.status, r.started_at, r.finished_at, r.records_fetched,
             r.records_persisted, r.error_code
      from public.integration_sync_runs r
      where r.integration_id = oi.id
        and r.organization_id = oi.organization_id
      order by r.started_at desc
      limit 1
    ) latest on true
    where oi.organization_id = p_organization_id
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to, 'timezone', 'UTC'),
    'filters', jsonb_build_object('source', p_source),
    'kpis', jsonb_build_object(
      'total_feedback', k.total_feedback,
      'positive_percent', case when k.total_feedback = 0 then null
        else round((k.positive_count::numeric / k.total_feedback) * 100, 1) end,
      'high_urgency_count', k.high_urgency_count,
      'critical_count', k.critical_count
    ),
    'sentiment', jsonb_build_object(
      'positive', k.positive_count,
      'neutral', k.neutral_count,
      'negative', k.negative_count
    ),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', d.day,
        'total', coalesce(x.total, 0),
        'positive', coalesce(x.positive, 0),
        'neutral', coalesce(x.neutral, 0),
        'negative', coalesce(x.negative, 0)
      ) order by d.day)
      from days d
      left join daily x on x.day = d.day
    ), '[]'::jsonb),
    'integrations', jsonb_build_object(
      'total', (select count(*) from integration_rows),
      'connected', (select count(*) from integration_rows where status = 'connected'),
      'error', (select count(*) from integration_rows where status = 'error'),
      'pending', (select count(*) from integration_rows where status = 'pending'),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'provider', i.provider,
          'display_name', i.display_name,
          'status', i.status,
          'last_sync_at', i.last_sync_at,
          'latest_sync_status', i.latest_sync_status,
          'latest_sync_started_at', i.latest_sync_started_at,
          'latest_sync_finished_at', i.latest_sync_finished_at,
          'latest_records_fetched', i.latest_records_fetched,
          'latest_records_persisted', i.latest_records_persisted,
          'latest_sync_error_code', i.latest_sync_error_code
        ) order by i.display_name)
        from integration_rows i
      ), '[]'::jsonb)
    )
  )
  into v_result
  from kpis k;

  return v_result;
end;
$function$;

revoke all on function public.dashboard_analytics(text, timestamptz, timestamptz, text) from public;
revoke all on function public.dashboard_analytics(text, timestamptz, timestamptz, text) from anon;
grant execute on function public.dashboard_analytics(text, timestamptz, timestamptz, text) to authenticated;

comment on function public.dashboard_analytics(text, timestamptz, timestamptz, text)
is 'Returns tenant-scoped Dashboard KPIs, sentiment distribution, UTC daily series and integration/sync status for an authenticated organization member.';
