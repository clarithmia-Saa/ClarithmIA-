create index if not exists integration_secrets_integration_org_idx
  on public.integration_secrets (integration_id, organization_id);

create index if not exists integration_sync_runs_integration_org_idx
  on public.integration_sync_runs (integration_id, organization_id);
