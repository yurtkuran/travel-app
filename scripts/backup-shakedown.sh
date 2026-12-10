#!/usr/bin/env bash
# Backs up the shakedown data: the app's tables in the hosted (Supabase)
# database and the local media folder they point to. Run it after entering
# data: `pnpm backup:shakedown`.
#
# Each run writes a new dated folder outside the repository containing
#   postgresql.dump  the public and drizzle schemas (pg_dump custom format)
#   media.tar.gz     the whole media folder
#   manifest.txt     revision, time, server version, and row counts
#   SHA256SUMS       checksums of the two artifacts
#
# Settings, all optional:
#   TRAVELTROVE_BACKUP_DIR  where dated folders go (default ~/TravelTrove-backups)
#   ENV_FILE                file holding DATABASE_URL and MEDIA_ROOT (default .env.local)
#
# pg_dump runs in the same PostgreSQL 18 image production uses, so Docker must
# be running. Avoid editing in the app while it runs, so the database and the
# media folder match.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root"

env_file="${ENV_FILE:-.env.local}"
backup_root="${TRAVELTROVE_BACKUP_DIR:-$HOME/TravelTrove-backups}"
postgres_image="postgres:18.6-alpine3.24"

fail() {
  echo "backup failed: $*" >&2
  exit 1
}

# Reads KEY=value from the env file, without quotes and without evaluating it.
env_value() {
  local line
  line="$(grep -E "^$1=" "$env_file" | tail -n 1 || true)"
  line="${line#*=}"
  line="${line%\"}"
  line="${line#\"}"
  line="${line%\'}"
  line="${line#\'}"
  printf '%s' "$line"
}

[ -f "$env_file" ] || fail "$env_file not found"
DATABASE_URL="$(env_value DATABASE_URL)"
[ -n "$DATABASE_URL" ] || fail "DATABASE_URL is not set in $env_file"
export DATABASE_URL
media_root="$(env_value MEDIA_ROOT)"
media_root="${media_root:-.local-data/media}"
[ -d "$media_root" ] || fail "media folder $media_root not found"
docker info > /dev/null 2>&1 || fail "Docker is not running"

case "$backup_root" in
  "$repo_root"|"$repo_root"/*) fail "keep backups outside the repository" ;;
esac

stamp="$(date -u +%Y-%m-%dT%H%M%SZ)"
target="$backup_root/$stamp"
umask 077
mkdir -p "$target"
# Leave no half-finished backup behind if a step fails.
trap 'status=$?; if [ "$status" -ne 0 ]; then rm -rf "$target"; fi' EXIT

# Runs a PostgreSQL client command against DATABASE_URL. The URL is passed
# through the environment, so it never appears in a command line.
pg() {
  docker run --rm -i -e DATABASE_URL "$postgres_image" "$@"
}

echo "Dumping the database…"
pg sh -c 'pg_dump --format=custom --no-owner --no-acl \
  --schema=public --schema=drizzle --dbname="$DATABASE_URL"' \
  > "$target/postgresql.dump"
# Prove the dump is readable before trusting it.
pg pg_restore --list < "$target/postgresql.dump" > /dev/null \
  || fail "the database dump could not be read back"

echo "Archiving media from ${media_root}…"
tar -C "$media_root" -czf "$target/media.tar.gz" .
media_files="$(find "$media_root" -type f | wc -l | tr -d ' ')"

echo "Writing the manifest…"
counts_sql="
select 'server_version', current_setting('server_version')
union all select 'migrations applied', count(*)::text from drizzle.__drizzle_migrations
union all select 'users', count(*)::text from public.\"user\"
union all select 'cities', count(*)::text from public.cities
union all select 'places', count(*)::text from public.places
union all select 'visits', count(*)::text from public.visits
union all select 'reviews', count(*)::text from public.reviews
union all select 'media', count(*)::text from public.media
union all select 'business cards', count(*)::text from public.business_cards"
{
  echo "captured (UTC): $stamp"
  echo "app revision:   $(git rev-parse --short HEAD) ($(git rev-parse --abbrev-ref HEAD))"
  echo "latest migration in repo: $(ls drizzle/*.sql | tail -n 1 | xargs basename)"
  echo "media files:    $media_files"
  echo
  pg sh -c 'psql --no-psqlrc --quiet --tuples-only --no-align \
    --field-separator=": " --dbname="$DATABASE_URL"' <<< "$counts_sql"
} > "$target/manifest.txt"

(cd "$target" && shasum -a 256 postgresql.dump media.tar.gz > SHA256SUMS)

echo
cat "$target/manifest.txt"
echo
echo "Backup saved to $target ($(du -sh "$target" | cut -f1))"
