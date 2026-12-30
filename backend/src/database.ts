import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DEFAULT_DB_PATH = path.join(__dirname, '..', '..', 'data', 'gridguard.db');
export const DEFAULT_ORG_ID = 'ORG-DEFAULT-01';

let db: Database.Database;

function ensureColumn(target: Database.Database, table: string, column: string, definition: string): void {
  const cols = target.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (cols.length === 0) return;
  if (!cols.some((c) => c.name === column)) {
    target.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runMigrations(target: Database.Database): void {
  target.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    (target.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: string }>).map(
      (r) => r.version
    )
  );

  if (!applied.has('002_phase1_multitenant')) {
    const migrate = target.transaction(() => {
      target.exec(`
        CREATE TABLE IF NOT EXISTS organisations (
          organisation_id TEXT PRIMARY KEY,
          name            TEXT NOT NULL,
          slug            TEXT UNIQUE NOT NULL,
          plan            TEXT NOT NULL DEFAULT 'PILOT' CHECK(plan IN ('PILOT','STANDARD','ENTERPRISE')),
          data_region     TEXT NOT NULL DEFAULT 'ap-south-1',
          status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED')),
          created_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sites (
          site_id         TEXT PRIMARY KEY,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id),
          name            TEXT NOT NULL,
          region          TEXT NOT NULL,
          state           TEXT,
          latitude        REAL,
          longitude       REAL,
          created_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS devices (
          device_id        TEXT PRIMARY KEY,
          organisation_id  TEXT NOT NULL REFERENCES organisations(organisation_id),
          asset_id         TEXT REFERENCES assets(asset_id),
          protocol         TEXT NOT NULL DEFAULT 'MQTT_TLS' CHECK(protocol IN ('MQTT_TLS','MODBUS_TCP','CSV_BATCH')),
          credential_hash  TEXT NOT NULL,
          status           TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','OFFLINE','REVOKED')),
          firmware_version TEXT,
          last_seen_at     TEXT,
          created_at       TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invitations (
          invitation_id   TEXT PRIMARY KEY,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id),
          email           TEXT NOT NULL,
          role            TEXT NOT NULL CHECK(role IN ('ADMIN','OPERATOR','FIELD_ENGINEER')),
          token_hash      TEXT UNIQUE NOT NULL,
          invited_by      TEXT NOT NULL,
          expires_at      TEXT NOT NULL,
          accepted_at     TEXT,
          created_at      TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS password_resets (
          reset_id   TEXT PRIMARY KEY,
          user_id    TEXT NOT NULL,
          token_hash TEXT UNIQUE NOT NULL,
          expires_at TEXT NOT NULL,
          used_at    TEXT,
          created_at TEXT NOT NULL
        );
      `);

      const now = new Date().toISOString();
      target
        .prepare(
          `INSERT OR IGNORE INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
           VALUES (?, 'GridGuard Demo Utility', 'gridguard-demo', 'PILOT', 'ap-south-1', 'ACTIVE', ?)`
        )
        .run(DEFAULT_ORG_ID, now);

      const tenantTables = [
        'substations',
        'assets',
        'sensor_readings',
        'incidents',
        'work_orders',
        'crews',
        'alerts',
        'health_scores',
        'predictions',
        'audit_log',
        'thresholds',
      ];
      for (const tbl of tenantTables) {
        ensureColumn(target, tbl, 'organisation_id', `TEXT NOT NULL DEFAULT '${DEFAULT_ORG_ID}'`);
        target.prepare(`UPDATE ${tbl} SET organisation_id = ? WHERE organisation_id IS NULL OR organisation_id = ''`).run(DEFAULT_ORG_ID);
      }

      ensureColumn(target, 'sensor_readings', 'device_id', 'TEXT');
      ensureColumn(target, 'sensor_readings', 'sequence_number', 'INTEGER');
      ensureColumn(target, 'sensor_readings', 'quality_flag', "TEXT NOT NULL DEFAULT 'GOOD'");

      target.exec(`
        CREATE INDEX IF NOT EXISTS idx_assets_org ON assets(organisation_id);
        CREATE INDEX IF NOT EXISTS idx_alerts_org ON alerts(organisation_id, status);
        CREATE INDEX IF NOT EXISTS idx_wo_org ON work_orders(organisation_id, status);
        CREATE INDEX IF NOT EXISTS idx_incidents_org ON incidents(organisation_id);
        CREATE INDEX IF NOT EXISTS idx_crews_org ON crews(organisation_id);
        CREATE INDEX IF NOT EXISTS idx_sensor_org_asset_ts ON sensor_readings(organisation_id, asset_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_devices_org ON devices(organisation_id);
      `);

      target
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run('002_phase1_multitenant', now);
    });

    migrate();
  }

  if (!applied.has('003_phase2_pipeline')) {
    const migrateV3 = target.transaction(() => {
      target.exec(`
        CREATE TABLE IF NOT EXISTS sensor_rollups_hourly (
          organisation_id     TEXT NOT NULL REFERENCES organisations(organisation_id),
          asset_id            TEXT NOT NULL REFERENCES assets(asset_id),
          bucket_hour         TEXT NOT NULL,
          reading_count       INTEGER NOT NULL DEFAULT 0,
          bad_count           INTEGER NOT NULL DEFAULT 0,
          avg_temperature     REAL,
          max_temperature     REAL,
          avg_load_percent    REAL,
          max_load_percent    REAL,
          avg_oil_temperature REAL,
          avg_unbalance       REAL,
          PRIMARY KEY (organisation_id, asset_id, bucket_hour)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_sensor_dedup_seq
          ON sensor_readings(organisation_id, device_id, sequence_number)
          WHERE device_id IS NOT NULL AND sequence_number IS NOT NULL;

        CREATE INDEX IF NOT EXISTS idx_rollup_org_asset_hr
          ON sensor_rollups_hourly(organisation_id, asset_id, bucket_hour);
      `);

      target
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run('003_phase2_pipeline', new Date().toISOString());
    });

    migrateV3();
  }

  if (!applied.has('004_phase3_operations')) {
    const migrateV4 = target.transaction(() => {
      ensureColumn(target, 'alerts', 'occurrence_count', 'INTEGER NOT NULL DEFAULT 1');
      ensureColumn(target, 'alerts', 'last_seen_at', 'TEXT');
      ensureColumn(target, 'alerts', 'escalation_level', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn(target, 'alerts', 'escalated_at', 'TEXT');
      ensureColumn(target, 'alerts', 'source_reading_ts', 'TEXT');

      ensureColumn(target, 'work_orders', 'alert_id', 'TEXT');
      ensureColumn(target, 'work_orders', 'closure_feedback', 'TEXT');
      ensureColumn(target, 'work_orders', 'client_updated_at', 'TEXT');
      ensureColumn(target, 'work_orders', 'idempotency_key', 'TEXT');

      target.exec(`
        CREATE INDEX IF NOT EXISTS idx_alerts_org_asset_type_status
          ON alerts(organisation_id, asset_id, alert_type, status);
        CREATE INDEX IF NOT EXISTS idx_wo_org_alert
          ON work_orders(organisation_id, alert_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_wo_org_idempotency
          ON work_orders(organisation_id, idempotency_key)
          WHERE idempotency_key IS NOT NULL;

        CREATE TABLE IF NOT EXISTS work_order_checklists (
          item_id         TEXT PRIMARY KEY,
          work_order_id   TEXT NOT NULL REFERENCES work_orders(work_order_id) ON DELETE CASCADE,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          sort_order      INTEGER NOT NULL DEFAULT 0,
          label_en        TEXT NOT NULL,
          label_hi        TEXT NOT NULL,
          label_gu        TEXT NOT NULL,
          completed       INTEGER NOT NULL DEFAULT 0,
          completed_by    TEXT,
          completed_at    TEXT,
          note            TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_wo_checklist_wo
          ON work_order_checklists(organisation_id, work_order_id, sort_order);

        CREATE TABLE IF NOT EXISTS work_order_attachments (
          attachment_id   TEXT PRIMARY KEY,
          work_order_id   TEXT NOT NULL REFERENCES work_orders(work_order_id) ON DELETE CASCADE,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          file_name       TEXT NOT NULL,
          storage_key     TEXT NOT NULL,
          mime_type       TEXT NOT NULL,
          size_bytes      INTEGER NOT NULL DEFAULT 0,
          sha256          TEXT,
          caption         TEXT,
          latitude        REAL,
          longitude       REAL,
          captured_at     TEXT,
          uploaded_by     TEXT NOT NULL,
          created_at      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_wo_attachments_wo
          ON work_order_attachments(organisation_id, work_order_id, created_at);

        CREATE TABLE IF NOT EXISTS notification_log (
          notification_id     TEXT PRIMARY KEY,
          organisation_id     TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          channel             TEXT NOT NULL CHECK(channel IN ('EMAIL','WHATSAPP','SMS','TELEGRAM')),
          recipient           TEXT NOT NULL,
          event_type          TEXT NOT NULL,
          entity_id           TEXT,
          subject             TEXT,
          body                TEXT NOT NULL,
          status              TEXT NOT NULL CHECK(status IN ('SENT','SKIPPED','FAILED')),
          provider            TEXT NOT NULL,
          provider_message_id TEXT,
          error               TEXT,
          created_at          TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notif_org_created
          ON notification_log(organisation_id, created_at);
      `);

      target
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run('004_phase3_operations', new Date().toISOString());
    });

    migrateV4();
  }

  if (!applied.has('005_phase6_customer_readiness')) {
    const migrateV5 = target.transaction(() => {
      target.exec(`
        CREATE TABLE IF NOT EXISTS support_tickets (
          ticket_id       TEXT PRIMARY KEY,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          created_by      TEXT NOT NULL,
          subject         TEXT NOT NULL,
          description     TEXT NOT NULL,
          category        TEXT NOT NULL DEFAULT 'GENERAL' CHECK(category IN ('GENERAL','TELEMETRY','ALERTING','HARDWARE','BILLING','SECURITY')),
          priority        TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
          status          TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
          resolution_note TEXT,
          created_at      TEXT NOT NULL,
          updated_at      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_support_org_status
          ON support_tickets(organisation_id, status, created_at);

        CREATE TABLE IF NOT EXISTS webhooks (
          webhook_id      TEXT PRIMARY KEY,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          name            TEXT NOT NULL,
          target_url      TEXT NOT NULL,
          events          TEXT NOT NULL,
          secret_hash     TEXT NOT NULL,
          signing_secret  TEXT NOT NULL,
          enabled         INTEGER NOT NULL DEFAULT 1,
          created_by      TEXT NOT NULL,
          created_at      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_webhooks_org
          ON webhooks(organisation_id, enabled);

        CREATE TABLE IF NOT EXISTS webhook_deliveries (
          delivery_id     TEXT PRIMARY KEY,
          webhook_id      TEXT NOT NULL REFERENCES webhooks(webhook_id) ON DELETE CASCADE,
          organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
          event_type      TEXT NOT NULL,
          payload_json    TEXT NOT NULL,
          status_code     INTEGER,
          status          TEXT NOT NULL CHECK(status IN ('DELIVERED','FAILED','BLOCKED')),
          error           TEXT,
          created_at      TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_wh_deliv_org
          ON webhook_deliveries(organisation_id, created_at);
      `);

      target
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run('005_phase6_customer_readiness', new Date().toISOString());
    });

    migrateV5();
  }
}

export function getDb(): Database.Database {
  if (!db) {
    const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    db = new Database(dbPath);
    if (dbPath !== ':memory:') {
      db.pragma('journal_mode = WAL');
    }
    db.pragma('foreign_keys = ON');
  }
  return db;
}

export function initializeDatabase(): void {
  const db = getDb();

  db.exec(`
    -- ============================================================
    -- SUBSTATIONS
    -- ============================================================
    CREATE TABLE IF NOT EXISTS substations (
      substation_id   TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      latitude        REAL NOT NULL,
      longitude       REAL NOT NULL,
      region          TEXT NOT NULL,
      zone            TEXT,
      voltage_level   TEXT,
      importance      TEXT DEFAULT 'STANDARD',
      connected_feeders INTEGER DEFAULT 0,
      redundancy      TEXT DEFAULT 'N-1'
    );

    -- ============================================================
    -- ASSETS (Transformers, Breakers, Feeders, etc.)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS assets (
      asset_id              TEXT PRIMARY KEY,
      asset_name            TEXT NOT NULL,
      asset_type            TEXT NOT NULL CHECK(asset_type IN ('Transformer','Substation','Feeder','Breaker','Renewable')),
      manufacturer          TEXT,
      model                 TEXT,
      serial_number         TEXT,
      installation_date     TEXT,
      commissioning_date    TEXT,
      latitude              REAL NOT NULL,
      longitude             REAL NOT NULL,
      region                TEXT NOT NULL,
      zone                  TEXT,
      substation_id         TEXT REFERENCES substations(substation_id),
      rated_power_mva       REAL,
      voltage_level         TEXT,
      criticality           TEXT DEFAULT 'MEDIUM' CHECK(criticality IN ('LOW','MEDIUM','HIGH','CRITICAL')),
      customers_served      INTEGER DEFAULT 0,
      critical_load         INTEGER DEFAULT 0,
      maintenance_status    TEXT DEFAULT 'UP_TO_DATE',
      health_status         TEXT DEFAULT 'HEALTHY' CHECK(health_status IN ('HEALTHY','WATCH','WARNING','CRITICAL','UNKNOWN')),
      last_inspection       TEXT,
      last_maintenance      TEXT,
      next_scheduled_maintenance TEXT
    );

    -- ============================================================
    -- SENSOR READINGS (time-series)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS sensor_readings (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id              TEXT NOT NULL REFERENCES assets(asset_id),
      timestamp             TEXT NOT NULL,
      temperature           REAL,
      winding_temperature   REAL,
      hotspot_temperature   REAL,
      load_percent          REAL,
      current_a             REAL,
      voltage_kv            REAL,
      vibration             REAL,
      humidity              REAL,
      oil_temperature       REAL,
      oil_moisture          REAL,
      hydrogen              REAL,
      methane               REAL,
      acetylene             REAL,
      ethylene              REAL,
      ethane                REAL,
      carbon_monoxide       REAL,
      carbon_dioxide        REAL,
      power_factor          REAL,
      harmonic_distortion   REAL,
      current_unbalance     REAL,
      voltage_unbalance     REAL,
      bushing_capacitance   REAL,
      bushing_tandelta      REAL,
      tap_changer_operations INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_sensor_asset_ts ON sensor_readings(asset_id, timestamp);

    -- ============================================================
    -- THRESHOLDS (configurable, central)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS thresholds (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_type    TEXT NOT NULL,
      sensor_field  TEXT NOT NULL,
      watch_low     REAL,
      watch_high    REAL,
      warning_low   REAL,
      warning_high  REAL,
      critical_low  REAL,
      critical_high REAL,
      unit          TEXT,
      UNIQUE(asset_type, sensor_field)
    );

    -- ============================================================
    -- INCIDENTS (historical)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS incidents (
      incident_id           TEXT PRIMARY KEY,
      asset_id              TEXT NOT NULL REFERENCES assets(asset_id),
      timestamp             TEXT NOT NULL,
      incident_type         TEXT NOT NULL,
      severity              TEXT NOT NULL CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
      duration_hours        REAL,
      root_cause            TEXT,
      weather_condition     TEXT,
      load_condition        TEXT,
      maintenance_before    INTEGER DEFAULT 0,
      resolution            TEXT,
      downtime_hours        REAL,
      customers_affected    INTEGER DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_incident_asset ON incidents(asset_id);

    -- ============================================================
    -- WORK ORDERS
    -- ============================================================
    CREATE TABLE IF NOT EXISTS work_orders (
      work_order_id         TEXT PRIMARY KEY,
      asset_id              TEXT NOT NULL REFERENCES assets(asset_id),
      type                  TEXT NOT NULL,
      priority              TEXT NOT NULL CHECK(priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
      created_at            TEXT NOT NULL,
      recommended_by        TEXT DEFAULT 'SYSTEM',
      assigned_crew         TEXT REFERENCES crews(crew_id),
      status                TEXT DEFAULT 'NEW' CHECK(status IN ('NEW','ASSIGNED','IN_PROGRESS','BLOCKED','COMPLETED','CANCELLED')),
      due_date              TEXT,
      notes                 TEXT,
      resolution            TEXT,
      completed_at          TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_wo_asset ON work_orders(asset_id);
    CREATE INDEX IF NOT EXISTS idx_wo_status ON work_orders(status);

    -- ============================================================
    -- CREWS
    -- ============================================================
    CREATE TABLE IF NOT EXISTS crews (
      crew_id               TEXT PRIMARY KEY,
      crew_name             TEXT NOT NULL,
      skills                TEXT,
      base_latitude         REAL,
      base_longitude        REAL,
      base_location         TEXT,
      availability          TEXT DEFAULT 'AVAILABLE' CHECK(availability IN ('AVAILABLE','ASSIGNED','TRAVELING','ON_SITE','OFF_DUTY')),
      shift                 TEXT,
      status                TEXT DEFAULT 'ACTIVE',
      capacity              INTEGER DEFAULT 4
    );

    -- ============================================================
    -- WEATHER CACHE
    -- ============================================================
    CREATE TABLE IF NOT EXISTS weather_cache (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      latitude      REAL NOT NULL,
      longitude     REAL NOT NULL,
      timestamp     TEXT NOT NULL,
      source        TEXT DEFAULT 'SIMULATED' CHECK(source IN ('LIVE','CACHED','SIMULATED')),
      temperature_c REAL,
      wind_speed_kmh REAL,
      wind_direction TEXT,
      rain_mm       REAL,
      humidity      REAL,
      weather_code  INTEGER,
      severe_weather INTEGER DEFAULT 0,
      forecast_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_weather_loc ON weather_cache(latitude, longitude, timestamp);

    -- ============================================================
    -- HEALTH SCORES (computed / cached)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS health_scores (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id        TEXT NOT NULL REFERENCES assets(asset_id),
      timestamp       TEXT NOT NULL,
      overall_score   REAL NOT NULL,
      sensor_score    REAL,
      anomaly_score   REAL,
      maintenance_score REAL,
      historical_score REAL,
      age_score       REAL,
      contributors    TEXT,
      UNIQUE(asset_id, timestamp)
    );

    -- ============================================================
    -- PREDICTIONS (from ML service)
    -- ============================================================
    CREATE TABLE IF NOT EXISTS predictions (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id            TEXT NOT NULL REFERENCES assets(asset_id),
      timestamp           TEXT NOT NULL,
      failure_probability REAL NOT NULL,
      risk_band           TEXT NOT NULL,
      prediction_horizon  TEXT DEFAULT '30d',
      top_features        TEXT,
      model_version       TEXT,
      anomaly_score       REAL,
      anomaly_status      TEXT,
      anomalous_features  TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_pred_asset ON predictions(asset_id);

    -- ============================================================
    -- ALERTS
    -- ============================================================
    CREATE TABLE IF NOT EXISTS alerts (
      alert_id      TEXT PRIMARY KEY,
      asset_id      TEXT REFERENCES assets(asset_id),
      timestamp     TEXT NOT NULL,
      alert_type    TEXT NOT NULL,
      severity      TEXT NOT NULL CHECK(severity IN ('INFO','LOW','MEDIUM','HIGH','CRITICAL')),
      title         TEXT NOT NULL,
      message       TEXT,
      status        TEXT DEFAULT 'UNREAD' CHECK(status IN ('UNREAD','ACKNOWLEDGED','RESOLVED')),
      acknowledged_by TEXT,
      resolved_at   TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_alert_status ON alerts(status);

    -- ============================================================
    -- AUDIT LOG
    -- ============================================================
    CREATE TABLE IF NOT EXISTS audit_log (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp   TEXT NOT NULL,
      user_id     TEXT,
      action      TEXT NOT NULL,
      entity_type TEXT,
      entity_id   TEXT,
      details     TEXT
    );
  `);

  runMigrations(db);
  console.log('[DB] Database initialized successfully');
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined as unknown as Database.Database;
  }
}
