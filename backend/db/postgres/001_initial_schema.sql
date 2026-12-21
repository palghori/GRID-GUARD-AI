-- GridGuard AI — PostgreSQL + TimescaleDB Versioned Migration 001
-- Models every Phase 1 entity with strict multi-tenant organisation_id isolation
-- and Row-Level Security (RLS) policies.
-- Apply with: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f 001_initial_schema.sql

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Optionally enable TimescaleDB if installed in the target cluster:
-- CREATE EXTENSION IF NOT EXISTS timescaledb;

-- ============================================================
-- TENANCY ROOT: ORGANISATIONS & SITES
-- ============================================================
CREATE TABLE IF NOT EXISTS organisations (
  organisation_id TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  slug            TEXT UNIQUE NOT NULL,
  plan            TEXT NOT NULL DEFAULT 'PILOT' CHECK (plan IN ('PILOT','STANDARD','ENTERPRISE')),
  data_region     TEXT NOT NULL DEFAULT 'ap-south-1',
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sites (
  site_id         TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  region          TEXT NOT NULL,
  state           TEXT,
  latitude        DOUBLE PRECISION,
  longitude       DOUBLE PRECISION,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sites_org ON sites(organisation_id);

-- ============================================================
-- SUBSTATIONS & TRANSFORMERS (ASSETS)
-- ============================================================
CREATE TABLE IF NOT EXISTS substations (
  substation_id     TEXT PRIMARY KEY,
  organisation_id   TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  site_id           TEXT REFERENCES sites(site_id) ON DELETE SET NULL,
  name              TEXT NOT NULL,
  latitude          DOUBLE PRECISION NOT NULL,
  longitude         DOUBLE PRECISION NOT NULL,
  region            TEXT NOT NULL,
  zone              TEXT,
  voltage_level     TEXT,
  importance        TEXT NOT NULL DEFAULT 'STANDARD',
  connected_feeders INTEGER NOT NULL DEFAULT 0,
  redundancy        TEXT NOT NULL DEFAULT 'N-1'
);
CREATE INDEX IF NOT EXISTS idx_substations_org ON substations(organisation_id);

CREATE TABLE IF NOT EXISTS assets (
  asset_id                   TEXT PRIMARY KEY,
  organisation_id            TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  substation_id              TEXT REFERENCES substations(substation_id) ON DELETE SET NULL,
  asset_name                 TEXT NOT NULL,
  asset_type                 TEXT NOT NULL CHECK (asset_type IN ('Transformer','Substation','Feeder','Breaker','Renewable')),
  manufacturer               TEXT,
  model                      TEXT,
  serial_number              TEXT,
  installation_date          DATE,
  commissioning_date         DATE,
  latitude                   DOUBLE PRECISION NOT NULL,
  longitude                  DOUBLE PRECISION NOT NULL,
  region                     TEXT NOT NULL,
  zone                       TEXT,
  rated_power_mva            DOUBLE PRECISION,
  voltage_level              TEXT,
  criticality                TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (criticality IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  customers_served           INTEGER NOT NULL DEFAULT 0,
  critical_load              INTEGER NOT NULL DEFAULT 0,
  maintenance_status         TEXT NOT NULL DEFAULT 'UP_TO_DATE',
  health_status              TEXT NOT NULL DEFAULT 'HEALTHY' CHECK (health_status IN ('HEALTHY','WATCH','WARNING','CRITICAL','UNKNOWN')),
  last_inspection            TIMESTAMPTZ,
  last_maintenance           TIMESTAMPTZ,
  next_scheduled_maintenance TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_assets_org ON assets(organisation_id, health_status);

-- ============================================================
-- DEVICES (Per-device identity & credentials for MQTT/Modbus edge)
-- ============================================================
CREATE TABLE IF NOT EXISTS devices (
  device_id         TEXT PRIMARY KEY,
  organisation_id   TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id          TEXT REFERENCES assets(asset_id) ON DELETE SET NULL,
  protocol          TEXT NOT NULL DEFAULT 'MQTT_TLS' CHECK (protocol IN ('MQTT_TLS','MODBUS_TCP','CSV_BATCH')),
  credential_hash   TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','OFFLINE','REVOKED')),
  firmware_version  TEXT,
  last_seen_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_devices_org ON devices(organisation_id);

-- ============================================================
-- SENSOR READINGS (TimescaleDB hypertable target)
-- ============================================================
CREATE TABLE IF NOT EXISTS sensor_readings (
  organisation_id        TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id               TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  device_id              TEXT REFERENCES devices(device_id) ON DELETE SET NULL,
  timestamp              TIMESTAMPTZ NOT NULL,
  sequence_number        BIGINT,
  quality_flag           TEXT NOT NULL DEFAULT 'GOOD' CHECK (quality_flag IN ('GOOD','SUSPECT','BAD','ESTIMATED')),
  temperature            DOUBLE PRECISION,
  winding_temperature    DOUBLE PRECISION,
  hotspot_temperature    DOUBLE PRECISION,
  load_percent           DOUBLE PRECISION,
  current_a              DOUBLE PRECISION,
  voltage_kv             DOUBLE PRECISION,
  vibration              DOUBLE PRECISION,
  humidity               DOUBLE PRECISION,
  oil_temperature        DOUBLE PRECISION,
  oil_moisture           DOUBLE PRECISION,
  hydrogen               DOUBLE PRECISION,
  methane                DOUBLE PRECISION,
  acetylene              DOUBLE PRECISION,
  ethylene               DOUBLE PRECISION,
  ethane                 DOUBLE PRECISION,
  carbon_monoxide        DOUBLE PRECISION,
  carbon_dioxide         DOUBLE PRECISION,
  power_factor           DOUBLE PRECISION,
  harmonic_distortion    DOUBLE PRECISION,
  current_unbalance      DOUBLE PRECISION,
  voltage_unbalance      DOUBLE PRECISION,
  bushing_capacitance    DOUBLE PRECISION,
  bushing_tandelta       DOUBLE PRECISION,
  tap_changer_operations INTEGER,
  UNIQUE (organisation_id, asset_id, device_id, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_sensor_org_asset_ts ON sensor_readings(organisation_id, asset_id, timestamp DESC);
-- SELECT create_hypertable('sensor_readings', 'timestamp', if_not_exists => TRUE);

-- ============================================================
-- USERS, SESSIONS, INVITATIONS, PASSWORD RESETS
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  email           TEXT UNIQUE NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('ADMIN','OPERATOR','FIELD_ENGINEER')),
  region          TEXT NOT NULL,
  mfa_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_org ON users(organisation_id);

CREATE TABLE IF NOT EXISTS sessions (
  session_id        TEXT PRIMARY KEY,
  organisation_id   TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role              TEXT NOT NULL,
  ip_address        TEXT,
  user_agent        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked_at        TIMESTAMPTZ,
  pending_revoke_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS invitations (
  invitation_id   TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  email           TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('ADMIN','OPERATOR','FIELD_ENGINEER')),
  token_hash      TEXT UNIQUE NOT NULL,
  invited_by      TEXT NOT NULL REFERENCES users(id),
  expires_at      TIMESTAMPTZ NOT NULL,
  accepted_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_resets (
  reset_id        TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      TEXT UNIQUE NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- CREWS, INCIDENTS, WORK ORDERS, ALERTS, THRESHOLDS, AUDIT LOG
-- ============================================================
CREATE TABLE IF NOT EXISTS crews (
  crew_id         TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  crew_name       TEXT NOT NULL,
  skills          TEXT,
  base_latitude   DOUBLE PRECISION,
  base_longitude  DOUBLE PRECISION,
  base_location   TEXT,
  availability    TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (availability IN ('AVAILABLE','ASSIGNED','TRAVELING','ON_SITE','OFF_DUTY')),
  shift           TEXT,
  status          TEXT NOT NULL DEFAULT 'ACTIVE',
  capacity        INTEGER NOT NULL DEFAULT 4
);
CREATE INDEX IF NOT EXISTS idx_crews_org ON crews(organisation_id);

CREATE TABLE IF NOT EXISTS incidents (
  incident_id        TEXT PRIMARY KEY,
  organisation_id    TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id           TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  timestamp          TIMESTAMPTZ NOT NULL,
  incident_type      TEXT NOT NULL,
  severity           TEXT NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  duration_hours     DOUBLE PRECISION,
  root_cause         TEXT,
  weather_condition  TEXT,
  load_condition     TEXT,
  maintenance_before BOOLEAN NOT NULL DEFAULT FALSE,
  resolution         TEXT,
  downtime_hours     DOUBLE PRECISION,
  customers_affected INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_incidents_org_asset ON incidents(organisation_id, asset_id);

CREATE TABLE IF NOT EXISTS work_orders (
  work_order_id   TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id        TEXT NOT NULL REFERENCES assets(asset_id) ON DELETE CASCADE,
  type            TEXT NOT NULL,
  priority        TEXT NOT NULL CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  recommended_by  TEXT NOT NULL DEFAULT 'SYSTEM',
  assigned_crew   TEXT REFERENCES crews(crew_id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','ASSIGNED','IN_PROGRESS','BLOCKED','COMPLETED','CANCELLED')),
  due_date        TIMESTAMPTZ,
  notes           TEXT,
  resolution      TEXT,
  completed_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wo_org_status ON work_orders(organisation_id, status);

CREATE TABLE IF NOT EXISTS alerts (
  alert_id        TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_id        TEXT REFERENCES assets(asset_id) ON DELETE SET NULL,
  timestamp       TIMESTAMPTZ NOT NULL,
  alert_type      TEXT NOT NULL,
  severity        TEXT NOT NULL CHECK (severity IN ('INFO','LOW','MEDIUM','HIGH','CRITICAL')),
  title           TEXT NOT NULL,
  message         TEXT,
  status          TEXT NOT NULL DEFAULT 'UNREAD' CHECK (status IN ('UNREAD','ACKNOWLEDGED','RESOLVED')),
  acknowledged_by TEXT,
  resolved_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_alerts_org_status ON alerts(organisation_id, status);

CREATE TABLE IF NOT EXISTS thresholds (
  id              BIGSERIAL PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  asset_type      TEXT NOT NULL,
  sensor_field    TEXT NOT NULL,
  watch_low       DOUBLE PRECISION,
  watch_high      DOUBLE PRECISION,
  warning_low     DOUBLE PRECISION,
  warning_high    DOUBLE PRECISION,
  critical_low    DOUBLE PRECISION,
  critical_high   DOUBLE PRECISION,
  unit            TEXT,
  UNIQUE (organisation_id, asset_type, sensor_field)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id              BIGSERIAL PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  timestamp       TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id         TEXT,
  action          TEXT NOT NULL,
  entity_type     TEXT,
  entity_id       TEXT,
  details         JSONB
);
CREATE INDEX IF NOT EXISTS idx_audit_org_ts ON audit_log(organisation_id, timestamp DESC);

-- ============================================================
-- ROW-LEVEL SECURITY (enforce tenant boundary in Postgres itself)
-- App sets `SET LOCAL app.current_org_id = '<org_id>';` per request transaction.
-- ============================================================
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'sites','substations','assets','devices','sensor_readings',
    'users','sessions','invitations','crews','incidents',
    'work_orders','alerts','thresholds','audit_log'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organisation_id = current_setting(''app.current_org_id'', true)) WITH CHECK (organisation_id = current_setting(''app.current_org_id'', true));',
      tbl
    );
  END LOOP;
END $$;

INSERT INTO schema_migrations (version) VALUES ('001_initial_schema') ON CONFLICT DO NOTHING;

COMMIT;
