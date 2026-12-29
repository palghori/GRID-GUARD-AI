-- GridGuard AI — PostgreSQL Versioned Migration 004
-- Adds analytics/scoring tables queried by /assets, /dashboard, /health-scores, /weather, and /india routes.

BEGIN;

CREATE TABLE IF NOT EXISTS health_scores (
  id                BIGSERIAL PRIMARY KEY,
  organisation_id   TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id          TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  timestamp         TIMESTAMPTZ NOT NULL,
  overall_score     DOUBLE PRECISION NOT NULL,
  sensor_score      DOUBLE PRECISION,
  anomaly_score     DOUBLE PRECISION,
  maintenance_score DOUBLE PRECISION,
  historical_score  DOUBLE PRECISION,
  age_score         DOUBLE PRECISION,
  contributors      TEXT,
  UNIQUE (organisation_id, asset_id, timestamp)
);
CREATE INDEX IF NOT EXISTS idx_hs_org_asset_ts ON health_scores(organisation_id, asset_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS predictions (
  id                  BIGSERIAL PRIMARY KEY,
  organisation_id     TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id            TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  timestamp           TIMESTAMPTZ NOT NULL,
  failure_probability DOUBLE PRECISION NOT NULL,
  risk_band           TEXT NOT NULL,
  prediction_horizon  TEXT NOT NULL DEFAULT '30d',
  top_features        TEXT,
  model_version       TEXT,
  anomaly_score       DOUBLE PRECISION,
  anomaly_status      TEXT,
  anomalous_features  TEXT
);
CREATE INDEX IF NOT EXISTS idx_pred_org_asset_ts ON predictions(organisation_id, asset_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS weather_cache (
  id             BIGSERIAL PRIMARY KEY,
  latitude       DOUBLE PRECISION NOT NULL,
  longitude      DOUBLE PRECISION NOT NULL,
  timestamp      TIMESTAMPTZ NOT NULL,
  source         TEXT NOT NULL DEFAULT 'SIMULATED' CHECK (source IN ('LIVE','CACHED','SIMULATED')),
  temperature_c  DOUBLE PRECISION,
  wind_speed_kmh DOUBLE PRECISION,
  wind_direction TEXT,
  rain_mm        DOUBLE PRECISION,
  humidity       DOUBLE PRECISION,
  weather_code   INTEGER,
  severe_weather INTEGER NOT NULL DEFAULT 0,
  forecast_json  TEXT
);
CREATE INDEX IF NOT EXISTS idx_weather_loc ON weather_cache(latitude, longitude, timestamp DESC);

CREATE TABLE IF NOT EXISTS pilot_requests (
  id         TEXT PRIMARY KEY,
  org_name   TEXT NOT NULL,
  segment    TEXT NOT NULL,
  email      TEXT NOT NULL,
  dt_scale   TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE health_scores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON health_scores;
CREATE POLICY tenant_isolation ON health_scores
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE predictions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON predictions;
CREATE POLICY tenant_isolation ON predictions
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE weather_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE pilot_requests ENABLE ROW LEVEL SECURITY;

INSERT INTO schema_migrations (version) VALUES ('004_phase1_analytics_tables') ON CONFLICT DO NOTHING;

COMMIT;
