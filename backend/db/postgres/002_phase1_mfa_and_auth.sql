-- GridGuard AI — PostgreSQL Versioned Migration 002
-- Adds encrypted TOTP MFA secret columns on users.

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret_enc TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pending_secret_enc TEXT;

INSERT INTO schema_migrations (version) VALUES ('002_phase1_mfa_and_auth') ON CONFLICT DO NOTHING;

COMMIT;
