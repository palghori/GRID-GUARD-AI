# ⚡ GridGuard AI — Predictive Grid & Transformer Intelligence for India

GridGuard AI is a full-stack utility operations platform and predictive analytics suite built for **Indian 11kV / 33kV distribution transformers, state DISCOMs, industrial parks, EV charging hubs, and solar/BESS microgrids**.

It combines an industry-ready public portal (with an interactive **₹ ROI Calculator** and **Pilot Intake**), an **Operations Command Center**, **India-specific grid intelligence** (AT&C theft triangulation & surgical phase balancing), **live Modbus-TCP / MQTT / CSV hardware ingestion**, and **end-to-end encrypted, synchronized RBAC sessions**.

---

## 👥 Team

| Field | Value |
|---|---|
| **Team Name** | VERZSE |
| **Team Lead** | Pal Ghori |
| **Members** | Pal Ghori, Palasi Bhesadadiya, Hanya Patel, Riya Savaliya |

---

## 🎯 Real-World Problems Solved

- **Summer Distribution Transformer (DT) Burnouts:** Detects winding hotspots, DGA insulation degradation, and 3-phase unbalance 48–72 hours early so crews can rebalance phases before transformer failure.
- **AT&C Losses & Hooking Blind Spots:** Correlates technical line/copper losses against off-peak/nighttime load ratios, power factor, and phase unbalance to distinguish **suspected hooking / meter bypass** from **genuine thermal overload**—with estimated monthly leakage in `₹ Lakhs`.
- **Blind Feeder Blackouts During Heatwaves:** Combines 45°C+ ambient conditions with R/Y/B phase loading to recommend **surgical single-phase tap shifts and targeted EV/AC throttling** instead of whole-feeder shutdowns.
- **Field-to-Control-Room Disconnect & Slow RCA:** Generates bilingual/vernacular field checklists (**English**, **हिन्दी**, **ગુજરાતી**) for WhatsApp crew dispatch and automates PDF Root Cause Analysis (RCA) reports for CERC/SERC compliance.

---

## ✨ Implemented Features

### 1. Public Industry Website (`/`)
- Luxe Minimal off-white (`#f5f5f5`) & deep burgundy (`#511f1f`) design with a floating frosted navigation bar, tilted hero showcase carousel, capability cards, alternating craft split, split-media FAQ, and brand footer.
- **Interactive ₹ ROI & DT-Burnout Savings Calculator (`RoiCalculator.tsx`):** Estimates annual `₹` CapEx & downtime savings, burnouts prevented, and SAIDI outage hours avoided from transformer count, failure rate, replacement cost, and peak ambient temperature.
- **30-Day Substation Pilot Intake (`PilotRequestForm.tsx`):** Submits encrypted pilot requests directly to SQLite (`POST /api/india/pilot-requests`).
- **Mandatory Sign-In Gates:** All control-panel CTAs redirect unauthenticated visitors to `/login?next=<target>`.

### 2. India Grid Intelligence (`/india-intelligence`)
- **AT&C Loss & Theft Triangulation (`GET /api/india/atc-theft`):** Classifies transformers and feeders as `SUSPECTED_HOOKING_THEFT`, `TECHNICAL_OVERLOAD`, or `NORMAL_LOSS` with evidence and monthly `₹` revenue leakage estimates.
- **Heatwave + Phase-Unbalance Surgical Load Advisor (`GET /api/india/surgical-advisor`):** Computes R/Y/B phase loading, recommends surgical phase transfers, estimates hours-to-failure gained, and dispatches `PREVENTIVE` work orders (`POST /api/india/surgical-advisor/:assetId/apply`).
- Powered by `ml-service/models/india_grid_intelligence.py` with a built-in SQLite analytical fallback in `backend/src/routes/indiaIntelligence.ts`.

### 3. Operations Command Center
- **Pages:** `/dashboard` (Fleet KPIs, risk queue, topology, alerts), `/assets` & `/assets/[id]` (DGA, thermal, load charts), `/grid` (topology map), `/incidents`, `/work-orders` (with **English / Hindi / Gujarati** WhatsApp checklist modal), `/crews`, `/weather`, `/maintenance` (downtime simulator), `/reports` (PDF RCA generator), `/notifications`, `/profile` (active sessions & preferences), and `/settings`.

### 4. Live Hardware & Batch Telemetry Ingestion
- **Modbus-TCP Listener (`127.0.0.1:5502`):** Accepts binary Modbus-TCP register frames or JSON-over-TCP payloads (`backend/src/services/telemetryStream.ts`).
- **MQTT / JSON TCP Stream Bridge (`127.0.0.1:5883`):** Ingests newline-delimited JSON sensor payloads directly into SQLite `sensor_readings`.
- **Stream Status & Test Frame Injection:** `GET /api/sensors/stream/status` and `POST /api/sensors/stream/test-frame`.
- **REST Batch Upload (`POST /api/sensors/ingest/batch`):** Supports both JSON `readings` arrays and `csv` strings for DTU/SCADA/smart-meter onboarding.

### 5. Security, E2EE & Synchronized Sessions
- **Application-Layer End-to-End Encryption (`backend/src/middleware/security.ts`, `frontend/lib/e2ee.ts`):**
  - Uses Web Crypto API + Node `crypto` **ECDH P-256 + HKDF-SHA256 + AES-256-GCM** (`GET /api/security/public-key`, `X-GG-Encrypted: 1`) on login, pilot requests, surgical dispatch, and hardware test frames.
- **Statefully Regulated `HttpOnly` Sessions (`backend/src/routes/auth.ts`):**
  - `scrypt` password hashing, HMAC-SHA256 signed ephemeral session cookies (`gg_session` with `HttpOnly; SameSite=Lax`, no persistent `Max-Age`), backed by a SQLite `sessions` table tracking IP, user-agent, `last_seen_at`, and `revoked_at`.
  - **RBAC Enforcement:** `ADMIN`, `OPERATOR`, and `FIELD_ENGINEER` roles enforced on backend routes (`requireAuth` on all operational APIs; `requireRole(['ADMIN', 'OPERATOR'])` on dispatch & ingestion; `requireRole(['ADMIN'])` on viewing pilot leads).
- **Cross-Tab Sync & Automatic Termination on Website Close (`frontend/lib/authClient.ts`):**
  - Syncs sign-in/sign-out across open tabs via `BroadcastChannel`, `storage` events, and `/api/auth/me` polling.
  - Tracks active open tabs and triggers `POST /api/auth/close-signal` via `keepalive` fetch when the last tab closes (revoking the session after a short reload grace window so page refreshes stay signed in while closing the website terminates the session).
  - `/profile` (`Security & Access`) lists active sessions with individual revocation and **Sign Out Everywhere** (`POST /api/auth/logout-all`).
- **API & Browser Hardening:** Sliding-window rate limiters (login & global), origin-checked CSRF protection, `256kb` JSON payload limit, Helmet CSP/frame/referrer headers, Next.js security headers, and `docker/Caddyfile` for production HTTPS/TLS 1.3 termination.

---

## 🛠️ Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, jsPDF, html2canvas |
| **Backend** | Node.js, Express, TypeScript (`tsx`), `better-sqlite3`, Helmet, Zod, built-in `crypto` & `net` |
| **ML Service** | Python, FastAPI, Uvicorn, Scikit-learn, XGBoost, Pandas, NumPy |
| **Database** | SQLite (`data/gridguard.db` in WAL mode) |
| **Deployment** | Docker Compose (`docker/docker-compose.yml`), Caddy TLS Reverse Proxy (`docker/Caddyfile`) |

---

## 📁 Repository Structure

```
├── frontend/                     # Next.js client application (port 3005)
│   ├── app/                      # Landing (/), /login, /dashboard, /india-intelligence, /work-orders, etc.
│   ├── lib/                      # api.ts, authClient.ts (session sync), e2ee.ts (ECDH + AES-GCM)
│   └── public/images/            # Architectural hero photography
├── backend/                      # Express API, RBAC auth, and TCP stream listeners (port 4000)
│   └── src/
│       ├── middleware/security.ts# E2EE decryption, rate limiters, CSRF & cookie helpers
│       ├── routes/               # auth, indiaIntelligence, sensors, assets, dashboard, workOrders, etc.
│       └── services/             # telemetryStream.ts (Modbus-TCP :5502 & MQTT/JSON :5883)
├── ml-service/                   # FastAPI Python ML & India Grid Intelligence service (port 8000)
│   └── models/                   # failure_predictor, anomaly_detector, risk_engine, india_grid_intelligence
├── docker/                       # docker-compose.yml, Dockerfiles, and Caddyfile (TLS 1.3)
├── data/                         # SQLite database directory (gitignored)
├── docs/                         # ARCHITECTURE.md, DATA_DICTIONARY.md, ML_SPEC.md, setup-guide.md, etc.
└── presentation/                 # slides.md
```

---

## ⚡ Quick Start (Local Development)

### 1. Start the Backend (API + Hardware Listeners)
```bash
cp .env.example .env   # Set AUTH_SECRET and DEMO_USER_PASSWORD (never commit .env)
cd backend
npm install
npm run seed   # Optional: only if initializing a fresh database
npm run dev    # Runs on http://localhost:4000 (Modbus-TCP :5502, MQTT/JSON :5883)
```

### 2. Start the ML Service (Optional — Backend includes SQLite analytical fallback)
```bash
cd ml-service
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
DB_PATH=../data/gridguard.db uvicorn main:app --reload --port 8000
```

### 3. Start the Frontend
```bash
cd frontend
pnpm install
pnpm build
pnpm start -p 3005   # Or `pnpm dev` for development mode on http://localhost:3005
```

### 4. Seeded RBAC Demo Accounts (`/login`)
Passwords are never stored in the repository. Set `DEMO_USER_PASSWORD` in `.env` when seeding a fresh database, or obtain the current password from your team secret store.

| Role | Email | Password |
|---|---|---|
| `ADMIN` | `admin@gridguard.in` | *Set via `DEMO_USER_PASSWORD`* |
| `OPERATOR` | `operator@gridguard.in` | *Set via `DEMO_USER_PASSWORD`* |
| `FIELD_ENGINEER` | `field@gridguard.in` | *Set via `DEMO_USER_PASSWORD`* |

---

## 🌐 Live Deployment

| Service | Platform | URL |
|---|---|---|
| **Frontend (Next.js App)** | Cloudflare Pages | https://grid-guard-ai.pages.dev |
| **Backend API (Temporary Worker + D1)** | Cloudflare Workers | https://gridguard-api.palghori1.workers.dev (retire once Express is deployed) |

---

## 🐳 Docker Deployment (One Command)

```bash
cp .env.example .env   # Set AUTH_SECRET and DEMO_USER_PASSWORD
docker compose -f docker/docker-compose.yml up --build
```
For production HTTPS/TLS 1.3 termination with HSTS and security headers, configure your domain in [`docker/Caddyfile`](docker/Caddyfile).

---

## 📚 Documentation & Artifacts

- **Architecture:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Data Dictionary:** [`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md)
- **ML Specification:** [`docs/ML_SPEC.md`](docs/ML_SPEC.md)
- **Setup Guide:** [`docs/setup-guide.md`](docs/setup-guide.md)
- **Known Limitations:** [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md)
- **Presentation Outline:** [`presentation/slides.md`](presentation/slides.md)

---

## ⚠️ Operational Notes & Current Limitations

- **Database Storage:** Uses local SQLite in WAL mode (`data/gridguard.db`) for zero-config portability; high-volume multi-circle utility deployments should migrate telemetry time-series to TimescaleDB or PostgreSQL.
- **Transport Encryption on Localhost:** Local development (`http://localhost:3005` → `http://localhost:4000`) uses application-layer **ECDH + AES-256-GCM** payload encryption over HTTP; production deployments should terminate TLS 1.3 via [`docker/Caddyfile`](docker/Caddyfile) or an upstream load balancer so cookies also carry the `Secure` attribute.
- **Simulated Baseline Data:** Seeded assets and historical telemetry are synthetic demo records (`data/gridguard.db`), while live readings can be streamed in real time via Modbus-TCP (`:5502`), MQTT/JSON (`:5883`), or `POST /api/sensors/ingest/batch`.
