# Phase 2 Exit Check & Live MQTT Runbook

This runbook covers the remaining manual verification items for **Phase 2: Data pipeline and simulator** (no secrets stored in repo).

## Status Summary

| Requirement | Status | Implementation |
| --- | --- | --- |
| Standard v1 message envelope (device ID, timestamp, seq, units, quality flag) | Done | `backend/src/schemas/telemetry.ts` |
| Simulator (normal, overload, phase unbalance, sensor failure, lost connection) | Done | `backend/src/simulator.ts` (HTTP + MQTT TLS modes) |
| Per-device credentials (hashed SHA-256, timing-safe compare, revoke) | Done | `backend/src/routes/devices.ts` |
| Duplicates, late data, bad values, offline devices | Done | `devices.ts`, `mqttWorker.ts`, `maintenance.ts` |
| Raw readings, hourly rollups, 90-day retention rule | Done | `sensor_readings`, `sensor_rollups_hourly`, `maintenance.ts` |
| CSV batch onboarding (validation, dedup, bad-value flagging, rollups) | Done | `backend/src/routes/sensors.ts` |
| Live TLS MQTT broker connected to Render + Supabase Mumbai | Done | `mqtts://mqtt.flespi.io:8883` (`GET /api/status` reports `mqtt.connected: true`) |
| 500-device soak test (CI smoke with forced disconnects, 0 lost) | Done | `backend/tests/infra-and-soak.test.ts` (1,500 frames, 20% disconnect rate) |
| **7-day continuous 500-device wall-clock soak test** | Deferred to always-on host | Render Free sleeps when idle; run on a VM / container host using command below |

---

## 1. Live End-to-End MQTT Smoke Test (flespi → Render → Supabase)

1. Sign in as `ADMIN` or `OPERATOR` and register a test device via `POST /api/v1/devices`:
   ```bash
   curl -sS -X POST https://grid-guard-ai-4pgm.onrender.com/api/v1/devices \
     -H "Content-Type: application/json" \
     -H "Cookie: <your-session-cookie>" \
     -d '{"asset_id":"<existing-asset-id>","protocol":"MQTT_TLS","firmware_version":"2.0.0"}'
   ```
   Copy `data.device_id` and `device_key` (shown once).

2. Publish 3 simulated overload frames over TLS into flespi:
   ```bash
   cd backend
   npm install --no-save mqtt
   SIM_TRANSPORT=mqtt \
   MQTT_URL=mqtts://mqtt.flespi.io:8883 \
   MQTT_USERNAME="<your-flespi-token>" \
   ORG_ID="ORG-DEFAULT" \
   DEVICE_ID="<device_id>" \
   DEVICE_KEY="<device_key>" \
   ASSET_ID="<existing-asset-id>" \
   SIM_SCENARIO=overload \
   SIM_COUNT=3 \
   npm run simulate
   ```

3. Verify ingestion on Render:
   ```bash
   curl -sS https://grid-guard-ai.pages.dev/api/status
   ```
   Confirm `mqtt.messages_processed` incremented and `mqtt.last_error` is `null`.

4. *(Optional)* Revoke the test device when done: `POST /api/v1/devices/<device_id>/revoke`.

---

## 2. 7-Day / 500-Device Exit-Check Soak Test

Run against a staging/always-on Express + Postgres host (not Render Free or flespi Free, which caps concurrent sessions at 25):

```bash
cd backend
API_URL="https://<staging-api-host>" \
SIM_MODE=soak \
SIM_DEVICES_FILE=./devices-500.json \
SIM_DEVICE_COUNT=500 \
SIM_TICKS=2016 \
SIM_TICK_DELAY_MS=300000 \
SIM_DISCONNECT_RATE=0.1 \
SIM_CONCURRENCY=25 \
npm run simulate:soak
```

- `2016` ticks × `5 min` (`300000 ms`) = **7 full days** (1,008,000 frames).
- Exit criteria: `"lost": 0`, `"failed": 0`, `"replayed" == "buffered_offline"`, and `GET /api/v1/devices/health` matches total accepted readings.
