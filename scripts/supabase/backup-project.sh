#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${PROJECT_REF:?Set PROJECT_REF to the exact Supabase project ref}"
: "${DB_URL:?Set DB_URL to the direct or session-pooler connection string}"
: "${OUTPUT_DIR:?Set OUTPUT_DIR to a secure backup destination}"

if ! command -v supabase >/dev/null 2>&1; then
  echo "ERROR: Supabase CLI is required." >&2
  exit 1
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  echo "ERROR: sha256sum is required." >&2
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
chmod 700 "$OUTPUT_DIR"
if find "$OUTPUT_DIR" -mindepth 1 -maxdepth 1 -print -quit | grep -q .; then
  echo "ERROR: OUTPUT_DIR must be empty; refusing to overwrite an existing backup." >&2
  exit 1
fi

echo "Supabase CLI: $(supabase --version)"
echo "Starting logical export for project ref: $PROJECT_REF"
echo "Connection string is intentionally not printed."

# Each export is separate so roles, schema, data and migration history can be
# inspected and restored independently. No database mutation is performed.
supabase db dump --db-url "$DB_URL" -f "$OUTPUT_DIR/roles.sql" --role-only
supabase db dump --db-url "$DB_URL" -f "$OUTPUT_DIR/schema.sql"
supabase db dump --db-url "$DB_URL" -f "$OUTPUT_DIR/data.sql" --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
supabase db dump --db-url "$DB_URL" -f "$OUTPUT_DIR/migration-history-schema.sql" --schema supabase_migrations
supabase db dump --db-url "$DB_URL" -f "$OUTPUT_DIR/migration-history-data.sql" --use-copy --data-only --schema supabase_migrations

for file in roles.sql schema.sql data.sql migration-history-schema.sql migration-history-data.sql; do
  test -s "$OUTPUT_DIR/$file" || {
    echo "ERROR: expected export is missing or empty: $file" >&2
    exit 1
  }
done

{
  printf 'project_ref=%s\n' "$PROJECT_REF"
  printf 'created_at_utc=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'supabase_cli=%s\n' "$(supabase --version)"
  printf 'git_commit=%s\n' "${GITHUB_SHA:-unknown}"
} > "$OUTPUT_DIR/manifest.txt"

(
  cd "$OUTPUT_DIR"
  sha256sum roles.sql schema.sql data.sql migration-history-schema.sql migration-history-data.sql manifest.txt > SHA256SUMS
  sha256sum --check SHA256SUMS
)

echo "Backup export completed and checksums verified."
echo "Keep this directory encrypted and off-repository; never commit database dumps or credentials."
