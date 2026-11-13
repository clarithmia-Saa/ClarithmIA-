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


## Correction phase opened — 2026-11-13

Working branch: `fix/migration-history-reconciliation`, created from `test/vercel-multitenant` at `3c809b33f82113d118fa631384948e29f18f4e06`. This isolates the correction work; `main` is not a target.

### Decisions recorded for future development

1. Git migration filenames/timestamps and SQL files are the canonical migration lineage.
2. Every new schema change is first applied and validated on the test Supabase project.
3. Once test validation passes, the exact same migration file, timestamp and SQL are applied to the principal project promptly (near-simultaneously), with independent post-apply verification.
4. The test and principal ledgers must remain aligned on the same migration versions. Do not independently rename/recreate migration files per environment.
5. `main` remains untouched during this correction effort; work stays on the test/correction branch until explicitly reviewed and merged.
6. Never repair historical metadata by direct SQL, reset, empty migration, or re-running historical DDL.

### SHA-256 comparison clarification

The comparison mechanism is now available without local CLI: PostgreSQL `pgcrypto.digest(..., 'sha256')` can calculate hashes for SQL text retrieved from GitHub and statements stored in each remote ledger. The known SHA-256 test vector for `abc` succeeded on both projects.

The prior summary counts were inconsistent and are explicitly superseded. The latest summarized per-file results indicate:
- Test: 13/14 byte-exact file-to-ledger matches; all 14 equivalent after whitespace normalization.
- Principal: 8/14 byte-exact matches; all 14 equivalent after whitespace and SQL line-comment normalization.

These aggregate counts are not yet a signed-off repair proof. The raw per-file hash report must be regenerated and attached before final approval. Normalization is diagnostic only; it does not establish historical executed-SQL provenance or byte identity.

### Current correction-phase boundaries

- No Supabase project, migration ledger, schema, data, or secret has been modified.
- No repair command has been run.
- A dedicated GitHub correction branch now exists.
- Next implementation item is a manually dispatched, read-only preflight workflow. It must only install/inspect the CLI and list local/remote migration versions. It must not call `migration repair`, `db push`, `apply_migration`, reset, or any schema mutation.
- Backup/export and restoration rehearsal are separate gated work. Do not add a repair job until the export contents, artifact retention, restore procedure, and exact per-project repair map have been verified.
- No repair can proceed without explicit approval of the final per-project list of versions to mark `reverted` and `applied`.

### Supabase CLI v3 safety requirements

Supabase CLI v3 became the default in November 2026. Database commands now target local by default; hosted targets require explicit `--remote=<project-ref>`. Hosted mutations require explicit consent and unattended runs require `--yes`. Any future automation must pin the CLI action/version deliberately, pass the target ref explicitly, and never rely on an implicit linked/default project. See the [CLI v3 breaking-change notice](https://supabase.com/changelog/supabase-cli-v3) and [migration repair reference](https://supabase.com/docs/reference/cli/supabase-migration-repair).

### Correction workflow

1. Read-only preflight on both projects.
2. Capture and verify independent logical exports (schema, data, and custom roles as applicable); preserve Storage object bytes separately if any exist.
3. Restore each export into an isolated disposable PostgreSQL/Supabase-compatible environment and validate it.
4. Regenerate the exact 28-row SHA-256 report and recover historical SQL provenance where possible.
5. Produce and review independent repair maps for test and principal.
6. Repair test only, verify the ledger and schema/data invariants, then obtain explicit go-ahead before principal repair.
7. Verify both ledgers align to the canonical Git timestamps and enforce test-first / principal-follow-up for every future migration.



### Implementation progress — correction branch (2026-11-13)

- Created isolated branch `fix/migration-history-reconciliation` from test branch HEAD `3c809b33f82113d118fa631384948e29f18f4e06`.
- Added this decision/procedure record to the reconciliation document.
- Added `.github/workflows/supabase-migration-history-preflight.yml`. It is deliberately read-only, runs only on pushes to this correction branch (or manual dispatch where available), targets test and principal explicitly, and only runs `supabase migration list --remote=<ref>`.
- The workflow uses `supabase/setup-cli@v3` with the `v3.stable` channel and performs CLI help checks before listing history.
- Repository inspection found no committed `supabase/config.toml` or `supabase/config.json`. The workflow therefore initializes a disposable CLI workspace in the runner temp directory and copies the tracked migration files there; it does not add a speculative Supabase config to the product repository.
- The connected GitHub tools do not expose workflow dispatch or Actions run listing for this event. The commit status endpoint returned no legacy status contexts; that is not proof that the workflow ran or passed. Verify its run in GitHub Actions UI before relying on it.
- No project secrets were read or changed. The workflow expects an existing GitHub Actions secret named `SUPABASE_ACCESS_TOKEN`; its presence and permissions have not been verified.

Current correction branch HEAD: `89710b706bdc57e48056ae579e999095bb771463`.

The next step is to inspect the preflight run in GitHub Actions and correct any authentication/CLI errors without broadening its permissions. Only after read-only preflight succeeds should a separate backup-export workflow be designed. No backup or repair workflow is authorized or present yet.


## Backup phase implementation — 2026-11-13

### Plan and backup entitlement finding

The Supabase organization `zndqamfrjigwbpiwrtfj` is currently on the `free` tier. Supabase's current backup documentation states that Free projects do not receive automatic daily database backups and recommends manual exports with the Supabase CLI. PITR is a paid-plan add-on. This is a plan-level finding; it does not prove that no manually created exports exist elsewhere.

References:
- [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- [Free plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups)
- [CLI backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

### Latest read-only data-preservation checks

Both projects were re-read and remain `ACTIVE_HEALTHY`, PostgreSQL 17.11, with 14 migration records each. A fresh read-only count query returned:
- Test: `storage.buckets=0`, `storage.objects=0`, `vault.secrets=0`.
- Principal: `storage.buckets=0`, `storage.objects=0`, `vault.secrets=0`.

These counts reduce current Storage/Vault data concerns but do not replace a full export. Storage object bytes are not included in database dumps; if objects appear before backup, export them separately.

### GitHub Actions runner investigation

The read-only preflight workflow has produced four runs on the correction branch. The latest run `43454537980` ended with `startup_failure`; its Jobs API returned zero jobs. The prior runs `43453960852`, `43453934454`, and `43453880182` also have zero jobs. No runner, job, step or job log was created, so this is not a Supabase CLI/authentication failure and no database command ran.

A jobless `startup_failure` prevents diagnosing a step-level error from logs. GitHub's API may expose only run metadata in this state. Do not keep making speculative workflow edits or claim that a runner executed. Inspect the Actions UI for the workflow-level validation/startup reason, or resolve via GitHub support if no reason is shown.

- [Latest preflight run](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43454537980)
- [Earlier run 3](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43453960852)
- [GitHub workflow log guidance](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs)

### Backup script prepared

Added `scripts/supabase/backup-project.sh`. It:
- requires explicit `PROJECT_REF`, `DB_URL`, and an empty secure `OUTPUT_DIR`;
- refuses to overwrite an existing output directory;
- exports roles, schema, data, and the `supabase_migrations` schema/data separately using `supabase db dump --remote="$DB_URL"`;
- writes a manifest and SHA-256 checksums, then verifies them;
- never prints the connection string and never runs a database mutation.

The script has been committed but has NOT been executed. It requires a trusted environment with Supabase CLI v3, Docker (used by the CLI dump container), network access, and a securely stored database connection string. The resulting dumps must be encrypted and stored off-repository; never upload them to Git or ordinary build logs/artifacts without an approved secure retention policy.

Important coverage boundary: Supabase CLI dumps exclude managed schemas such as `auth`, `storage`, and extension-owned schemas. Before declaring a complete recovery package, separately inventory and preserve any project-owned customizations to managed schemas (for example custom auth/storage triggers and policies). The current bucket/object/Vault counts are zero, but do not prove there are no custom managed-schema objects.

### Immediate next actions

1. Open the latest Actions run in GitHub UI and capture its workflow-level startup error; stop editing the workflow until that reason is known.
2. Execute the backup script in a trusted local/CI environment with one project at a time, using separately obtained DB URLs and secure destinations. Do not put DB URLs or passwords in GitHub files or chat.
3. Verify all five dumps and `SHA256SUMS`; preserve outputs outside the repository.
4. Restore into a disposable PostgreSQL 17/Supabase-compatible environment and compare schema, data, roles, and migration ledger. This rehearsal is not yet performed.
5. Only after both projects have independent verified recovery packages, return to final repair-map approval.

No Supabase project, migration ledger, schema, or data was modified during this backup preparation. No backup was exported and no restore rehearsal was run.


## CLI v3 targeting and runner diagnosis — 2026-11-13

### Supabase CLI v3 syntax verified against current CLI source

The current Supabase CLI v3 source and command documentation were inspected directly in `supabase/cli` (branch `develop`):
- `supabase migration list --remote=<ref|branch|url>` is the v3 target syntax.
- `supabase db dump --remote=<ref|branch|url>` is the v3 target syntax.
- `--db-url`, `--project-ref`, and `--linked` are deprecated aliases in v3 and removed in v4.
- The `setup-cli@v3` GitHub Action supports semver ranges; use `version: 3.x`. `v3.stable` is not the correct selector for the current major's normal release line.
- The `db dump` implementation supports `--schema`; explicit schema selection overrides the default internal-schema exclusion list. The CLI excludes `supabase_migrations` by default, so the two explicit `--schema supabase_migrations` exports in the backup script are intentional to capture its schema and ledger rows separately.

Sources:
- [Supabase CLI v3 migration list command](https://github.com/supabase/cli/blob/develop/apps/cli/docs/supabase/migration/list.md)
- [Supabase CLI v3 database dump command](https://github.com/supabase/cli/blob/develop/apps/cli/docs/supabase/db/dump.md)
- [Supabase setup-cli v3 README](https://github.com/supabase/setup-cli)

An earlier documentation search result still described the deprecated `--db-url` alias. The implementation now follows the current CLI v3 source, which is more specific and confirms the `--remote` target selector.

The backup script and read-only preflight were corrected to use `--remote="$DB_URL"`. The preflight now requires two separately configured GitHub Actions secrets:
- `SUPABASE_DB_URL_TEST`
- `SUPABASE_DB_URL_PRINCIPAL`

Connection strings must be RFC 3986 URL-escaped. Secrets were not read or changed, and their presence is unknown.

### GitHub Actions runner diagnosis

A minimal runner-only workflow completed successfully:
- Run: [43457338917](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43457338917)
- Job `Minimal GitHub-hosted runner smoke test` was created.
- `Set up job`, `Confirm runner startup`, and `Complete job` all reported success.
- The log confirms a GitHub-hosted Ubuntu 26.04 runner started and executed a shell command.

Subsequent attempts, including a runner diagnostic on Ubuntu 24.04, ended in `startup_failure` with zero jobs:
- [43457448110](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43457448110)
- [43457538864](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43457538864)
- [43457508851](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43457508851)

This narrows the problem: Actions can start a hosted runner at least once, but subsequent provisioning attempts failed before job creation. These failures do not prove a workflow YAML, Supabase authentication, CLI, or DB connection error. No CLI setup or database step was run in these startup-failure attempts. Do not infer the secrets are missing from a zero-job failure.

### Current implementation status

- Preflight uses `supabase/setup-cli@v3`, `version: 3.x`, and `supabase migration list --remote="$DB_URL"`.
- It checks test and principal independently and remains read-only.
- Backup script uses CLI v3 `--remote="$DB_URL"` for all five exports.
- No export has been executed; no backup file or checksum package exists.
- No restore rehearsal has been performed.
- No Supabase database, migration ledger, schema, or data was modified.

### Next safe execution path

1. Configure the two database URL secrets in the repository's GitHub Actions secrets, or run the backup script from a trusted local environment with CLI v3 and Docker. Never paste connection strings into chat or commit them.
2. Confirm GitHub Actions runner provisioning is stable by obtaining a successful run of the CLI diagnostic; the earlier successful smoke test did not install the CLI.
3. Run read-only preflight for both database URLs.
4. Run backup separately for test and principal into encrypted, empty output directories; verify all SQL files and SHA-256 sums.
5. Restore each export into a disposable PostgreSQL 17-compatible environment and compare schema, data, roles, and migration history.
6. Only then present the final per-project repair map for explicit approval.

Do not run `migration repair`, `db push`, `reset`, or DDL until the backup and restore gates are complete.


## Authorized backup execution attempt after secrets setup — 2026-11-13

The user confirmed that both GitHub Actions database URL secrets had been configured and authorized the next step. A new push-triggered run of the read-only preflight was initiated on the correction branch:
- Run: [43459107276](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43459107276)
- Conclusion: `startup_failure`
- Jobs API: zero jobs.

The workflow therefore failed before checkout, CLI installation, secret-presence checks, or any connection attempt. The configured secrets' values and correctness have not been tested, and no database URL or credential was read by the tools. This result does not indicate bad credentials.

The separate runner diagnostic was retriggered:
- Run: [43459067064](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43459067064)
- Conclusion: `startup_failure`
- Jobs API: zero jobs.

This follows one earlier successful minimal runner run and multiple subsequent startup failures. The issue is currently at GitHub Actions runner provisioning/startup, not a proven Supabase/CLI/database failure.

No backup dump was created, no SHA-256 manifest was produced, and no restore rehearsal was performed. No Supabase database or migration ledger was modified. The main branch remains untouched.

Next safe path: use a trusted local environment with Supabase CLI v3 and Docker to run `scripts/supabase/backup-project.sh` once per project, or resolve the GitHub Actions startup failure before another hosted attempt. Do not ask the user to paste connection strings into chat. Once exports are generated, verify SHA-256 and perform restore rehearsals before any migration repair.
