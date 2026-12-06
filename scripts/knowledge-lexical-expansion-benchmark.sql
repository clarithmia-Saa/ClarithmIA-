-- ClarithmIA Knowledge Warehouse: graded lexical-expansion benchmark
-- Read-only. Run separately against TEST and PRIMARY, then compare outputs.
-- The query expansion is a controlled PT -> EN concept mapping, not translation.
-- Relevance grades are preliminary title-level judgments: 3=direct, 2=partial, 1=weak, 0=explicitly irrelevant.
-- Review/expand judgments before using these metrics as a release gate.
-- Does not modify search_knowledge_evidence or any production retrieval path.

with cases(id, query) as (
  values
    ('pt-customer-measurement', to_tsquery('simple',
      '(customer|client) & (experience|satisfaction) & (measure|measurement|metric)')),
    ('pt-patient-quality', to_tsquery('simple',
      'patient & (satisfaction|experience) & (hospital|healthcare|service)')),
    ('pt-digital-feedback', to_tsquery('simple',
      'patient & (feedback|comment|survey) & (digital|platform|online)')),
    ('pt-customer-journey', to_tsquery('simple',
      '(customer|client) & (journey|touchpoint) & (experience|digital|online)'))
),
judgments(query_id, doi, grade) as (
  values
    -- Grades are preliminary title-level judgments: 3=direct, 2=partial, 1=weak, 0=explicitly irrelevant.
    ('pt-customer-measurement', '10.2501/ijmr-2013-021', 3),
    ('pt-patient-quality', '10.7748/nm.2026.e2222', 2),
    ('pt-patient-quality', '10.1002/msc.70272', 1),
    ('pt-patient-quality', '10.3390/jcm15176775', 2),
    ('pt-patient-quality', '10.2147/jhl.s659801', 1),
    ('pt-patient-quality', '10.3389/fpubh.2026.1977125', 3),
    ('pt-patient-quality', '10.1093/jalm/jfag165', 2),
    ('pt-patient-quality', '10.5811/westjem.62128', 2),
    ('pt-patient-quality', '10.20944/preprints202609.1238.v1', 2),
    ('pt-digital-feedback', '10.1371/journal.pone.0360416', 3),
    ('pt-digital-feedback', '10.2147/jhl.s659801', 2),
    ('pt-digital-feedback', '10.1093/jalm/jfag165', 0),
    ('pt-customer-journey', '10.1509/jm.15.0420', 3),
    ('pt-customer-journey', '10.1111/ijcs.12966', 2)
),
ranked as (
  select
    c.id as query_id,
    d.id as document_id,
    d.title,
    d.doi,
    d.published_at,
    greatest(
      ts_rank_cd(d.search_vector, c.query),
      coalesce(max(ts_rank_cd(k.search_vector, c.query)), 0)
    )::real as score
  from cases c
  join public.knowledge_documents d
    on d.status = 'active'
   and d.scope in ('global', 'operational')
  left join public.knowledge_chunks k
    on k.document_id = d.id
   and k.search_vector @@ c.query
  where numnode(c.query) > 0
    and (d.search_vector @@ c.query or k.id is not null)
  group by c.id, d.id, d.title, d.doi, d.published_at, d.search_vector, c.query
),
deduplicated as (
  select *,
    row_number() over (
      partition by query_id,
        coalesce(nullif(lower(btrim(doi)), ''),
          lower(regexp_replace(title, '[^a-zA-Z0-9]+', '', 'g')))
      order by score desc, published_at desc nulls last
    ) as duplicate_rank
  from ranked
),
top_results as (
  select *,
    row_number() over (
      partition by query_id
      order by score desc, published_at desc nulls last, document_id
    ) as position
  from deduplicated
  where duplicate_rank = 1
),
graded as (
  select
    c.id as query_id,
    t.position,
    t.title,
    t.doi,
    j.grade as grade,
    t.score
  from cases c
  left join top_results t
    on t.query_id = c.id and t.position <= 5
  left join judgments j
    on j.query_id = c.id and lower(j.doi) = lower(t.doi)
),
judgment_totals as (
  select query_id, count(*) filter (where grade > 0) as relevant_judgments
  from judgments
  group by query_id
),
metrics as (
  select
    c.id as query_id,
    count(g.position) as returned_at_5,
    count(*) filter (where g.grade > 0) as relevant_at_5,
    count(g.position) filter (where g.grade is not null) as judged_at_5,
    count(g.position) filter (where g.grade is null) as unjudged_at_5,
    coalesce(max(1.0 / g.position) filter (where g.grade > 0), 0) as reciprocal_rank,
    coalesce(sum((power(2.0, g.grade) - 1) * ln(2.0) / ln(g.position + 1.0))
      filter (where g.grade is not null), 0) as dcg,
    coalesce(jt.relevant_judgments, 0) as relevant_judgments
  from cases c
  left join graded g on g.query_id = c.id
  left join judgment_totals jt on jt.query_id = c.id
  group by c.id, jt.relevant_judgments
),
ideal as (
  select c.id as query_id,
    coalesce(sum((power(2.0, x.grade) - 1) * ln(2.0) / ln(x.position + 1.0)), 0) as idcg
  from cases c
  left join (
    select query_id, grade,
      row_number() over (partition by query_id order by grade desc) as position
    from judgments
  ) x on x.query_id = c.id and x.position <= 5
  group by c.id
)
select
  m.query_id,
  m.returned_at_5,
  m.relevant_at_5,
  m.judged_at_5,
  m.unjudged_at_5,
  round((m.judged_at_5::numeric / 5), 4) as judgment_coverage_at_5,
  round((m.relevant_at_5::numeric / 5), 4) as precision_at_5_lower_bound,
  round((m.relevant_at_5::numeric / nullif(m.relevant_judgments, 0)), 4) as recall_at_5,
  round(m.reciprocal_rank::numeric, 4) as mrr,
  round((m.dcg / nullif(i.idcg, 0))::numeric, 4) as ndcg_at_5,
  m.relevant_judgments
from metrics m
join ideal i on i.query_id = m.query_id
order by m.query_id;

-- Inspect ranked rows with the diagnostic SQL file when a metric needs review.
-- Unjudged results remain NULL (not assumed irrelevant). Precision is a lower bound;
-- nDCG uses judged results only and is not comparable until judgment coverage is adequate.
