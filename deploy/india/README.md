# GridGuard AI — India-Only (`ap-south-1`) Production Cutover Runbook

This directory packages everything needed to migrate **Express Core API + Eclipse Mosquitto TLS + Redis** from the US/EU pilot tiers (Render Oregon + flespi EU) into an **India-only host**, keeping **100% of telemetry and customer data inside India** (alongside Supabase Mumbai `ap-south-1`).

## Recommended India Host Options
| Provider | Region | Sizing (500 DTs) | Approx. Cost |
| --- | --- | --- | --- |
| **AWS Lightsail / EC2** | Mumbai (`ap-south-1`) | 2 vCPU, 2 GB RAM, Ubuntu 24.04 | ~\$12–\$15 / mo |
| **DigitalOcean Droplet** | Bengaluru (`blr1`) | 2 vCPU, 2 GB RAM, Ubuntu 24.04 | ~\$12–\$18 / mo |
| **Google Cloud Compute** | Mumbai (`asia-south1`) | `e2-small` (2 GB RAM) | ~\$14 / mo |

*(Firewall inbound rules: allow TCP `80`, `443`, `8883`, and SSH `22` restricted to your IP.)*

## Launch Steps (~10 minutes)
1. **Clone repo on the India VM:**
   ```bash
   git clone https://github.com/palghori/GRID-GUARD-AI.git
   cd GRID-GUARD-AI/deploy/india
   cp .env.prod.example .env.prod
   nano .env.prod   # fill DATABASE_URL, AUTH_SECRET, MQTT_PASSWORD, RESEND_API_KEY, etc.
   ```
2. **Generate Mosquitto TLS certs & password file:**
   - Place valid TLS certs (`fullchain.pem`, `privkey.pem`, `ca.pem`) in `./certs/` (e.g., Let's Encrypt via Certbot for `mqtt.yourdomain.in`).
   - Create hashed MQTT credentials:
     ```bash
     touch mosquitto-passwd
     docker run --rm -v "$PWD:/cfg" eclipse-mosquitto:2 \
       mosquitto_passwd -b /cfg/mosquitto-passwd gridguard-backend "<STRONG_BACKEND_PWD>"
     docker run --rm -v "$PWD:/cfg" eclipse-mosquitto:2 \
       mosquitto_passwd -b /cfg/mosquitto-passwd gridguard-edge "<STRONG_EDGE_PWD>"
     ```
3. **Start the production stack:**
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
4. **Verify health before DNS cutover:**
   ```bash
   curl -sS https://api.yourdomain.in/api/health/db
   curl -sS https://api.yourdomain.in/api/status
   ```
   Confirm `database_driver: "postgres"` and `mqtt.connected: true` (`mosquitto:8883`).
5. **Switch Cloudflare Pages proxy:**
   - Update `BACKEND_ORIGIN` and `NEXT_PUBLIC_API_URL` on Cloudflare Pages (`grid-guard-ai`) to `https://api.yourdomain.in`, then trigger a deploy.
   - Rollback is instant: point `BACKEND_ORIGIN` back to Render if anything unexpected occurs.
6. **Start the 7-day / 500-device exit soak test:**
   ```bash
   docker compose -f docker-compose.prod.yml --profile soak up -d soak-runner
   ```
