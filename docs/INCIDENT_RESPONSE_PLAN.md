# Incident Response Plan

## Severity Levels
| Level | Definition | Initial Response | Example |
| --- | --- | :---: | --- |
| **SEV-1** | Active breach, cross-tenant exposure, or total production outage | 15 min | Auth bypass, leaked DB credential, API down |
| **SEV-2** | Major feature degradation or live telemetry ingestion outage | 1 hour | MQTT broker disconnected, Postgres pool exhausted |
| **SEV-3** | Minor defect, single-device issue, or non-critical latency spike | 1 business day | Transient alert email failure, stale single sensor |

## Response Playbook
1. **Detect & Triage:**
   - Monitor `/api/health`, `/api/health/db`, `/api/status` (`mqtt.connected`), and authenticated `/api/metrics` (`status_5xx`, `latency_ms.p95`, `rate_limited_429`).
   - Capture the offending `X-Request-Id` header from logs or client reports.
2. **Contain:**
   - Compromised device: `POST /api/v1/devices/:deviceId/revoke`.
   - Compromised user/session: revoke sessions (`UPDATE sessions SET revoked_at = now()`), force password reset, enable TOTP MFA.
   - Compromised secret/API key: rotate immediately in Supabase / Resend / flespi / Render and redeploy.
   - Bad release: follow [BACKUP_AND_ROLLBACK.md](BACKUP_AND_ROLLBACK.md).
3. **Recover & Verify:**
   - Confirm `GET /api/health/db` returns `{"driver":"postgres","ok":true}`.
   - Confirm `GET /api/status` reports `mqtt.connected: true` and `email_configured: true`.
   - Audit `GET /api/v1/audit` for unauthorized actions during the incident window.
4. **Communicate & Post-Mortem:**
   - Notify affected utility administrators within SLA (and regulator per applicable CERT-In / CEA timelines once in production).
   - Write a blameless post-mortem within 48 hours covering timeline, root cause, customer impact, and preventive CI/monitoring checks.
