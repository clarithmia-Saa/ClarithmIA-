-- Register the first two public, free metadata sources.
-- Article full text/abstract rights are not inherited from index metadata licenses.
insert into public.knowledge_sources
(provider, external_source_id, name, source_type, scope, base_url, api_base_url,
 license_name, license_url, reuse_policy, trust_level, status, fetch_interval_hours, next_check_at, config)
values
('openalex','openalex-public-api','OpenAlex public API','academic_index','global',
 'https://openalex.org/','https://api.openalex.org/',
 'CC0 1.0 (OpenAlex metadata)','https://creativecommons.org/publicdomain/zero/1.0/',
 'metadata_only',5,'active',168,now(),
 '{"priority":"primary","notes":"OpenAlex metadata is CC0; underlying article full text retains its own license."}'::jsonb),
('crossref','crossref-public-api','Crossref public REST API','academic_index','global',
 'https://www.crossref.org/','https://api.crossref.org/',
 'CC0 (Crossref metadata)','https://creativecommons.org/publicdomain/zero/1.0/',
 'metadata_only',5,'active',168,now(),
 '{"priority":"primary","notes":"Store bibliographic metadata; abstracts/full text require separate rights verification."}'::jsonb)
on conflict (provider, external_source_id, scope, organization_scope_key)
do update set
 name=excluded.name, base_url=excluded.base_url, api_base_url=excluded.api_base_url,
 license_name=excluded.license_name, license_url=excluded.license_url,
 reuse_policy=excluded.reuse_policy, trust_level=excluded.trust_level,
 status='active', fetch_interval_hours=excluded.fetch_interval_hours,
 next_check_at=coalesce(public.knowledge_sources.next_check_at, excluded.next_check_at),
 config=excluded.config, updated_at=now();