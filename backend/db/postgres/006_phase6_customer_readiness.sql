-- GridGuard AI — PostgreSQL Versioned Migration 006
-- Phase 6 Customer & Hardware Readiness: support tickets, outbound HMAC webhooks,
-- and webhook delivery audit log (all tenant-isolated with RLS).

CREATE TABLE IF NOT EXISTS support_tickets (
  ticket_id       TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  created_by      TEXT NOT NULL,
  subject         TEXT NOT NULL,
  description     TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'GENERAL' CHECK (category IN ('GENERAL','TELEMETRY','ALERTING','HARDWARE','BILLING','SECURITY')),
  priority        TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
  resolution_note TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_org_status
  ON support_tickets(organisation_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS webhooks (
  webhook_id      TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  target_url      TEXT NOT NULL,
  events          TEXT NOT NULL,
  secret_hash     TEXT NOT NULL,
  signing_secret  TEXT NOT NULL,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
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
  status          TEXT NOT NULL CHECK (status IN ('DELIVERED','FAILED','BLOCKED')),
  error           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wh_deliv_org
  ON webhook_deliveries(organisation_id, created_at DESC);

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON support_tickets;
CREATE POLICY tenant_isolation ON support_tickets
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE webhooks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON webhooks;
CREATE POLICY tenant_isolation ON webhooks
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON webhook_deliveries;
CREATE POLICY tenant_isolation ON webhook_deliveries
  USING (organisation_id = current_setting('app.current_org_id', true))
  WITH CHECK (organisation_id = current_setting('app.current_org_id', true));

INSERT INTO schema_migrations (version) VALUES ('006_phase6_customer_readiness') ON CONFLICT DO NOTHING;
