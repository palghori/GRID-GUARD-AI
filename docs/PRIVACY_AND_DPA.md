# Privacy Policy & Data Processing Addendum (Draft)

> **Status:** Operational draft prepared for pilot readiness. Must be reviewed and finalised by qualified Indian legal counsel before commercial utility deployment.

## 1. Privacy Policy Summary
- **Data Controller / Customer:** The subscribing electricity utility, DISCOM, or industrial park.
- **Data Processor:** GridGuard AI (Team VERZSE).
- **Data Processed:**
  - Account identity: name, work email, role, region, hashed password (`scrypt`), optional encrypted TOTP MFA secret.
  - Grid telemetry: substation/transformer asset metadata, electrical/thermal sensor readings, device IDs, quality flags.
  - Field operations: alerts, work orders, checklists, photo-proof metadata (GPS, checksum, timestamp), crew feedback, audit logs.
  - Pilot enquiries: organisation name, segment, work email, transformer count band.
- **Purpose Limitation:** Telemetry and operational records are used strictly to deliver predictive monitoring, alerting, maintenance tracking, and audit reporting. GridGuard AI does **not** sell customer data.
- **Retention:**
  - Raw `sensor_readings`: 90 days default (purged only after hourly rollups exist in `sensor_rollups_hourly`).
  - Audit logs & closed work orders: retained per utility policy / statutory requirement.
- **Security Controls:** TLS in transit, Row-Level Security (RLS) tenant isolation on every Postgres table, `scrypt` password hashing, SHA-256 device credential hashing, role-based access control, and rate limiting.
- **Data Subject Rights (DPDP Act 2023 alignment):** Access, correction, deletion of personal account records, and grievance redressal through the customer organisation's `ADMIN`.

## 2. Data Processing Addendum (DPA) Key Terms
1. **Processing Instructions:** Process solely on documented customer instructions.
2. **Confidentiality & Sub-processors:** Disclosed hosting/infra providers (Supabase, Render, Cloudflare Pages, Resend, flespi — all replaceable with India-only VPC/on-premise hosting for regulated utilities).
3. **Residency:** Target production storage is India-only (`ap-south-1` Mumbai). See [SECURITY_AND_CEA_COMPLIANCE.md](SECURITY_AND_CEA_COMPLIANCE.md) for current pilot vs production hosting gaps.
4. **Incident Notification:** Notify customer admins without undue delay upon confirming a personal-data or tenant-security breach.
5. **Deletion / Export on Termination:** Export tenant records in JSON/CSV/PDF and securely delete tenant rows upon contract end.
