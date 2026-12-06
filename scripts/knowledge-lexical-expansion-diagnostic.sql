-- ClarithmIA Knowledge Warehouse: controlled PT -> EN lexical diagnostic
-- Read-only diagnostic. Run independently in TEST and PRIMARY SQL editors.
-- This does NOT replace search_knowledge_evidence and does NOT change production retrieval.
-- Keep the query expressions fixed while reviewing title/DOI judgments.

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
        coalesce(
          nullif(lower(btrim(doi)), ''),
          lower(regexp_replace(title, '[^a-zA-Z0-9]+', '', 'g'))
        )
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
)
select
  query_id,
  position,
  title,
  doi,
  round(score::numeric, 6) as score
from top_results
where position <= 8
order by query_id, position;

-- Record the result rows from each database and compare exact query_id,
-- position, DOI/title and score. Review relevance labels independently;
-- lexical match and score are not ground-truth relevance.
