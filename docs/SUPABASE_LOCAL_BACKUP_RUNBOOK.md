# Local backup runbook — migration history reconciliation

Status: prepared, not executed. No database changes are part of this procedure.

## Scope and safety

Run this procedure from a trusted workstation with Docker and Supabase CLI v3 installed. It exports each project independently. It does not run migrations, repair history, reset a project, or change database schema/data.

The exports produced by `supabase db dump` are logical database exports, not a complete Supabase project image. The CLI excludes managed schemas such as `auth`, `storage`, and extension-owned schemas. Before calling the recovery package complete, inventory project-owned customizations in managed schemas (custom triggers, functions, policies, grants) and preserve Auth/Storage-specific data through their supported export paths. Storage object bytes require a separate object export if any objects exist.

Never commit dumps, connection URLs, passwords, access tokens, or encryption keys to Git. Store output on encrypted local storage or another approved encrypted destination.

## 1. Preflight the workstation

From a clean checkout of `fix/migration-history-reconciliation`:

```bash
supabase --version
supabase --help
supabase db dump --help
supabase migration list --help
docker version
docker info
sha256sum --version
```

Confirm the CLI major version is 3 and Docker is running. If command help differs from the expected flags below, stop and review the installed CLI documentation before proceeding.

## 2. Run the test-project export

Use the test project's direct Postgres connection URL from Supabase Dashboard → Connect. Ensure special characters in the username/password are URL-encoded (RFC 3986). Do not paste the URL into chat, a shell command literal, or a tracked file.

```bash
read -rsp "Test database URL: " DB_URL; echo
export DB_URL
export PROJECT_REF="gzxvyfhaxeyurdkqdvwm"
export OUTPUT_DIR="$HOME/clarithmia-backups/test-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$(dirname "$OUTPUT_DIR")"
scripts/supabase/backup-project.sh
unset DB_URL
```

The script refuses to overwrite a non-empty output directory. It writes five SQL exports, a manifest, and `SHA256SUMS`. Keep the directory private.

## 3. Run the principal-project export

Repeat separately, using the principal project's own direct Postgres connection URL:

```bash
read -rsp "Principal database URL: " DB_URL; echo
export DB_URL
export PROJECT_REF="tawvmtfqvcniaoqovpzq"
export OUTPUT_DIR="$HOME/clarithmia-backups/principal-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$(dirname "$OUTPUT_DIR")"
scripts/supabase/backup-project.sh
unset DB_URL
```

Do not reuse the test URL or output directory for the principal project.

## 4. Verify the two packages

For each output directory:

```bash
cd "$OUTPUT_DIR"
sha256sum --check SHA256SUMS
find . -maxdepth 1 -type f -printf '%f %s bytes\\n' | sort
```

A successful checksum check proves only that exported files have not changed since the manifest was generated. It does not prove the dump is complete or restorable.

## 5. Restore rehearsal — mandatory before migration repair

Restore each project's exports into a separate disposable PostgreSQL 17-compatible environment. Never restore over either existing Supabase project. Review SQL headers and role statements before executing a restore. Rehearsal must verify:

- roles and grants that can be restored in the disposable environment;
- schemas, tables, views, functions, triggers, policies, indexes, constraints and extensions;
- data row counts and selected deterministic checksums;
- the `supabase_migrations` schema and its 14 expected records;
- application-level smoke tests for tenant isolation, Dashboard RPC and Reports RPC.

Document exclusions and any Supabase-managed features that cannot be reproduced in plain PostgreSQL. If rehearsal fails or a required component is absent, stop; do not run migration repair.

## 6. Evidence to return

Share only:
- whether each export command completed;
- the project ref (not the URL);
- CLI version;
- filenames and byte sizes;
- checksum verification result;
- restore-rehearsal outcome and any redacted error.

Do not share SQL dumps or credentials in chat. Keep actual backup directories encrypted and outside the repository.

## Repair gate

Even after successful exports and restore rehearsals, this runbook does not authorize migration repair. The final per-project list of versions to mark `reverted` and `applied` must be regenerated from fresh ledgers, reviewed against historical SQL provenance, and explicitly approved before any repair command is run.
