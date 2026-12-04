# Development and database environment policy

Status: approved project operating rule, recorded on 2026-11-13.

## Branches and databases are separate controls

- GitHub `test/vercel-multitenant` is the active development and correction branch.
- GitHub `main` must remain untouched unless the user explicitly authorizes a future change.
- The Supabase test database is the first destination for schema changes and migrations.
- The Supabase principal database is updated almost simultaneously, but only after the same change has been applied and validated successfully in the test database.
- Updating the principal database does not authorize merging code into GitHub `main`, deploying production, or changing production application code.

## Required sequence for every database change

1. Create one migration with a unique, immutable timestamp and descriptive suffix in `supabase/migrations`.
2. Review the SQL, tenant isolation, RLS, grants, rollback/recovery implications, and compatibility with existing data.
3. Apply the exact migration to the Supabase test database first.
4. Verify the resulting schema, migration history, RLS behavior, and relevant integration tests in the test database.
5. If and only if test validation succeeds, apply the exact same migration file (same version and SQL checksum) to the Supabase principal database.
6. Verify the principal database records the same migration version and expected schema state.
7. Stop the sequence if either environment fails. Do not create a different migration to work around drift, do not silently skip a version, and do not continue later stages until both databases are reconciled.
8. Record both project refs, migration version, commit SHA, application result, and verification evidence.

## Migration history invariants

- Migration filenames and version prefixes are immutable after a migration has been applied to any shared database.
- Never edit an already-applied migration to change its behavior; create a new forward migration instead.
- Both databases must converge on the same ordered migration version history. A test-only migration is allowed only as an explicitly documented temporary exception with a planned reconciliation; it must not become an accidental permanent fork.
- Never create empty marker migrations to silence the CLI.
- Never delete or rename an applied migration to make histories appear aligned.
- Never use `reset`, direct edits to Supabase's internal migration ledger, or `migration repair` as a shortcut. Any ledger reconciliation requires a complete version-to-SQL mapping for each project, verified backups/recovery plan, and a separately reviewed operation.
- If historical version IDs differ between databases, pause migration application. Reconstruct the exact SQL and execution history first, then plan a project-specific reconciliation that does not rerun already-applied schema changes.

## Current known exception requiring reconciliation

As of 2026-11-13, the Supabase test project `gzxvyfhaxeyurdkqdvwm` and principal project `tawvmtfqvcniaoqovpzq` have different recorded migration version IDs for several historically equivalent migrations. The test project also records `20261112111104` (`dashboard_analytics_rpc`), while the principal project does not. The Reports migration `20261112223500_reports_analytics_rpc` is present in GitHub but was not recorded as applied in either database at the time of inspection.

Do not apply new migrations to either database until the historical ledger mismatch has been reconciled safely. The database principal is not to be treated as disposable or resettable.

## Change boundaries

- Work authorized for the current task is limited to GitHub `test/vercel-multitenant` and read-only database inspection unless the user explicitly authorizes a specific database operation.
- GitHub `main`, production deployment, destructive database operations, and Supabase project resets remain out of scope.

## Migration-ledger reconciliation status (2026-11-13)

The latest targeted read-only inspection confirms that both test and principal currently expose the Dashboard and Reports analytics RPCs, with matching inspected definitions. Older statements in this document saying that Dashboard is missing from principal or Reports is missing from both databases are superseded.

The migration ledgers remain divergent. Do not infer full schema equivalence from matching analytics functions or equal migration counts. The detailed version mapping and blockers are maintained in `docs/SUPABASE_MIGRATION_HISTORY_RECONCILIATION.md`.

No migration repair has been authorized or performed. Before any repair, require immutable SQL provenance for each historical mapping, verified recoverable backups, a rehearsed per-project transition plan, and explicit approval. Never edit the internal migration ledger directly. Keep `main` and production untouched.
