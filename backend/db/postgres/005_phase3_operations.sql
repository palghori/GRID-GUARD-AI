-- GridGuard AI — PostgreSQL Versioned Migration 005
-- Phase 3 Operations: alert dedup & escalation, linked work orders,
-- multilingual field checklists, photo-proof metadata, closure feedback,
-- offline sync idempotency, and outbound notification delivery log.

ALTER TABLE alerts ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS escalation_level INTEGER NOT NULL DEFAULT 0;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_reading_ts TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_alerts_org_asset_type_status
  ON alerts(organisation_id, asset_id, alert_type, status);

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS alert_id TEXT REFERENCES alerts(alert_id) ON DELETE SET NULL;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS closure_feedback TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS client_updated_at TIMESTAMPTZ;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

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
  completed       BOOLEAN NOT NULL DEFAULT FALSE,
  completed_by    TEXT,
  completed_at    TIMESTAMPTZ,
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
  latitude        DOUBLE PRECISION,
  longitude       DOUBLE PRECISION,
  captured_at     TIMESTAMPTZ,
  uploaded_by     TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wo_attachments_wo
  ON work_order_attachments(organisation_id, work_order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_log (
  notification_id     TEXT PRIMARY KEY,
  organisation_id     TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  channel             TEXT NOT NULL CHECK (channel IN ('EMAIL','WHATSAPP','SMS')),
  recipient           TEXT NOT NULL,
  event_type          TEXT NOT NULL,
  entity_id           TEXT,
  subject             TEXT,
  body                TEXT NOT NULL,
  status              TEXT NOT NULL CHECK (status IN ('SENT','SKIPPED','FAILED')),
  provider            TEXT NOT NULL,
  provider_message_id TEXT,
  error               TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notif_org_created
  ON notification_log(organisation_id, created_at DESC);

ALTER TABLE work_order_checklists ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON work_order_checklists;
CREATE POLICY tenant_isolation ON work_order_checklists
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE work_order_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON work_order_attachments;
CREATE POLICY tenant_isolation ON work_order_attachments
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON notification_log;
CREATE POLICY tenant_isolation ON notification_log
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

INSERT INTO schema_migrations (version) VALUES ('005_phase3_operations') ON CONFLICT DO NOTHING;
