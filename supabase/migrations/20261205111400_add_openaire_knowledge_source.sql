-- Register OpenAIRE Graph as a free, unauthenticated, multidisciplinary metadata source.
-- OpenAIRE aggregates records from multiple providers; record-level rights vary.
-- Keep it paused until its API contract and record-level reuse rights are validated.
-- Store bibliographic metadata only; no abstracts or full text are ingested.
insert into public.knowledge_sources
(provider, external_source_id, name, source_type, scope, base_url, api_base_url,
 license_name, license_url, reuse_policy, trust_level, status, fetch_interval_hours, next_check_at, config)
values
('openaire','openaire-graph-v4','OpenAIRE Graph public API','academic_index','global',
 'https://graph.openaire.eu/','https://api.openaire.eu/graph/v4/',
 'Underlying record rights vary; metadata-only reuse pending record-level review',null,
 'metadata_only',4,'paused',168,now(),
 '{"priority":"secondary","apiVersion":"v4","authentication":"not_required_for_public_access","rightsReviewRequired":true,"collectorEnabled":false,"notes":"Aggregated multidisciplinary research metadata; record-level reuse rights and provenance must be reviewed before enabling. No abstracts/full text stored."}'::jsonb)
on conflict (provider, external_source_id, scope, organization_scope_key)
do update set
 name=excluded.name, base_url=excluded.base_url, api_base_url=excluded.api_base_url,
 license_name=excluded.license_name, license_url=excluded.license_url,
 reuse_policy=excluded.reuse_policy, trust_level=excluded.trust_level,
 status='paused', fetch_interval_hours=excluded.fetch_interval_hours,
 next_check_at=coalesce(public.knowledge_sources.next_check_at, excluded.next_check_at),
 config=excluded.config, updated_at=now();
