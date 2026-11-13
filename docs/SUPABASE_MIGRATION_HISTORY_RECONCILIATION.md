# Supabase migration history reconciliation

Status: historical mapping identified; ledger repair blocked pending SQL provenance and recoverable-backup rehearsal.
Last verified: 2026-11-13.
Scope: GitHub branch `test/vercel-multitenant`; test project `gzxvyfhaxeyurdkqdvwm`; principal project `tawvmtfqvcniaoqovpzq`.

## Executive finding

The two projects have migration-ledger version drift. Equal row counts do not imply equal migration histories. Several remote versions differ from the canonical local filename versions and from each other.

A fresh read-only inspection confirmed that both projects currently expose:
- `public.dashboard_analytics(text,timestamptz,timestamptz,text)`
- `public.reports_analytics(text,timestamptz,timestamptz,text,text,text,text)`
- `public.provision_organization(text,text)`

The Dashboard and Reports function definitions have matching hashes between the two projects in the inspected snapshot. Both analytics functions are SECURITY INVOKER. This confirms those function definitions are currently present and equivalent; it does not establish the historical SQL provenance of their migration records.

The earlier statements in this document claiming Dashboard was absent from principal and Reports absent from both projects were stale and are superseded by this section.

## Remote migration ledger comparison

The last independently captured ledger comparison contains these mappings:

| Logical migration | Local filename version | Test remote version | Principal remote version |
|---|---:|---:|---:|
| feedback | 20261025000000 | 20261104135652 | 20261028153111 |
| sources_and_connectors | 20261026000000 | 20261104135654 | 20261028153114 |
| sources_tenancy_and_persistence | 20261027000000 | 20261104135656 | 20261028153117 |
| strict_tenancy_and_rls | 20261028000000 | 20261104135658 | 20261028153119 |
| security_tenancy_hardening | 20261029000000 | 20261104135704 | 20261028153139 |
| sources_rls_policy_tuning | 20261030000000 | 20261104135707 | 20261028153202 |
| move_tenancy_helpers_to_private_schema | 20261031000000 | 20261104135711 | 20261028153244 |
| organization_provisioning | 20261102000000 | 20261104135714 | 20261102194434 |
| integration_foundation | 20261104142459 | 20261104135719 | 20261104142459 |
| integration_atomic_operations | 20261104142523 | 20261104135722 | 20261104142523 |
| integration_secret_context_aad | 20261104142550 | 20261104135725 | 20261104142550 |
| add_composite_fk_indexes | 20261111170107 | 20261111170107 | 20261111170107 |
| dashboard_analytics_rpc | 20261112111104 | 20261112111104 | 20261113023008 (name: dashboard_analytics_rpc_reconcile) |
| reports_analytics_rpc | 20261112223500 | 20261113023026 | 20261113023037 |

This is a version/name mapping, not proof that the remote SQL for each historical record is byte-for-byte identical to the current local migration file. Re-fetch both ledgers immediately before any future repair; this table is not a live status guarantee.

## Current schema observations and limitations

The latest targeted metadata inspection compared tables/RLS flags, functions, policies, constraints and indexes in schemas `public` and `private`. The analytics function definitions and their SECURITY INVOKER properties matched in both projects.

This is not a complete schema/data/configuration equivalence proof. It does not verify every trigger, extension, storage object, grant, secret, row, auth setting, or every historical executed SQL statement. Do not describe the two projects as fully identical based on this targeted check.

## Repair blockers

Do not execute `supabase migration repair` yet. The following evidence is still required:

1. Reconstruct immutable provenance for every historical remote version: commit history, exact SQL content that was executed, and any migration renames/replays.
2. Verify every proposed logical mapping against the actual executed SQL, not merely remote migration names or current schema effects.
3. Obtain and verify recoverable backups for both projects, and document restoration steps.
4. Rehearse the exact per-project ledger transition against a disposable local database or other approved non-production clone.
5. Prepare a per-project transition table showing each version to mark reverted/applied and the reason. Do not assume that the same transition applies to both ledgers.
6. Confirm the repair operation changes only migration metadata and does not execute schema SQL; then re-read the ledger and compare schema fingerprints.

The migration repair command must be run through a controlled Supabase CLI environment. The currently connected Supabase tools expose migration listing, SQL execution and migration application, but do not expose a supported migration-repair action or caller-selected version argument. Do not emulate CLI repair with SQL.

## Prohibited shortcuts

- No project reset.
- No direct edits to `supabase_migrations.schema_migrations`.
- No empty marker migrations.
- No renaming, deleting, or rewriting migrations already applied to a shared environment.
- No `db push` while the version mismatch is unresolved.
- No new schema migrations until the ledger drift has a reviewed safe path, except an explicitly authorized emergency change with its own risk review.

## Safe operating sequence after blockers are cleared

1. Capture fresh remote ledgers and schema fingerprints.
2. Complete SQL provenance and approve the exact mapping for the test project.
3. Verify backups and rehearse the exact command sequence.
4. Repair test ledger only; verify no schema change and run migration status plus RLS/schema checks.
5. Only after test passes, repair principal using its separately reviewed mapping.
6. Re-fetch both ledgers and compare ordered canonical versions and schema fingerprints.
7. Stop immediately on any unexpected version, schema, or policy difference.

Database schema changes continue to follow test-first: apply the exact same migration SQL/version to test, validate, then apply to principal. Ledger repair is a separate metadata operation and must not be confused with applying schema changes.

## Authorization and boundaries

This task permits corrections on GitHub `test/vercel-multitenant` and read-only database inspection. It does not authorize ledger mutation. Obtain explicit approval of the final per-project repair map and execution plan before running any repair.

GitHub `main`, production deployment, resets, destructive operations, and direct internal-ledger edits remain out of scope.

## Latest verified code reference

- Branch: https://github.com/clarithmia-Saa/ClarithmIA-/tree/test/vercel-multitenant
- Last branch HEAD observed before this documentation correction: `f3b44fa375a67a25518e4b3e87f2dd653d8d1a2c`
