-- ClarithmIA external knowledge warehouse foundation
-- Scope: global, operational, tenant. Conversation context remains ephemeral.
-- Deliberately no vector extension or embedding dimension until PT/EN benchmark is complete.

create table public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_source_id text not null,
  name text not null,
  source_type text not null check (source_type in ('academic_index','official_documentation','other')),
  scope text not null default 'global' check (scope in ('global','operational','tenant')),
  organization_id text references public.organizations(id) on delete cascade,
  base_url text not null,
  api_base_url text,
  license_name text,
  license_url text,
  reuse_policy text not null default 'metadata_only'
    check (reuse_policy in ('metadata_only','abstract_allowed','full_text_allowed')),
  trust_level smallint not null default 3 check (trust_level between 1 and 5),
  status text not null default 'active' check (status in ('active','paused','disabled','error')),
  fetch_interval_hours integer not null default 168 check (fetch_interval_hours between 1 and 8760),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  next_check_at timestamptz,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_sources_scope_org_check
    check ((scope = 'tenant' and organization_id is not null) or (scope <> 'tenant' and organization_id is null)),
  constraint knowledge_sources_provider_external_unique unique (provider, external_source_id),
  constraint knowledge_sources_id_scope_org_unique unique (id, scope, organization_id)
);

create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null,
  scope text not null check (scope in ('global','operational','tenant')),
  organization_id text references public.organizations(id) on delete cascade,
  external_id text not null,
  canonical_url text not null,
  title text not null,
  abstract text,
  full_text text,
  authors jsonb not null default '[]'::jsonb,
  institution text,
  doi text,
  language text not null default 'und',
  published_at timestamptz,
  collected_at timestamptz not null default now(),
  source_updated_at timestamptz,
  license_name text,
  license_url text,
  reuse_policy text not null default 'metadata_only'
    check (reuse_policy in ('metadata_only','abstract_allowed','full_text_allowed')),
  content_hash text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active','superseded','withdrawn','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_documents_scope_org_check
    check ((scope = 'tenant' and organization_id is not null) or (scope <> 'tenant' and organization_id is null)),
  constraint knowledge_documents_source_scope_fk
    foreign key (source_id, scope, organization_id)
    references public.knowledge_sources(id, scope, organization_id) on delete cascade,
  constraint knowledge_documents_source_external_unique unique (source_id, external_id),
  constraint knowledge_documents_id_scope_org_unique unique (id, scope, organization_id),
  constraint knowledge_documents_reuse_content_check
    check (
      (reuse_policy = 'metadata_only' and full_text is null and abstract is null)
      or (reuse_policy = 'abstract_allowed' and full_text is null)
      or reuse_policy = 'full_text_allowed'
    )
);

create table public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.knowledge_documents(id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (length(btrim(content)) > 0),
  language text not null default 'und',
  token_count integer,
  content_hash text not null,
  search_vector tsvector generated always as (to_tsvector('simple'::regconfig, coalesce(content, ''))) stored,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint knowledge_chunks_document_index_unique unique (document_id, chunk_index),
  constraint knowledge_chunks_document_hash_unique unique (document_id, content_hash)
);

create table public.knowledge_ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.knowledge_sources(id) on delete set null,
  provider text not null,
  status text not null default 'running' check (status in ('running','succeeded','partial','failed','cancelled')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  records_seen integer not null default 0 check (records_seen >= 0),
  records_inserted integer not null default 0 check (records_inserted >= 0),
  records_updated integer not null default 0 check (records_updated >= 0),
  records_skipped integer not null default 0 check (records_skipped >= 0),
  error_count integer not null default 0 check (error_count >= 0),
  cursor jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  error_details jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index knowledge_sources_scope_status_idx
  on public.knowledge_sources (scope, status, next_check_at);
create index knowledge_sources_org_idx
  on public.knowledge_sources (organization_id) where organization_id is not null;
create index knowledge_documents_source_published_idx
  on public.knowledge_documents (source_id, published_at desc nulls last);
create index knowledge_documents_scope_org_status_idx
  on public.knowledge_documents (scope, organization_id, status);
create index knowledge_documents_doi_idx
  on public.knowledge_documents (doi) where doi is not null;
create index knowledge_chunks_search_vector_idx
  on public.knowledge_chunks using gin (search_vector);
create index knowledge_ingestion_runs_source_started_idx
  on public.knowledge_ingestion_runs (source_id, started_at desc);

alter table public.knowledge_sources enable row level security;
alter table public.knowledge_documents enable row level security;
alter table public.knowledge_chunks enable row level security;
alter table public.knowledge_ingestion_runs enable row level security;

revoke all on public.knowledge_sources, public.knowledge_documents,
  public.knowledge_chunks, public.knowledge_ingestion_runs from anon, authenticated;

grant select on public.knowledge_sources, public.knowledge_documents,
  public.knowledge_chunks to authenticated;
grant all on public.knowledge_sources, public.knowledge_documents,
  public.knowledge_chunks, public.knowledge_ingestion_runs to service_role;

create policy knowledge_sources_read_scoped
  on public.knowledge_sources for select to authenticated
  using (
    scope in ('global','operational')
    or (scope = 'tenant' and organization_id in (select private.current_user_org_ids()))
  );

create policy knowledge_documents_read_scoped
  on public.knowledge_documents for select to authenticated
  using (
    scope in ('global','operational')
    or (scope = 'tenant' and organization_id in (select private.current_user_org_ids()))
  );

create policy knowledge_chunks_read_scoped
  on public.knowledge_chunks for select to authenticated
  using (
    exists (
      select 1
      from public.knowledge_documents d
      where d.id = knowledge_chunks.document_id
        and (
          d.scope in ('global','operational')
          or (d.scope = 'tenant' and d.organization_id in (select private.current_user_org_ids()))
        )
    )
  );

-- Ingestion run history is service-role only; no authenticated policies are created.
comment on table public.knowledge_sources is
  'Registry of trusted external and tenant knowledge sources; credentials must never be stored in config.';
comment on table public.knowledge_documents is
  'Versioned bibliographic/document metadata with explicit content reuse policy and provenance.';
comment on table public.knowledge_chunks is
  'Searchable document excerpts; full text is stored only when the source license permits it.';
comment on table public.knowledge_ingestion_runs is
  'Service-only audit trail for incremental source collection and processing.';
