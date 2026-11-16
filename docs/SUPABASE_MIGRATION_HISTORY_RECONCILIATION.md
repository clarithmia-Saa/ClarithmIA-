# Supabase database operating policy and historical migration note

Status: migration-ledger repair intentionally deprioritized; product evolution continues.
Policy updated: 2026-11-16.
Scope: test project `gzxvyfhaxeyurdkqdqvm`; principal project `tawvmtfqvcniaoqovpzq`.

## Current operating decision — authoritative

The project owner has explicitly decided that historical migration-version/ledger divergence is **not an active project blocker**. Do not initiate Migration Repair, repeatedly audit version identifiers, or hold product development waiting for ledger reconciliation. The test database is expected to be discarded in the future, so investing substantial time in making its historical migration ledger match the principal database is not a priority.

The engineering priority is the **actual schema, security, data model, and functional behavior** required by ClarithmIA:

1. Compare the substantive database contents and behavior in test and principal when relevant to a feature: tables/columns, constraints, indexes, functions/RPCs, triggers, RLS policies, grants and required storage/database objects.
2. Prioritize functional equivalence for the features being developed. Do not treat different migration version strings, timestamps, counts, or filenames as defects by themselves.
3. For each database change, apply and validate on test first, then update principal immediately afterward with the same intended change, as close together as practical. Avoid accumulating a long-lived schema gap between the two.
4. Validate the affected feature and relevant tenant isolation/RLS behavior after both updates. If test succeeds but principal fails, stop further schema work and resolve that concrete content/functional mismatch before proceeding.
5. Keep changes focused on the current product milestone. Do not perform broad repetitive audits or low-priority cleanup without a concrete functional, security, reliability, or delivery reason.
6. The test database is temporary and may be retired later. Preserve the principal database as the durable environment; do not spend time normalizing the test ledger solely for historical neatness.
7. Continue project evolution on the active test workstream. Do not make GitHub `main` synchronization or merging a prerequisite for ordinary development; do not modify `main` without explicit authorization.

### Migration Repair decision

Migration Repair is **deferred indefinitely unless a concrete operational need emerges** (for example, a real deployment/migration failure that cannot be solved safely through forward changes). Its historical risk and investigation cost are not justified merely to align version records in a temporary test database.

Do not run `supabase migration repair`, directly edit internal migration metadata, reset either database, or perform ledger manipulation as routine maintenance. This is a decision to leave the historical ledger divergence alone, not a requirement to keep investigating it.

New forward schema changes remain allowed and should follow the test-first, principal-immediately-after sequence above. Judge them by actual SQL/content and feature behavior, not by old ledger version alignment. Never use empty marker migrations or unsafe shortcuts to cosmetically align history.

## Historical findings (reference only; not active blockers)

The sections below preserve evidence from the earlier investigation. Their repair-blocked recommendations are superseded by the current operating decision above. Historical migration-version mappings are informational only and must not trigger recurring audits or repair work.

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

## Historical repair investigation — deferred, not a current blocker

The earlier investigation identified missing historical SQL provenance and backup/restore rehearsal evidence. Those gaps explain why repair was considered risky; they are not tasks to pursue under the current project priorities. No repair is planned unless a concrete operational failure makes it necessary.

## Safety boundaries retained

- Do not reset a database or directly edit `supabase_migrations.schema_migrations` to align historical records.
- Do not use empty marker migrations or rewrite already-applied historical migration files.
- These restrictions do **not** prohibit legitimate forward schema changes. New feature migrations may proceed using the current test-first, principal-immediately-after operating policy.

## Current safe sequence for forward development

1. Identify the concrete feature/schema change required.
2. Inspect only the relevant existing objects and behavior in test and principal; compare substantive content, not ledger labels.
3. Apply the change to test and validate its SQL, RLS/tenant isolation and feature behavior.
4. Apply the corresponding change to principal immediately afterward.
5. Validate principal and confirm both environments support the feature before moving to the next schema change.
6. If principal fails, pause subsequent schema work and resolve that specific mismatch. Do not divert into historical ledger repair unless it is proven to cause the failure.

## Authorization and boundaries

The owner has explicitly directed that historical Migration Repair be deprioritized and that development return to product evolution. Continue work on the active test workstream with near-simultaneous test/principal database updates. No `main` synchronization is required for this workflow; do not modify `main` without separate explicit authorization. Destructive database operations and internal migration-ledger edits remain out of scope.

## Latest verified code reference

- Branch: https://github.com/clarithmia-Saa/ClarithmIA-/tree/test/vercel-multitenant
- Last branch HEAD observed before this documentation correction: `f3b44fa375a67a25518e4b3e87f2dd653d8d1a2c`


## Provenance investigation — Git evidence (2026-11-13)

The migration-file history was queried against GitHub for all 14 current migration paths. The following is what Git proves; it does not prove what SQL was executed remotely.

| Current migration | First visible commit adding/current path | Finding |
|---|---|---|
| feedback | `469516af070e25e25f897212e0ef05f8703720fe` | Current file first appears in initial backend infrastructure commit |
| sources_and_connectors | `469516af070e25e25f897212e0ef05f8703720fe` | Same initial commit |
| sources_tenancy_and_persistence | `b86f2646fd3f8ca9c865f3b1fb5d946acdf6d10e` | Later addition |
| strict_tenancy_and_rls | `c6203135078104ec79a5164a5cc8c4e2c5249e86` | Later addition |
| security_tenancy_hardening | `8aab88220fcc4cc875dd4e9515da7f2d59cc936b` | Later addition |
| sources_rls_policy_tuning | `765a854c242e14a5df944a84e630ecc77c576058` | Commit message says version original migration |
| move_tenancy_helpers_to_private_schema | `db7827463f3e78eb1d82ec6300c55c540d902681` | Commit message says version original migration |
| organization_provisioning | `49a198695718e3fb432f3732f86eda32d1ab100c` | Added as secure provisioning migration |
| integration_foundation | `e0cb432f4bc0582827151d92d792bdcba55cf719` | Added as a new path; Git patch is an addition, not a recorded rename |
| integration_atomic_operations | `c8584f09784cd4f0ffe21bbb87c32065cd4b274a` | Added as a new path; Git patch is an addition, not a recorded rename |
| integration_secret_context_aad | `e2fa4030b71e9679ac36858d7404c9de6b6326a5` | Added as a new path; Git patch is an addition, not a recorded rename |
| add_composite_fk_indexes | `08a6e1f250d4997ef2a2ba78e98d57d67b863f76` | Commit message says align with test database version; patch adds current path |
| dashboard_analytics_rpc | `342185c1cd0efdb01d816ea60e8375dcd2f9dccc` | Commit message says align filename with remote version; patch adds current path |
| reports_analytics_rpc | `fd1a135d52f01a4ca2e27c6561bc50a366af6e0a` | Newly added tenant-scoped Reports RPC |

### Important finding: "align filename" is not a proven Git rename

For the three integration migrations and Dashboard migration, the inspected Git commit patches show new files (`@@ -0,0 +...`), with no `previous_filename` metadata. The commit messages describe alignment with already-applied Supabase versions, but Git does not contain a rename record tying the newly added path to the exact SQL artifact previously applied remotely.

Consequently:
- The commit message is evidence of developer intent, not evidence of byte-identical SQL execution.
- The test and principal remote version IDs differ for most legacy migrations, and their remote SQL bodies are not stored in the migration ledger.
- Current function/schema equivalence cannot reconstruct the exact order, statements, or intermediate states of the historical SQL.
- For Reports, the current RPC definitions match in the inspected catalog snapshot, but that still does not prove the two remote migration records executed the exact current file bytes.

### Per-project repair map — status

No version is approved for `reverted` or `applied` at this stage. The version mapping in the preceding table remains a candidate correspondence only. It is unsafe to create a CLI repair command from it.

| Project | Ledger versions known from last read | Repair decision |
|---|---|---|
| Test `gzxvyfhaxeyurdkqdvwm` | 14 records; IDs listed above | BLOCKED — historical SQL provenance and backup/restore proof missing |
| Principal `tawvmtfqvcniaoqovpzq` | 14 records; IDs listed above | BLOCKED — historical SQL provenance and backup/restore proof missing |

### Evidence still required to unblock repair

1. Recover the exact SQL artifacts originally applied for the mismatched remote version IDs, ideally from the original CLI execution environment, CI logs/artifacts, operator workstation history, or a controlled SQL audit log.
2. For each remote record, compute a SHA-256 of the recovered SQL and compare it to the current file or a specific historical Git blob. A current catalog hash is not a substitute for an executed-SQL hash.
3. Confirm whether any migrations were applied through the Supabase MCP `apply_migration` action, since that action can generate remote version identifiers independently of the local filename. Retrieve the exact SQL payloads from the originating execution records if available.
4. Verify provider-supported backups/PITR availability and restoration feasibility independently for each project. No backup was created or restored during this read-only investigation.
5. Rehearse the proposed CLI repair against disposable databases restored from the respective backups, then re-check schema, grants, policies, triggers, functions and application behavior.

Until those records exist, the safe recommendation is to leave both ledgers untouched and continue using the documented test-first migration policy. A future canonical migration lineage can be selected for new forward-only migrations without rewriting the historical ledger.
