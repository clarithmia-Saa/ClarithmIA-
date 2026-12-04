-- Full-text retrieval over reusable bibliographic metadata and licensed chunks.
-- No vector extension or embedding dimension is assumed in this phase.

alter table public.knowledge_documents
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('simple'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(authors::text, '')), 'B') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(institution, '')), 'B') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(doi, '')), 'C') ||
    setweight(to_tsvector('simple'::regconfig, coalesce(metadata::text, '')), 'C')
  ) stored;

create index if not exists knowledge_documents_search_vector_idx
  on public.knowledge_documents using gin (search_vector);

create or replace function public.search_knowledge_evidence(
  p_query text,
  p_organization_id text,
  p_limit integer default 8
)
returns table (
  id uuid,
  title text,
  canonical_url text,
  doi text,
  published_at timestamptz,
  authors jsonb,
  provider text,
  source_name text,
  scope text,
  relevance real
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with query_terms as (
    select websearch_to_tsquery('simple'::regconfig, coalesce(nullif(btrim(p_query), ''), '')) as query
  ),
  ranked as (
    select
      d.id,
      d.title,
      d.canonical_url,
      d.doi,
      d.published_at,
      d.authors,
      s.provider,
      s.name as source_name,
      d.scope,
      greatest(
        ts_rank_cd(d.search_vector, q.query),
        coalesce(max(ts_rank_cd(c.search_vector, q.query)), 0)
      )::real as relevance
    from public.knowledge_documents d
    join public.knowledge_sources s on s.id = d.source_id
    cross join query_terms q
    left join public.knowledge_chunks c
      on c.document_id = d.id and c.search_vector @@ q.query
    where numnode(q.query) > 0
      and d.status = 'active'
      and (
        d.search_vector @@ q.query
        or c.id is not null
      )
      and (
        d.scope in ('global', 'operational')
        or (d.scope = 'tenant' and d.organization_id = p_organization_id)
      )
    group by d.id, d.title, d.canonical_url, d.doi, d.published_at,
      d.authors, s.provider, s.name, d.scope, d.search_vector, q.query
  )
  select * from ranked
  order by relevance desc, published_at desc nulls last
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;

revoke all on function public.search_knowledge_evidence(text, text, integer) from public, anon, authenticated;
grant execute on function public.search_knowledge_evidence(text, text, integer) to service_role;

comment on function public.search_knowledge_evidence(text, text, integer)
  is 'Service-role-only full-text retrieval over global, operational and explicitly scoped tenant knowledge; embeddings are intentionally deferred.';
