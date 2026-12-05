-- Add Europe PMC as a free specialist metadata source and pause repeatedly rate-limited OpenAlex.
-- Europe PMC is focused on biomedical/life-sciences research; it is not a universal replacement.
-- Open-access indicators are not blanket permission to store article full text.
insert into public.knowledge_sources
(provider, external_source_id, name, source_type, scope, base_url, api_base_url,
 license_name, license_url, reuse_policy, trust_level, status, fetch_interval_hours, next_check_at, config)
values
('europepmc','europepmc-public-api','Europe PMC public REST API','academic_index','global',
 'https://europepmc.org/','https://www.ebi.ac.uk/europepmc/webservices/rest/',
 'Record-level rights vary; metadata-only reuse pending license review',null,
 'metadata_only',5,'active',168,now(),
 '{"priority":"specialist","coverage":"biomedical-and-life-sciences","authentication":"not_required_for_public_search","rightsReviewRequired":true,"notes":"Public search API. Open-access indicators and PMCID are provenance hints, not blanket permission to store full text."}'::jsonb)
on conflict (provider, external_source_id, scope, organization_scope_key)
do update set
 name=excluded.name, base_url=excluded.base_url, api_base_url=excluded.api_base_url,
 license_name=excluded.license_name, license_url=excluded.license_url,
 reuse_policy=excluded.reuse_policy, trust_level=excluded.trust_level,
 status='active', fetch_interval_hours=excluded.fetch_interval_hours,
 next_check_at=coalesce(public.knowledge_sources.next_check_at, excluded.next_check_at),
 config=excluded.config, updated_at=now();

update public.knowledge_sources
set status='paused', updated_at=now(),
    config=config || jsonb_build_object(
      'pause_reason','Repeated upstream HTTP 429; paused until controlled recovery validation',
      'paused_at',now()
    )
where provider='openalex' and scope='global' and status='active';
