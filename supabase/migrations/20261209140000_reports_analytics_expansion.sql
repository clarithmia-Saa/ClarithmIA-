-- Reports MVP analytics read model.
-- SECURITY INVOKER keeps public.feedback RLS in force; no service-role access is used.

begin;

create or replace function public.reports_analytics(
  p_organization_id text,
  p_from timestamptz,
  p_to timestamptz,
  p_source text default null,
  p_channel text default null,
  p_sentiment text default null,
  p_category text default null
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
  if (select auth.uid()) is null then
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

  if p_source is not null and (char_length(p_source) > 100 or p_source ~ '[[:cntrl:]]') then
    raise exception 'Invalid source filter' using errcode = '22023';
  end if;
  if p_channel is not null and (char_length(p_channel) > 100 or p_channel ~ '[[:cntrl:]]') then
    raise exception 'Invalid channel filter' using errcode = '22023';
  end if;
  if p_category is not null and (char_length(p_category) > 100 or p_category ~ '[[:cntrl:]]') then
    raise exception 'Invalid category filter' using errcode = '22023';
  end if;
  if p_sentiment is not null and p_sentiment not in ('positive', 'neutral', 'negative') then
    raise exception 'Invalid sentiment filter' using errcode = '22023';
  end if;

  with filtered_feedback as (
    select f.id, f.created_at, f.sentiment_label, f.channel, f.source, f.category, f.topics, f.rating, f.analysis_details, f.urgency_level
    from public.feedback f
    where f.organization_id = p_organization_id
      and f.created_at >= p_from
      and f.created_at < p_to
      and (p_source is null or f.source = p_source)
      and (p_channel is null or f.channel = p_channel)
      and (p_sentiment is null or f.sentiment_label = p_sentiment)
      and (p_category is null or f.category = p_category)
  ),
  kpis as (
    select
      count(*)::bigint as total_feedback,
      count(*) filter (where urgency_level in ('high', 'critical'))::bigint as high_urgency_count,
      count(*) filter (where urgency_level = 'critical')::bigint as critical_count,
      count(*) filter (where rating is not null)::bigint as rating_coverage_count,
      count(*) filter (where analysis_details is not null)::bigint as structured_analysis_count
    from filtered_feedback
  ),
  sentiment_counts as (
    select
      count(*) filter (where sentiment_label = 'positive')::bigint as positive_count,
      count(*) filter (where sentiment_label = 'neutral')::bigint as neutral_count,
      count(*) filter (where sentiment_label = 'negative')::bigint as negative_count,
      count(*) filter (where sentiment_label = 'mixed')::bigint as mixed_count
    from filtered_feedback
  ),
  daily as (
    select
      (f.created_at at time zone 'UTC')::date as day,
      count(*)::bigint as total,
      count(*) filter (where f.sentiment_label = 'positive')::bigint as positive,
      count(*) filter (where f.sentiment_label = 'neutral')::bigint as neutral,
      count(*) filter (where f.sentiment_label = 'negative')::bigint as negative,
      count(*) filter (where f.sentiment_label = 'mixed')::bigint as mixed
    from filtered_feedback f
    group by 1
  ),
  days as (
    select generate_series(
      date_trunc('day', p_from at time zone 'UTC'),
      date_trunc('day', (p_to - interval '1 microsecond') at time zone 'UTC'),
      interval '1 day'
    )::date as day
  ),
  resolution_metrics as (
    select
      count(*) filter (where s.feedback_id is not null)::bigint as tracked_feedback_count,
      count(*) filter (where s.is_resolved)::bigint as resolved_feedback_count,
      count(*) filter (where s.feedback_id is not null and not s.is_resolved)::bigint as unresolved_tracked_feedback_count,
      percentile_cont(0.5) within group (
        order by extract(epoch from (s.resolved_at - f.created_at)) / 3600.0
      ) filter (where s.is_resolved and s.resolved_at is not null and s.resolved_at >= f.created_at) as median_resolution_hours
    from filtered_feedback f
    left join public.inbox_feedback_state s
      on s.organization_id = p_organization_id and s.feedback_id = f.id
  ),
  ticket_metrics as (
    select
      count(t.id)::bigint as total_tickets,
      count(t.id) filter (where t.status = 'open')::bigint as open_tickets,
      count(t.id) filter (where t.status = 'in_progress')::bigint as in_progress_tickets,
      count(t.id) filter (where t.status = 'waiting')::bigint as waiting_tickets,
      count(t.id) filter (where t.status = 'resolved')::bigint as resolved_tickets,
      count(t.id) filter (where t.status = 'closed')::bigint as closed_tickets
    from filtered_feedback f
    left join public.inbox_tickets t
      on t.organization_id = p_organization_id and t.feedback_id = f.id
  ),
  urgency_levels(level, sort_order) as (
    values ('low', 1), ('medium', 2), ('high', 3), ('critical', 4)
  ),
  urgency_counts as (
    select l.level, l.sort_order, count(f.urgency_level)::bigint as count
    from urgency_levels l
    left join filtered_feedback f on f.urgency_level = l.level
    group by l.level, l.sort_order
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to, 'timezone', 'UTC'),
    'filters', jsonb_build_object(
      'source', p_source,
      'channel', p_channel,
      'sentiment', p_sentiment,
      'category', p_category
    ),
    'kpis', jsonb_build_object(
      'total_feedback', k.total_feedback,
      'high_urgency_count', k.high_urgency_count,
      'critical_count', k.critical_count,
      'rating_coverage_count', k.rating_coverage_count,
      'structured_analysis_count', k.structured_analysis_count
    ),
    'sentiment_distribution', jsonb_build_object(
      'positive', jsonb_build_object(
        'count', s.positive_count,
        'percent', case when k.total_feedback = 0 then null
          else round((s.positive_count::numeric / k.total_feedback) * 100, 1) end
      ),
      'neutral', jsonb_build_object(
        'count', s.neutral_count,
        'percent', case when k.total_feedback = 0 then null
          else round((s.neutral_count::numeric / k.total_feedback) * 100, 1) end
      ),
      'negative', jsonb_build_object(
        'count', s.negative_count,
        'percent', case when k.total_feedback = 0 then null
          else round((s.negative_count::numeric / k.total_feedback) * 100, 1) end
      ),
      'mixed', jsonb_build_object(
        'count', s.mixed_count,
        'percent', case when k.total_feedback = 0 then null
          else round((s.mixed_count::numeric / k.total_feedback) * 100, 1) end
      )
    ),
    'channel_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'channel', c.channel,
        'count', c.count,
        'percent', case when k.total_feedback = 0 then null
          else round((c.count::numeric / k.total_feedback) * 100, 1) end
      ) order by c.count desc, c.channel asc)
      from (
        select f.channel, count(*)::bigint as count
        from filtered_feedback f
        group by f.channel
      ) c
    ), '[]'::jsonb),
    'source_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'source', s.source, 'count', s.count,
        'percent', case when k.total_feedback = 0 then null
          else round((s.count::numeric / k.total_feedback) * 100, 1) end
      ) order by s.count desc, s.source asc)
      from (
        select f.source, count(*)::bigint as count
        from filtered_feedback f group by f.source
      ) s
    ), '[]'::jsonb),
    'category_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category', c.category, 'count', c.count,
        'percent', case when k.total_feedback = 0 then null
          else round((c.count::numeric / k.total_feedback) * 100, 1) end
      ) order by c.count desc, c.category asc)
      from (
        select f.category, count(*)::bigint as count
        from filtered_feedback f group by f.category
      ) c
    ), '[]'::jsonb),
    'topic_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'topic', t.topic, 'count', t.count,
        'percent', case when k.total_feedback = 0 then null
          else round((t.count::numeric / k.total_feedback) * 100, 1) end
      ) order by t.count desc, t.topic asc)
      from (
        select topics.topic, count(distinct f.id)::bigint as count
        from filtered_feedback f
        cross join lateral jsonb_array_elements_text(
          case when jsonb_typeof(f.topics) = 'array' then f.topics else '[]'::jsonb end
        ) as topics(topic)
        where nullif(btrim(topics.topic), '') is not null
        group by topics.topic
      ) t
    ), '[]'::jsonb),
    'inbox_resolution', jsonb_build_object(
      'tracked_feedback_count', r.tracked_feedback_count,
      'resolved_feedback_count', r.resolved_feedback_count,
      'unresolved_tracked_feedback_count', r.unresolved_tracked_feedback_count,
      'resolution_rate_tracked_percent', case when r.tracked_feedback_count = 0 then null
        else round((r.resolved_feedback_count::numeric / r.tracked_feedback_count) * 100, 1) end,
      'median_resolution_hours', case when r.median_resolution_hours is null then null
        else round(r.median_resolution_hours::numeric, 1) end
    ),
    'tickets', jsonb_build_object(
      'total', t.total_tickets,
      'open', t.open_tickets,
      'in_progress', t.in_progress_tickets,
      'waiting', t.waiting_tickets,
      'resolved', t.resolved_tickets,
      'closed', t.closed_tickets
    ),
    'data_coverage', jsonb_build_object(
      'rating_count', k.rating_coverage_count,
      'rating_missing_count', k.total_feedback - k.rating_coverage_count,
      'structured_analysis_count', k.structured_analysis_count,
      'structured_analysis_missing_count', k.total_feedback - k.structured_analysis_count,
      'rating_status', 'coverage_only_scale_unverified',
      'structured_analysis_status', 'coverage_only_not_customer_satisfaction'
    ),
    'urgency_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'level', u.level,
        'count', u.count,
        'percent', case when k.total_feedback = 0 then null
          else round((u.count::numeric / k.total_feedback) * 100, 1) end
      ) order by u.sort_order)
      from urgency_counts u
    ), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', d.day,
        'total', coalesce(x.total, 0),
        'positive', coalesce(x.positive, 0),
        'neutral', coalesce(x.neutral, 0),
        'negative', coalesce(x.negative, 0),
        'mixed', coalesce(x.mixed, 0)
      ) order by d.day)
      from days d
      left join daily x on x.day = d.day
    ), '[]'::jsonb),
    'availability', jsonb_build_object(
      'nps', 'blocked_unverified_rating_scale',
      'problem_resolution', 'blocked_missing_resolution_lifecycle'
    )
  )
  into v_result
  from kpis k
  cross join sentiment_counts s
  cross join resolution_metrics r
  cross join ticket_metrics t;

  return v_result;
end;
$function$;

revoke all on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) from public;
revoke all on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) from anon;
grant execute on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) to authenticated;

comment on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text)
is 'Returns tenant-scoped Reports MVP metrics from real feedback rows, with UTC daily trend, sentiment/source/channel/category/topic/urgency distributions, rating and structured-analysis coverage (not satisfaction scores), filters, and explicit future-metric availability. SECURITY INVOKER preserves feedback RLS.';

commit;

      'rating_count', k.rating_coverage_count,
      'rating_missing_count', k.total_feedback - k.rating_coverage_count,
      'structured_analysis_count', k.structured_analysis_count,
      'structured_analysis_missing_count', k.total_feedback - k.structured_analysis_count,
      'rating_status', 'coverage_only_scale_unverified',
      'structured_analysis_status', 'coverage_only_not_customer_satisfaction'
    ),
    'urgency_distribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'level', u.level,
        'count', u.count,
        'percent', case when k.total_feedback = 0 then null
          else round((u.count::numeric / k.total_feedback) * 100, 1) end
      ) order by u.sort_order)
      from urgency_counts u
    ), '[]'::jsonb),
    'trend', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', d.day,
        'total', coalesce(x.total, 0),
        'positive', coalesce(x.positive, 0),
        'neutral', coalesce(x.neutral, 0),
        'negative', coalesce(x.negative, 0),
        'mixed', coalesce(x.mixed, 0)
      ) order by d.day)
      from days d
      left join daily x on x.day = d.day
    ), '[]'::jsonb),
    'availability', jsonb_build_object(
      'nps', 'blocked_unverified_rating_scale',
      'problem_resolution', 'blocked_missing_resolution_lifecycle'
    )
  )
  into v_result
  from kpis k
  cross join sentiment_counts s;

  return v_result;
end;
$function$;

revoke all on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) from public;
revoke all on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) from anon;
grant execute on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text) to authenticated;

comment on function public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text)
is 'Returns tenant-scoped Reports MVP metrics from real feedback rows, with UTC daily trend, sentiment/source/channel/category/topic/urgency distributions, rating and structured-analysis coverage (not satisfaction scores), filters, and explicit future-metric availability. SECURITY INVOKER preserves feedback RLS.';

commit;
