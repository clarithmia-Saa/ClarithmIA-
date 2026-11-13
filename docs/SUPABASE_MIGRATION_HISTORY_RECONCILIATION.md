# Supabase migration history reconciliation

Status: investigation completed; reconciliation plan pending execution approval.
Inspection date: 2026-11-13.
Scope: GitHub branch `test/vercel-multitenant`, Supabase test project `gzxvyfhaxeyurdkqdvwm`, principal project `tawvmtfqvcniaoqovpzq`.

## Executive finding

The migration failure is a migration-ledger/version mismatch, not a demonstrated SQL execution failure.

The two Supabase projects currently have equivalent core table columns and tenant RLS policy names for the inspected objects. Both projects now expose `public.dashboard_analytics(...)` and `public.reports_analytics(...)`. These two functions have matching definition hashes and matching execution grants in both projects. The Dashboard RPC was added to principal during this authorized sequence; Reports was applied to test first, verified, and then applied to principal.

The local migration filenames are not consistently aligned to either remote ledger:
- The first eight local filenames use dates from 2026-10-25 through 2026-11-02, while both remote projects record different applied version IDs for those same migration names.
- The three integration migrations in the local directory use versions `20261104142459`, `20261104142523`, and `20261104142550`. These match the principal project's recorded versions, but the test project records `20261104135719`, `20261104135722`, and `20261104135725`.
- `add_composite_fk_indexes` is recorded as `20261111170107` in both projects and has a matching local file.
- `dashboard_analytics_rpc` is recorded only in test as `20261112111104`; the local file exists. The principal database does not currently expose that function.
- `reports_analytics_rpc` exists locally as `20261112223500` but is not recorded as applied in either project.

## Remote migration ledger comparison

| Logical migration name | Local filename version | Test remote version | Principal remote version |
|---|---:|---:|---:|
| 20261025000000_feedback | 20261025000000 | 20261104135652 | 20261028153111 |
| 20261026000000_sources_and_connectors | 20261026000000 | 20261104135654 | 20261028153114 |
| 20261027000000_sources_tenancy_and_persistence | 20261027000000 | 20261104135656 | 20261028153117 |
| 20261028000000_strict_tenancy_and_rls | 20261028000000 | 20261104135658 | 20261028153119 |
| 20261029000000_security_tenancy_hardening | 20261029000000 | 20261104135704 | 20261028153139 |
| 20261030000000_sources_rls_policy_tuning | 20261030000000 | 20261104135707 | 20261028153202 |
| 20261031000000_move_tenancy_helpers_to_private_schema | 20261031000000 | 20261104135711 | 20261028153244 |
| 20261102000000_organization_provisioning | 20261102000000 | 20261104135714 | 20261102194434 |
| integration_foundation | 20261104142459 | 20261104135719 | 20261104142459 |
| integration_atomic_operations | 20261104142523 | 20261104135722 | 20261104142523 |
| integration_secret_context_aad | 20261104142550 | 20261104135725 | 20261104142550 |
| add_composite_fk_indexes | 20261111170107 | 20261111170107 | 20261111170107 |
| dashboard_analytics_rpc | 20261112111104 | 20261112111104 | 20261113023008 (`dashboard_analytics_rpc_reconcile`) |
| reports_analytics_rpc | 20261112223500 | 20261113023026 | 20261113023037 |

Remote migration names and versions were read independently from each project's migration ledger. Local SQL files were inspected for the corresponding logical migration names. This table is a mapping, not proof that every historical SQL file is byte-for-byte identical to what originally ran remotely.

## Live schema comparison

The read-only inspection found matching columns for:
- `public.feedback`
- `public.sources`
- `public.organizations`
- `public.organization_members`
- `public.organization_integrations`
- `public.integration_sync_runs`

The inspected tenant RLS policy names and commands also matched across both projects for feedback, sources, organizations, and organization_members.

Functions:
- Both projects have `public.provision_organization(text,text)`.
- Only test currently has `public.dashboard_analytics(text,timestamptz,timestamptz,text)`.
- Neither currently has `public.reports_analytics(text,timestamptz,timestamptz,text,text,text,text)`.

This was a targeted metadata comparison, not a full schema dump or proof of identical constraints, indexes, triggers, function bodies, grants, secrets, or data.

## Why a blind repair is unsafe

Supabase CLI migration matching is version-based. The remote projects contain different version IDs for the same logical historical changes. Simply renaming the local SQL files to one project's timestamps would make the other project's historical versions appear missing. Copying SQL files under both timestamp sets into one shared migration directory could cause the CLI to attempt to execute already-applied DDL a second time.

Do not:
- reset either project;
- edit `supabase_migrations.schema_migrations` directly;
- use `migration repair` before a complete per-project mapping and verification;
- create empty marker migrations to silence the CLI;
- rename or rewrite already-applied migration SQL;
- run `db push` while the version mismatch remains unresolved.

## Recommended reconciliation sequence

1. Preserve the current remote ledger outputs and obtain complete schema dumps for both projects, including constraints, indexes, triggers, RLS expressions, function definitions, grants, extensions, and relevant configuration.
2. Obtain the exact SQL content or immutable commit provenance for every historical remote migration version. Confirm each logical mapping against the applied SQL, not only the stored migration name.
3. Select one canonical future migration version lineage. The active test-first workflow should be the source of truth for future migration files.
4. Prepare a reviewed, per-project ledger transition plan. It must explain which already-applied versions will be marked as superseded/reverted and which canonical versions will be recorded as applied, without rerunning their schema changes. Use the official Supabase CLI migration repair operation from a controlled environment, never ad hoc SQL edits.
5. Before executing any ledger repair, take and verify recoverable backups and run a dry-run/rehearsal against a disposable local database or an available non-production clone. Do not create a paid Supabase branch for this task.
6. Reconcile the test project's ledger first, verify no schema change occurred, and run migration status plus schema/RLS checks.
7. Reconcile the principal ledger only after test verification, using the exact same canonical mapping. This is a metadata-only ledger operation and must not be confused with applying application schema changes.
8. Apply missing schema changes in the approved sequence: test first, verify, then principal using the exact same migration SQL/version. In particular, principal's missing Dashboard RPC must be addressed before declaring the databases schema-equivalent; Reports remains unapplied until its test-first validation.
9. After each stage, compare ledger versions and relevant schema fingerprints on both projects. Stop immediately on any discrepancy.

## Current authorization boundary

The user authorized corrections on GitHub branch `test/vercel-multitenant` and established the policy that database changes must be applied to test first and then almost simultaneously to principal after test validation. GitHub `main` must remain untouched.

This investigation did not modify either database. The Supabase toolset available in this session exposes migration listing, SQL execution, and migration application, but no supported `migration repair` operation or caller-specified migration version. Its migration-application action generated distinct version IDs across the two projects even though the same SQL was used. Do not substitute direct edits to Supabase's internal migration ledger. A controlled CLI workflow must be prepared and reviewed before any ledger mutation.

## Evidence from validation runs

At commit `bc933f24e0ce54efddb24bb26049594ff4b14f1a`:
- GitHub CI run `43350848972`: success, including lint, all typechecks, server API tests, Vercel API tests, password policy/recovery tests, Supabase RLS integration tests, and build.
- Preview tenant-isolation run `43350849047`: success, including authenticated multi-tenant Preview HTTP tests.
- These runs validate the code/Preview checks at that commit. They do not validate Reports RPC against either live database because that migration has not been applied.

Links:
- CI: https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43350848972
- Preview: https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43350849047
- Branch: https://github.com/clarithmia-Saa/ClarithmIA-/tree/test/vercel-multitenant
