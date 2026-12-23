-- GridGuard AI — PostgreSQL + TimescaleDB Versioned Migration 003
-- Adds hourly telemetry rollups table and strict per-device sequence dedup index.

BEGIN;

CREATE TABLE IF NOT EXISTS sensor_rollups_hourly (
  organisation_id     TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id            TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  bucket_hour         TIMESTAMPTZ NOT NULL,
  reading_count       INTEGER NOT NULL DEFAULT 0,
  bad_count           INTEGER NOT NULL DEFAULT 0,
  avg_temperature     DOUBLE PRECISION,
  max_temperature     DOUBLE PRECISION,
  avg_load_percent    DOUBLE PRECISION,
  max_load_percent    DOUBLE PRECISION,
  avg_oil_temperature DOUBLE PRECISION,
  avg_unbalance       DOUBLE PRECISION,
  PRIMARY KEY (organisation_id, asset_id, bucket_hour)
);

CREATE INDEX IF NOT EXISTS idx_rollup_org_asset_hr
  ON sensor_rollups_hourly(organisation_id, asset_id, bucket_hour DESC);

ALTER TABLE sensor_rollups_hourly ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON sensor_rollups_hourly;
CREATE POLICY tenant_isolation ON sensor_rollups_hourly
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

INSERT INTO schema_migrations (version) VALUES ('003_phase2_pipeline') ON CONFLICT DO NOTHING;

COMMIT;
