-- Return short, explicitly licensed abstract excerpts alongside bibliographic metadata.
-- Full text remains excluded. Both document and chunk provenance must independently
-- authorize abstract reuse under an explicit CC0/CC BY allowlist.

drop function if exists public.search_knowledge_evidence(text, text, integer);

create function public.search_knowledge_evidence(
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
  relevance real,
  license_name text,
  license_url text,
  reuse_policy text,
  evidence_chunks jsonb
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
      d.id, d.title, d.canonical_url, d.doi, d.published_at, d.authors,
      s.provider, s.name as source_name, d.scope,
      greatest(ts_rank_cd(d.search_vector, q.query),
        coalesce(max(ts_rank_cd(c.search_vector, q.query)), 0))::real as relevance,
      d.license_name, d.license_url, d.reuse_policy,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'chunkIndex', excerpt.chunk_index,
          'language', excerpt.language,
          'content', excerpt.content,
          'licenseName', d.license_name,
          'licenseUrl', d.license_url,
          'reusePolicy', d.reuse_policy,
          'contentType', 'licensed_abstract_excerpt'
        ) order by excerpt.rank desc, excerpt.chunk_index)
        from (
          select 0 as chunk_index, d.language,
            left(regexp_replace(coalesce(d.abstract, ''), '<[^>]+>', ' ', 'g'), 1200) as content,
            max(ts_rank_cd(c.search_vector, q.query)) as rank
          from public.knowledge_chunks c
          where c.document_id = d.id
            and c.search_vector @@ q.query
            and d.reuse_policy = 'abstract_allowed'
            and lower(btrim(coalesce(d.license_name, ''))) in
              ('cc0', 'cc0 1.0', 'cc by', 'cc by 2.0', 'cc by 2.5', 'cc by 3.0', 'cc by 4.0')
            and c.metadata ->> 'reusePolicy' = 'abstract_allowed'
            and lower(btrim(c.metadata ->> 'licenseName')) = lower(btrim(d.license_name))
          group by d.abstract, d.language
          order by rank desc
          limit 1
        ) excerpt
      ), '[]'::jsonb) as evidence_chunks
    from public.knowledge_documents d
    join public.knowledge_sources s on s.id = d.source_id
    cross join query_terms q
    left join public.knowledge_chunks c
      on c.document_id = d.id and c.search_vector @@ q.query
    where numnode(q.query) > 0
      and d.status = 'active'
      and (d.search_vector @@ q.query or c.id is not null)
      and (d.scope in ('global', 'operational')
        or (d.scope = 'tenant' and d.organization_id = p_organization_id))
    group by d.id, d.title, d.canonical_url, d.doi, d.published_at,
      d.authors, s.provider, s.name, d.scope, d.search_vector, q.query,
      d.license_name, d.license_url, d.reuse_policy
  )
  select * from ranked
  order by relevance desc, published_at desc nulls last
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;

revoke all on function public.search_knowledge_evidence(text, text, integer) from public, anon, authenticated;
grant execute on function public.search_knowledge_evidence(text, text, integer) to service_role;

comment on function public.search_knowledge_evidence(text, text, integer)
  is 'Service-role-only scoped full-text retrieval. Returns bibliographic metadata and at most two short excerpts per document only when document and chunk provenance explicitly permit abstract reuse under an allowlisted CC0/CC BY license. Never returns full text.';
