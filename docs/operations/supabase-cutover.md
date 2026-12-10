# Supabase to DigitalOcean Cutover

> **Status:** Phase 9A to 9B migration runbook
> **Last reviewed:** 2026-12-10

The shakedown's data is real and must carry over to production. It lives in
two places, and both must move together:

- the app's tables in the Supabase database (the `public` and `drizzle`
  schemas); and
- the media files under the Mac's `MEDIA_ROOT` (`.local-data/media` by
  default), which the database's media rows refer to.

This runbook expands the outline in
[`local-shakedown.md`](local-shakedown.md#migration-to-digitalocean). Production
paths, environment, and commands follow the
[deployment runbook](deployment.md) and the
[backup and restore runbook](backup-and-restore.md).

## Until cutover: regular backups

Run a backup on the Mac after every session of entering data:

```bash
pnpm backup:shakedown
```

The script (`scripts/backup-shakedown.sh`) writes a dated folder under
`~/TravelTrove-backups` (override with `TRAVELTROVE_BACKUP_DIR`) containing:

| File              | Contents                                                               |
| ----------------- | ---------------------------------------------------------------------- |
| `postgresql.dump` | `public` and `drizzle` schemas, custom format, no owners or grants     |
| `media.tar.gz`    | the whole media folder                                                 |
| `manifest.txt`    | UTC time, app revision, latest migration, row counts, media file count |
| `SHA256SUMS`      | checksums of the dump and the archive                                  |

It runs `pg_dump` in the production PostgreSQL 18 image, so Docker must be
running. It reads the dump back before finishing and removes the folder if any
step fails. Avoid editing in the app while it runs, so the two artifacts match.

The backups hold private data (accounts, private visits, provenance, audit
history). Keep the folder out of the repository and copy recent backups to
storage independent of the Mac, such as an encrypted external drive or an
encrypted cloud folder. Supabase's free plan provides no downloadable backups,
and the media exists only on the Mac.

## Known restore requirement: `pg_trgm`

Supabase installs the `pg_trgm` extension in the `public` schema. A schema-only
dump does not include `CREATE EXTENSION`, so the three search indexes fail to
restore unless the extension exists first. Always create it in the empty target
before `pg_restore`:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

`pg_restore` then reports one ignorable error, `schema "public" already
exists`. Any other error means the restore is not trustworthy.

## Rehearsal

Rehearse at least once before the real cutover, and again after any migration
that changes indexes or extensions. On the Mac:

```bash
backup=~/TravelTrove-backups/<folder>
(cd "$backup" && shasum -a 256 -c SHA256SUMS)

container=$(docker run -d --rm -e POSTGRES_PASSWORD=rehearsal postgres:18.6-alpine3.24)
sleep 5
docker exec "$container" psql -U postgres -qc 'CREATE EXTENSION pg_trgm'
docker exec -i "$container" pg_restore --no-owner --no-acl -U postgres -d postgres \
  < "$backup/postgresql.dump"
docker exec "$container" psql -U postgres -c \
  'select (select count(*) from places) as places, (select count(*) from media) as media'
docker stop "$container"
```

Compare the counts with `manifest.txt`. Also extract `media.tar.gz` into an
empty temporary folder and confirm its file count matches the manifest.

## Before the final backup: clean up shakedown test data

Remove test records through the admin screens rather than SQL, so related media
files and audit entries are handled by the application:

- test places (Admin → Places, ⋯ → Delete, or Archive if deletion is blocked);
- misspelled or test cities and categories;
- throwaway user accounts (Admin → Users);
- test reviews and visits.

Then run `pnpm backup:shakedown` once more and read its manifest to confirm the
counts are what you expect to move.

## Cutover

1. **Freeze the shakedown.** Stop the local app (`pnpm dev` / `pnpm start`) so
   nothing writes to Supabase or the media folder.
2. **Take the final backup.** Run `pnpm backup:shakedown`. Record the folder
   name; this is the cutover recovery point.
3. **Prepare the Droplet.** Complete the deployment runbook through
   _Persistent paths and permissions_ and _Environment configuration_, and build
   the release images. Do **not** run the `migrate` service yet: it would create
   the tables the restore needs to create.
4. **Copy and verify the backup** on the Droplet, in an operator-only directory
   outside the data root:

   ```bash
   scp -r ~/TravelTrove-backups/<folder> <operator>@<droplet>:/srv/traveltrove/backup-staging/
   cd /srv/traveltrove/backup-staging/<folder> && sha256sum -c SHA256SUMS
   ```

5. **Start only the database** and restore into it:

   ```bash
   compose="docker compose --env-file /etc/traveltrove/production.env -f compose.production.yaml"
   $compose up -d db
   $compose exec -T db sh -c \
     'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qc "CREATE EXTENSION IF NOT EXISTS pg_trgm"'
   $compose exec -T db sh -c \
     'pg_restore --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
     < postgresql.dump
   ```

   Only `schema "public" already exists` may be reported. Objects are owned by
   `POSTGRES_USER`, which the application uses.

6. **Clear sessions.** Production uses a new `BETTER_AUTH_SECRET` and URL, so
   shakedown sessions are useless; remove them and any unused setup links:

   ```bash
   $compose exec -T db sh -c \
     'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "delete from session; delete from account_setup_tokens"'
   ```

   Accounts and passwords carry over; users simply sign in again.

7. **Restore media** into an empty staging folder, then move it into place with
   the application's owner (UID 1001):

   ```bash
   sudo install -d -m 0750 -o 1001 -g 1001 /srv/traveltrove/media-restore
   sudo tar -xzf media.tar.gz -C /srv/traveltrove/media-restore
   sudo chown -R 1001:1001 /srv/traveltrove/media-restore
   # /srv/traveltrove/media must be empty at this point
   sudo rmdir /srv/traveltrove/media
   sudo mv /srv/traveltrove/media-restore /srv/traveltrove/media
   ```

8. **Apply newer migrations.** Run the `migrate` service as in the deployment
   runbook. It applies only migrations newer than the dump's journal; on a
   same-revision cutover it does nothing.
9. **Start the application** (`$compose up -d --no-build db app caddy`) and
   check `/health/live` and `/health/ready`.
10. **Validate.** Compare row counts with `manifest.txt`, sign in as the
    administrator, open several places with images and business cards, check a
    private visit and a place's "How you found it" details, and confirm no image
    is broken.
11. **Turn on protection.** Enable the nightly off-host backup and monthly
    restore verification from the backup runbook, and confirm the first nightly
    backup succeeds.
12. **Keep the old copies.** Keep the Supabase project, the Mac's media folder,
    and the cutover backup through an agreed observation window. Stop using the
    local app against Supabase; writes there would not reach production.

## Rollback

Until production accepts new writes, rollback is simply to keep using the
shakedown: Supabase and the Mac's media are unchanged by the cutover. After
production accepts writes, treat production as the source of truth and recover
it with the backup runbook instead.
