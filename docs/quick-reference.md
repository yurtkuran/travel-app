# TravelTrove Quick Reference

TravelTrove is a curated directory of places with public reviews and a private
visit journal for invited users.

## Load TravelTrove and DbGate locally

1. Start Docker Desktop. In Terminal, run `docker start seebrook-local-dbgate-1`,
   then open [DbGate on port 3001](http://127.0.0.1:3001).
2. In a separate Terminal tab, start TravelTrove:

   ```bash
   cd /Users/yurtkuran/Development/WebDev/travel-app
   pnpm dev
   ```

3. Open [TravelTrove on port 3000](http://localhost:3000). Leave the terminal
   running while you use the app.

## First run and shakedown settings

From the `travel-app` project directory, use Node.js 24 and pnpm 12:

```bash
pnpm install --frozen-lockfile
```

Install dependencies on the first run or after the lockfile changes. Press
Ctrl+C in the TravelTrove terminal to stop the development server.

Keep the existing `.env.local` for the shakedown. Its `DATABASE_URL` points to
the hosted TravelTrove Supabase database, so edits made in the local app change
shared shakedown data. Uploaded media stays on your Mac. For first-time setup
or a separate local PostgreSQL database, see the [README](../README.md#local-development).

## Back up your data

The shakedown data is real and lives in two places: the Supabase database and
the uploaded images in `.local-data/media` on this Mac. Back up both together
after each session of entering data:

1. Make sure Docker Desktop is running, and stop editing in the app.
2. From the `travel-app` directory, run:

   ```bash
   pnpm backup:shakedown
   ```

3. Check the counts it prints (places, visits, images, and so on) look right.
   It ends with the folder it saved, such as
   `~/TravelTrove-backups/2026-12-10T112453Z`.

Each backup folder holds `postgresql.dump`, `media.tar.gz`, a `manifest.txt`
with the counts, and `SHA256SUMS`. A failed run leaves nothing behind, so a
folder that exists is complete. To save elsewhere, set
`TRAVELTROVE_BACKUP_DIR`, for example
`TRAVELTROVE_BACKUP_DIR=/Volumes/Backup/TravelTrove pnpm backup:shakedown`.

The backups exist only on this Mac until you copy them. Copy recent folders to
an encrypted external drive or encrypted cloud folder regularly; they contain
private data, and the images exist nowhere else. To check a copy is intact, run
`shasum -a 256 -c SHA256SUMS` inside its folder.

Restoring a backup and moving the data to DigitalOcean are covered in the
[Supabase cutover runbook](operations/supabase-cutover.md).

## Use the app

| Task                   | Where to go                                                                                                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover places        | Open **Explore** or [Places](http://localhost:3000/places) to search and filter by city or category. Open a place for photos, details, and public reviews.                                                                    |
| Record a visit         | Sign in and open a place to log a visit with notes and ratings. Review your private history in [My activity](http://localhost:3000/my).                                                                                       |
| Write a public review  | Open a place and use its review action. Visible reviews contribute to public ratings.                                                                                                                                         |
| Add or correct a place | Use [Add a place](http://localhost:3000/my/submissions/new) to save a private draft or submit it for approval. Use **Suggest an edit** on a published place to propose a correction.                                          |
| Administer the app     | Open [Administration](http://localhost:3000/admin) to manage places, media, cities, categories, and users, and to review submissions, proposals, and reviews. Provision a user and share the single-use setup link privately. |

## Connect DbGate to TravelTrove

The DbGate container comes from the Seebrook
local stack. TravelTrove's Compose file includes Adminer at port 8080.

In DbGate, select your saved **TravelTrove** PostgreSQL connection or create a
new PostgreSQL connection using the host, port, database, and user from the
TravelTrove Supabase connection settings. Enter the password in DbGate and use
the TLS settings for that connection. Verify the host and project before
browsing tables. Use the TravelTrove app for normal edits so validation and
audit logging apply.

If the container is unavailable on another Mac, install and open
[DbGate Desktop](https://github.com/dbgate/dbgate) and use the same PostgreSQL
connection settings.
