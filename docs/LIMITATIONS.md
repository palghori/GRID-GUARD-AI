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
- Data is currently **single-tenant** (no `organisation_id` isolation across customers)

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
- Sliding-window rate limiting, origin-checked CSRF guards, Helmet security headers, and `256kb` JSON payload limits
- Optional application-layer ECDH P-256 + HKDF-SHA256 + AES-256-GCM payload encryption (`X-GG-Encrypted: 1`) on sensitive POST endpoints

**Still not implemented (production gaps):**
- No MFA/TOTP, SSO/OAuth, password reset flow, or user invitations
- No encryption of database files at rest beyond host/provider defaults
- Some legacy audit-log writes in Express still need cleanup to record the authenticated session user instead of a placeholder ID
- No independent penetration test, SBOM, daily tested backup/restore drills, or centralized production monitoring
- Duplicate temporary Cloudflare Worker API (`cloudflare-worker/worker.js`) remains deployed only until the Express backend is hosted reliably in production
