# CERT-In Empanelled VAPT — Scope & Request for Proposal (RFP)

> Send this scope sheet directly to a **CERT-In empanelled cyber security auditor** (directory: https://www.cert-in.org.in) to obtain quotes before commercial DISCOM cutover.

## 1. Engagement Overview
- **Product:** GridGuard AI — Multi-tenant predictive grid & transformer intelligence platform (read-only telemetry, **no** remote SCADA/breaker control).
- **Target Date:** Prior to commercial utility production deployment & ahead of **CEA Cyber Security Regulations (effective 1 April 2027)**.
- **Test Environment:** Dedicated staging instance (India `ap-south-1`), **never** production utility data.

## 2. In-Scope Assets
| Component | Technology | Entrypoints |
| --- | --- | --- |
| Public Website & Command Center | Next.js 16 (Cloudflare Pages) | `/`, `/login`, `/dashboard`, `/integrations`, `/onboarding`, `/support`, `/field` |
| Core REST API | Express + TypeScript (Node 22) | `/api/v1/*` ([OpenAPI 3.1](../backend/src/openapi.ts)) |
| Database | PostgreSQL (Supabase Mumbai `ap-south-1`) | 24 tables with Row-Level Security (RLS) |
| MQTT Ingestion | Eclipse Mosquitto TLS (`:8883`) | `gridguard/+/devices/+/telemetry` (QoS 1) |
| Outbound Integrations | HMAC-SHA256 webhooks, Resend email, CSV/JSON/PDF exports | `/api/v1/integrations/*`, `/*.pdf` |

## 3. Mandatory Test Scenarios (OWASP ASVS L2 / API Top 10)
1. **Multi-tenant Isolation (IDOR / RLS bypass):** Confirm `ORG-A` cannot read, update, export, or download PDFs for `ORG-B`.
2. **Authentication, Session & MFA:** `scrypt` login, HttpOnly session cookie handling, CSRF origin guard, RFC 6238 TOTP MFA bypass, password-reset & invitation replay, and `/auth` rate limiting (`30/min`).
3. **RBAC Privilege Escalation:** Confirm `FIELD_ENGINEER` and `OPERATOR` cannot access `ADMIN`-only routes (`/admin/onboarding`, `/devices/:id/revoke`, `/integrations/webhooks`, `/api/metrics`).
4. **Device & MQTT Security:** Spoofed `device_id`, wrong `device_key`, revoked device replay, cross-org topic traversal (`gridguard/ORG-B/devices/DEV-A/telemetry`), and TLS certificate validation.
5. **Injection & File Handling:** SQL injection, CSV formula injection on exports (`=`, `+`, `-`, `@`), PDF escaping, and SSRF protection on webhooks (`localhost`, `169.254.169.254`, private RFC1918 ranges).
6. **Cryptography & Secrets Review:** Review custom ECDH/AES-256-GCM payload encryption (`frontend/lib/e2ee.ts`) vs. pure TLS 1.3; verify zero secrets in git history or logs (`redactSecrets()`).
7. **Supply Chain:** Review CycloneDX 1.5 SBOM (`docs/sbom.cdx.json`) and `npm audit` findings.

## 4. Deliverables Expected
- Executive summary & CVSS-scored vulnerability report (Critical/High/Medium/Low/Info)
- Reproduction PoCs & remediation guidance
- One complimentary re-test after Critical/High fixes
- Signed VAPT clearance certificate suitable for DISCOM / utility procurement IT review
