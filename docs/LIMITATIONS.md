# GRIDGUARD — Limitations

This document accurately reflects the current capabilities and limitations of the codebase.

## This Application Is:
- A **decision-support prototype** using synthetic baseline data
- Built for **educational/hackathon** and early pilot-scoping purposes
- Designed to demonstrate concepts from modern asset-performance platforms

## This Application Is NOT:
- A certified grid-control or SCADA switching system
- Connected to live utility telemetry in production (Modbus-TCP / MQTT listeners are local prototype stubs; batch CSV ingest exists on Express)
- A replacement for trained utility engineers
- Regulatory-compliant or safety-certified
- Suitable for unsupervised production operational decisions

## Data & Financial Estimate Limitations
- All baseline sensor, asset, incident, and work-order records are **synthetically generated**
- Geographic coordinates are **fictional** and do not represent real utility locations
- Weather data may be live (Open-Meteo) when reachable, applied to fictional asset locations
- ROI calculator outputs (including the 45%–56% burnout reduction range) are **illustrative assumptions**, not measured customer results
- Database storage is currently single-node **SQLite** (local) / **Cloudflare D1** (live proxy), not PostgreSQL + TimescaleDB
- Data is currently **multi-tenant in Express** (`organisation_id` enforced on all core operational APIs with automated isolation tests), while the temporary Cloudflare Worker proxy remains single-tenant until retired

## ML Limitations
- Models are trained on **synthetic demo data** only (`v0.1.0-demo`)
- Validation uses random train/test splits rather than time-based and per-transformer holdouts
- Failure predictions are **estimates**, not guarantees
- Anomaly detection flags statistical deviation, NOT confirmed equipment faults
- Theft/AT&C flags indicate **suspected conditions needing field inspection**, never proof of theft
- Risk scores use prototype formulas with assumed weights

## Regulatory Disclaimer
- Where engineering standards are referenced (e.g., DGA diagnostics), the application only **models** standards-aware logic
- This does **NOT** constitute compliance certification (including CEA cyber security regulations)
- The DGA module is a **prototype analytics implementation**, not a certified diagnostic tool

## Security & Authentication Status
**Implemented today:**
- Backend **RBAC enforcement** (`ADMIN`, `OPERATOR`, `FIELD_ENGINEER`) via `requireAuth` and `requireRole` middleware on Express and the temporary Cloudflare Worker API
- `scrypt` password hashing with per-user salts and constant-time comparison
- HMAC-SHA256 signed `HttpOnly` session cookies backed by a revocable `sessions` table
- `AUTH_SECRET` required from the environment with no hardcoded fallback; initial seed password read from `DEMO_USER_PASSWORD`
- **Multi-tenant `organisation_id` isolation** across Express operational APIs (with automated cross-tenant isolation tests in `backend/tests/` and PostgreSQL RLS schema ready in `backend/db/postgres/001_initial_schema.sql`)
- **RFC 6238 TOTP MFA** (secret encrypted at rest with AES-256-GCM), tenant-scoped **invitation create/accept**, and single-use **password reset** endpoints in Express
- **Provider-agnostic email adapter** (`Resend` when `RESEND_API_KEY` + `EMAIL_FROM` are set; safe noop locally)
- **Standard v1 telemetry envelope** (`backend/src/schemas/telemetry.ts`), **per-device credential registry** (`/api/v1/devices`), **idempotent ingestion** (`/api/v1/ingest/telemetry` with dedup, late-data detection, physical range `BAD` flagging, and hourly rollups), and a **5-scenario device simulator** (`npm run simulate`)
- **Zod request validation**, `/api/v1` versioned routes, and OpenAPI 3.1 JSON documentation (`/api/v1/openapi.json`)
- Sliding-window rate limiting, origin-checked CSRF guards, Helmet security headers, and `256kb` JSON payload limits
- Optional application-layer ECDH P-256 + HKDF-SHA256 + AES-256-GCM payload encryption (`X-GG-Encrypted: 1`) on sensitive POST endpoints

**Still not implemented (production gaps):**
- No SSO/OAuth yet (add when required by a customer)
- No live `RESEND_API_KEY` / email domain configured in production yet
- No live managed PostgreSQL + TimescaleDB cluster or MQTT broker (EMQX/Mosquitto) connected yet (Express runs locally on SQLite with versioned migrations; SQL migrations `001`–`003` for Postgres + RLS are ready to apply)
- No encryption of database files at rest beyond host/provider defaults
- No independent penetration test, SBOM, daily tested backup/restore drills, or centralized production monitoring
- Duplicate temporary Cloudflare Worker API (`cloudflare-worker/worker.js`) remains deployed only until the Express backend is hosted reliably in production
