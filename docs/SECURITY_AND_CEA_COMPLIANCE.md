# Security Architecture, India Data Residency & CEA Cyber Security Readiness

> **Notice:** Regulatory notes below are an engineering readiness checklist, not legal advice. Engage a qualified power-sector cyber security adviser to confirm obligations under the **CEA (Cyber Security in Power Sector) Regulations** (effective **1 April 2027**).

## 1. Security Architecture Summary (for Customer IT Teams)
- **Transport & App Security:** HTTPS/TLS everywhere; Helmet CSP, `frame-ancestors 'none'`, strict `Referrer-Policy`, CORS allowlist, CSRF origin check on mutations, global rate limit (`300 req/min`) + stricter auth rate limit (`30 req/min`), and `X-Request-Id` correlation headers.
- **Authentication & RBAC:** HttpOnly session cookies, `scrypt` salted password hashes, optional RFC 6238 TOTP MFA, one-time hashed password-reset and invitation tokens, 3 roles (`ADMIN`, `OPERATOR`, `FIELD_ENGINEER`).
- **Multi-Tenant Isolation:** Every customer table carries `organisation_id`, enforced BOTH in Express query filters AND in PostgreSQL **Row-Level Security (RLS)** via per-transaction `SET LOCAL app.current_org_id`. Automated tests prove cross-tenant isolation.
- **Device & Telemetry Security:** Each edge device has a unique SHA-256-hashed `ggd_...` key verified with `crypto.timingSafeEqual`, instant revocation (`POST /api/v1/devices/:id/revoke`), and TLS verification (`rejectUnauthorized: true`) on `mqtts://`.
- **Logging & Secrets:** Zero hardcoded secrets in repo (enforced in CI by `Secret & Password Hygiene`); `redactSecrets()` scrubs passwords, tokens, API keys, and DB URIs.
- **SBOM & Dependency Audit:** Machine-readable CycloneDX 1.5 inventory at [sbom.cdx.json](sbom.cdx.json) (46 components), regenerated via `node backend/scripts/generate-sbom.mjs`. CI runs `npm audit --omit=dev --audit-level=high`.
- **Custom Payload E2EE Status:** Current ECDH P-256 + AES-256-GCM envelope (`frontend/lib/e2ee.ts`) remains active pending an independent pen-test review. Because HTTPS/TLS already secures transport, standardising on pure TLS 1.3 + signed requests may simplify future hardware/mobile clients.

## 2. India-Only Data Storage Plan
| Layer | Current Pilot Hosting | Target Regulated Production (India-Only) |
| --- | --- | --- |
| **Database** | Supabase PostgreSQL — **Mumbai (`ap-south-1`)** ✅ | AWS RDS / Supabase / AlloyDB — **Mumbai or Hyderabad** |
| **Core API** | Render Free — **Oregon (US-West)** ⚠️ | India-region container host (AWS ECS/EKS `ap-south-1`, GCP `asia-south1`, or utility VPC) |
| **MQTT Broker** | flespi Free — **EU** ⚠️ | Self-hosted Eclipse Mosquitto / EMQX in **`ap-south-1` Mumbai** (template in `docker/docker-compose.yml`) |
| **Frontend** | Cloudflare Pages (edge CDN, static UI) | Cloudflare Pages / India-region origin |
| **Email** | Resend (transactional only, no telemetry) | India-region SMTP / SES `ap-south-1` |

## 3. CEA Cyber Security Regulations (1 April 2027) Engineering Checklist
- [x] Read-only telemetry posture (no remote breaker/switching control commands in backend or edge simulator).
- [x] Role-based access control, MFA capability, and immutable audit log (`audit_log`).
- [x] Per-device unique credentials with revocation and TLS transport.
- [x] Machine-readable SBOM (`docs/sbom.cdx.json`) and CI secret/dependency checks.
- [x] Documented backup/restore, rollback, and incident response runbooks.
- [ ] Move Express API and MQTT broker from US/EU pilot tiers into India-only (`ap-south-1`) hosting — **ready-to-deploy pack created at [deploy/india/README.md](../deploy/india/README.md)**.
- [ ] Engage CERT-In empanelled auditor for independent VAPT / penetration test before production DISCOM cutover — **ready-to-send RFP at [docs/VAPT_SCOPE_AND_RFP.md](VAPT_SCOPE_AND_RFP.md)**.
- [ ] Formalise CISO/CSO contact, log retention period, and CERT-In 6-hour reporting workflow.
- [ ] Run authenticated load test (`backend/scripts/load-test.mjs`) and 7-day / 500-device soak (`backend/scripts/run-7day-soak.sh`) against production-sized India host.
- [x] Rotate pilot secrets (Supabase DB password, Resend API key rotated; old flespi `Standard` & test tokens deleted; test device `DEV-AF668B7A707E` revoked).

## 4. Independent Security Test Scope (Pre-Production)
1. Broken access control & cross-tenant IDOR across all `/api/v1/*` routes.
2. Auth, session fixation, CSRF, MFA bypass, and brute-force rate limits.
3. Device credential spoofing, replay, and MQTT topic traversal (`gridguard/+/devices/+/telemetry`).
4. CSV upload injection, malformed payload fuzzing, and PDF report escaping.
5. Secrets management, TLS cipher checks, and dependency CVE remediation.
