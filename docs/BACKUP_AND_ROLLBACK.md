# Backup, Restore & Release Rollback Runbook

## 1. Daily Backups & Retention
- **Database (Supabase PostgreSQL, `ap-south-1` Mumbai):**
  - Enable daily automated backups on paid tiers, **or** schedule a daily GitHub Action / VM cron running `backend/scripts/backup-restore-check.sh` against `$DATABASE_URL` and storing encrypted dumps (`.pgdump.age` / SSE-S3 in Mumbai).
  - Verify SHA-256 checksum on every backup artifact.
- **Automated restore check:**
  ```bash
  DATABASE_URL="<prod-read-url>" \
  RESTORE_DATABASE_URL="<empty-staging-db-url>" \
  bash backend/scripts/backup-restore-check.sh
  ```
  - Confirms `pg_restore` succeeds cleanly and prints row counts for `organisations`, `assets`, `alerts`, `work_orders`, and `sensor_readings`.
  - Local SQLite check:
    ```bash
    SQLITE_PATH=./data/gridguard.db bash backend/scripts/backup-restore-check.sh
    ```
- **Recovery Targets (Pilot / Target Production):**
  - **RPO:** 24 hours (daily dump); tighten to 5 minutes with Supabase PITR for paid utility SLAs.
  - **RTO:** 30 minutes (restore dump + restart Render service).

## 2. Release Rollback Procedure

### Backend (Render `GRID-GUARD-AI`)
1. Open Render Dashboard → **`GRID-GUARD-AI`** → **Events**.
2. Click the previous known-good deploy → **Rollback to this deploy** (typically < 90 seconds).
3. Verify immediately:
   ```bash
   curl -sS https://grid-guard-ai-4pgm.onrender.com/api/health/db
   curl -sS https://grid-guard-ai.pages.dev/api/status
   ```
4. If a database migration must be rolled back, **prefer forward-fix additive migrations**; never `DROP` production columns until the previous release is fully retired.

### Frontend (Cloudflare Pages `grid-guard-ai`)
1. Open Cloudflare Dashboard → **Workers & Pages → `grid-guard-ai` → Deployments**.
2. Find the last green deployment → `...` → **Rollback to this deployment** (instant edge cutover).

### Git Rollback
1. Create a revert branch from `main`: `git revert -m 1 <merge-commit-sha>`
2. Open a Pull Request (required by `PROTECT MAIN` ruleset), confirm all 3 required CI checks pass, and merge.
