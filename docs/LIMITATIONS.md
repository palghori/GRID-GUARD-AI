# GRIDGUARD — Limitations

This document accurately reflects the current capabilities and limitations of the codebase (Phases 0–6 complete).

## This Application Is:
- A **multi-tenant predictive grid & transformer intelligence platform** running on Next.js, Express/TypeScript, PostgreSQL (Supabase Mumbai `ap-south-1`), Resend email, and live TLS MQTT (flespi)
- Strictly **read-only** with respect to grid equipment (no remote breaker or switching control)
- Built for early utility pilots, demos, and onboarding validation

## This Application Is NOT:
- A certified grid-control or SCADA switching system
- A replacement for trained utility engineers
- Safety- or regulatory-certified yet (see [SECURITY_AND_CEA_COMPLIANCE.md](SECURITY_AND_CEA_COMPLIANCE.md))
- Suitable for unsupervised production switching or theft prosecution

## Data & Intelligence Limitations
- Baseline seeded fleet records (100 assets, 720 readings) are **synthetically generated** (`data_mode: "DEMO"`)
- Geographic coordinates are **fictional** and do not represent real utility locations
- Weather data may be live (Open-Meteo) when reachable, applied to fictional asset locations
- ROI calculator outputs (including the 45%–56% burnout reduction range) are **illustrative assumptions**, not measured customer results
- Health scoring uses **transparent threshold, trend-slope, and per-transformer z-score baseline rules** (`rules-trend-zscore-v2.0.0`); failure-prediction ML stays **gated off** until >= 30 confirmed real `TRUE_FAULT` work-order records exist
- Time-and-asset holdout evaluations on synthetic data are explicitly labelled `evaluation_mode: "SIMULATED"`
- AT&C / theft flags are strictly **`NEEDS_INSPECTION`** statistical indicators — **never proof of theft**

## Implemented Today (Phases 0–6)
- **Auth & RBAC:** `ADMIN`, `OPERATOR`, `FIELD_ENGINEER`; `scrypt` salted hashes; HttpOnly session cookies backed by revocable `sessions`; RFC 6238 TOTP MFA (encrypted at rest); one-time invitations & password resets; required `AUTH_SECRET` with zero hardcoded fallbacks
- **Multi-Tenancy & Database:** Live **PostgreSQL in Mumbai (`ap-south-1`)** with migrations `001`–`006` and **Row-Level Security (RLS)** on every customer table (plus local SQLite dev/test compatibility)
- **Data Pipeline & Live MQTT:** Frozen v1.0 telemetry envelope, per-device credentials (`ggd_...`) with instant revocation, deduplication, late/bad quality flagging, hourly rollups, 90-day retention rule, hardened CSV batch onboarding, 5-scenario simulator (HTTP + MQTT TLS + 500-device soak runner), and live **MQTT over TLS (`mqtts://mqtt.flespi.io:8883`)** verified end-to-end
- **Operations Product:** Alert engine with duplicate suppression & SLA escalation, multi-channel notification adapters (live **Resend** email; WhatsApp/SMS adapters ready), alert-to-work-order flow, EN/HI/GU field checklists, photo-proof metadata, offline batch sync, crew closure feedback (`TRUE_FAULT`/`FALSE_ALARM`/`UNKNOWN`), zero-dependency PDF 1.4 reports, and tenant-scoped audit trail
- **Security, Release & Readiness:** Helmet CSP/headers, global (`300/min`) + auth (`30/min`) rate limits, CSRF origin guards, `X-Request-Id` tracing, secret redaction, protected `/api/metrics`, CI secret hygiene + dependency audit, CycloneDX 1.5 SBOM (`docs/sbom.cdx.json`), backup/restore verification script, load-test harness, privacy/DPA draft, incident plan, CEA April 2027 checklist, one-call onboarding, bulk asset import, support tickets, auto-dispatched HMAC-SHA256 webhooks (SSRF-protected), formula-safe CSV/JSON exports, and frozen [HARDWARE_INTEGRATION_GUIDE.md](HARDWARE_INTEGRATION_GUIDE.md)

## Remaining Production Gaps (External / Pre-Commercial)
- **Compute & Broker Residency:** Database is in Mumbai (`ap-south-1`), while pilot Express hosting (Render Free, Oregon) and pilot MQTT broker (flespi Free, EU) are outside India; move both to India-only VPC/containers (`docker/docker-compose.yml`) for regulated DISCOM deployments
- **Long-Duration Soak Test:** 7-day / 500-device continuous wall-clock soak test must run on an always-on staging host ([PHASE2_EXIT_CHECK.md](PHASE2_EXIT_CHECK.md))
- **WhatsApp / SMS:** Provider keys (`WHATSAPP_API_*`, `SMS_API_*`) not configured yet (logged safely as `SKIPPED`)
- **Frontend UI Coverage:** `/integrations`, admin onboarding, support ticket screens, and EN/HI/GU offline-PWA field UI are ready on the backend APIs and await dedicated frontend UI implementation
- **External Audits & Legal:** Independent CERT-In VAPT penetration test, legal review of `docs/PRIVACY_AND_DPA.md`, and formal CEA April 2027 compliance sign-off
- **SSO/OAuth:** Not yet implemented (add when requested by an enterprise customer)
