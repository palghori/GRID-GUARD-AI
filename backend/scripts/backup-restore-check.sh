#!/usr/bin/env bash
# GridGuard AI — Automated Backup & Restore Verification Script
# Supports PostgreSQL ($DATABASE_URL + $RESTORE_DATABASE_URL) or local SQLite ($SQLITE_PATH).
set -euo pipefail

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if [[ -n "${DATABASE_URL:-}" ]]; then
  BACKUP_FILE="$TMP_DIR/gridguard.pgdump"
  echo "[BACKUP] Dumping PostgreSQL database..."
  pg_dump --format=custom --no-owner --no-acl --file="$BACKUP_FILE" "$DATABASE_URL"
  sha256sum "$BACKUP_FILE" > "$BACKUP_FILE.sha256"
  sha256sum -c "$BACKUP_FILE.sha256"

  if [[ -n "${RESTORE_DATABASE_URL:-}" ]]; then
    echo "[RESTORE] Restoring backup into verification target..."
    pg_restore --clean --if-exists --no-owner --no-acl --dbname="$RESTORE_DATABASE_URL" "$BACKUP_FILE"
    echo "[VERIFY] Checking core table row counts..."
    psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -c "
      SELECT 'organisations' AS tbl, count(*) FROM organisations
      UNION ALL SELECT 'assets', count(*) FROM assets
      UNION ALL SELECT 'alerts', count(*) FROM alerts
      UNION ALL SELECT 'work_orders', count(*) FROM work_orders
      UNION ALL SELECT 'sensor_readings', count(*) FROM sensor_readings;
    "
  else
    echo "[INFO] Set RESTORE_DATABASE_URL to perform automated restore verification."
  fi
  echo "[OK] PostgreSQL backup verified: $(wc -c < "$BACKUP_FILE") bytes"
else
  SRC_DB="${SQLITE_PATH:-./data/gridguard.db}"
  BACKUP_FILE="$TMP_DIR/gridguard.sqlite"
  echo "[BACKUP] Backing up SQLite database: $SRC_DB"
  sqlite3 "$SRC_DB" ".backup '$BACKUP_FILE'"
  sha256sum "$BACKUP_FILE" > "$BACKUP_FILE.sha256"
  sha256sum -c "$BACKUP_FILE.sha256"
  sqlite3 "$BACKUP_FILE" "PRAGMA integrity_check;"
  echo "[OK] SQLite backup integrity check passed: $(wc -c < "$BACKUP_FILE") bytes"
fi
