-- GridGuard AI — PostgreSQL Versioned Migration 007
-- Optional free Telegram Bot notification channel (zero cost, unlimited alert messages).

ALTER TABLE notification_log DROP CONSTRAINT IF EXISTS notification_log_channel_check;
ALTER TABLE notification_log
  ADD CONSTRAINT notification_log_channel_check
  CHECK (channel IN ('EMAIL','WHATSAPP','SMS','TELEGRAM'));

INSERT INTO schema_migrations (version) VALUES ('007_free_telegram_channel') ON CONFLICT DO NOTHING;
