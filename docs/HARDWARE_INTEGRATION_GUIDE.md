# GridGuard AI — Hardware Integration Guide (Frozen Spec v1.0)

> **Safety Rule:** Edge gateways are strictly **READ-ONLY**. Do **not** wire or implement remote breaker, tap-changer, or switching control commands.

## 1. Architecture
```text
Transformer Meter / OTI / WTI / DGA
        │  Modbus-TCP or RS-485 (read-only FC 03 / FC 04)
        ▼
  Edge Gateway (with offline ring buffer)
        │  MQTT over TLS (port 8883, QoS 1)  OR  HTTPS POST /api/v1/ingest/telemetry
        ▼
  GridGuard AI Ingestion Worker  →  PostgreSQL (tenant RLS)
```

## 2. MQTT Topic & Authentication
- **Topic (exact format):**
  ```text
  gridguard/<organisation_id>/devices/<device_id>/telemetry
  ```
- **Transport:** `mqtts://<broker-host>:8883`, TLS certificate verification **enabled** (`rejectUnauthorized: true`), QoS `1`.
- **Per-Device Credential:** Provision via `POST /api/v1/devices` (`ADMIN`/`OPERATOR`). Save the one-time `device_key` (`ggd_...`) inside the gateway's secure keystore. Never share keys across devices.
- **Revocation:** Compromised devices can be cut off instantly via `POST /api/v1/devices/:deviceId/revoke`.

## 3. Frozen Telemetry Envelope (`schema_version: "1.0"`)
Defined canonically in [telemetry.ts](../backend/src/schemas/telemetry.ts).

```json
{
  "schema_version": "1.0",
  "device_id": "DEV-0123456789AB",
  "device_key": "ggd_...",
  "asset_id": "DT-AHM-001",
  "timestamp": "2026-12-30T08:00:00.000Z",
  "sequence_number": 42,
  "quality_flag": "GOOD",
  "measurements": {
    "temperature": { "value": 41.2, "unit": "degC" },
    "oil_temperature": { "value": 74.5, "unit": "degC" },
    "hotspot_temperature": { "value": 89.0, "unit": "degC" },
    "load_percent": { "value": 82.4, "unit": "%" },
    "current_a": { "value": 310.0, "unit": "A" },
    "voltage_kv": { "value": 11.02, "unit": "kV" },
    "power_factor": { "value": 0.92, "unit": "ratio" },
    "current_unbalance": { "value": 5.3, "unit": "%" },
    "voltage_unbalance": { "value": 1.4, "unit": "%" },
    "harmonic_distortion": { "value": 3.1, "unit": "%" },
    "oil_moisture": { "value": 18.0, "unit": "ppm" },
    "hydrogen": { "value": 24.0, "unit": "ppm" }
  }
}
```
*(For HTTPS `POST /api/v1/ingest/telemetry`, omit `device_key` from the JSON body and pass headers `X-Device-Id` and `X-Device-Key`.)*

### Allowed Units & Physical Ranges
| Field | Unit | Valid Range |
| --- | :---: | :---: |
| `temperature` | `degC` | `-20 .. 160` |
| `winding_temperature` | `degC` | `-20 .. 220` |
| `hotspot_temperature` | `degC` | `-20 .. 250` |
| `oil_temperature` | `degC` | `-20 .. 180` |
| `load_percent` | `%` | `0 .. 200` |
| `current_a` | `A` | `0 .. 5000` |
| `voltage_kv` | `kV` | `0 .. 1000` |
| `power_factor` | `ratio` | `0 .. 1` |
| `harmonic_distortion` | `%` | `0 .. 100` |
| `current_unbalance` | `%` | `0 .. 100` |
| `voltage_unbalance` | `%` | `0 .. 100` |
| `oil_moisture` | `ppm` | `0 .. 200` |
| `hydrogen` | `ppm` | `0 .. 10000` |

- Out-of-range values are accepted and automatically flagged `quality_flag: "BAD"` (excluded from hourly averages and baseline anomaly calculations).
- Unit mismatches are flagged `SUSPECT`.
- Duplicate `(organisation_id, device_id, sequence_number)` frames return HTTP `200` (`status: "duplicate"`) safely.
- **Offline Buffering:** Gateways must persist unsent frames locally with monotonic `sequence_number` and original UTC ISO-8601 `timestamp`, replaying in FIFO order on reconnect (minimum 72 hours buffer recommended).

## 4. Sub-1-Day New Customer Onboarding Checklist
1. `POST /api/v1/admin/onboarding` — creates organisation, site, substation, and default thresholds.
2. `POST /api/v1/auth/invitations` — invites `ADMIN`, `OPERATOR`, and `FIELD_ENGINEER` users.
3. `POST /api/v1/admin/assets/import` — bulk imports transformers via CSV or JSON.
4. `POST /api/v1/devices` — registers edge gateways and issues per-device credentials.
5. `POST /api/v1/integrations/webhooks` — connects outbound HMAC-SHA256 webhooks (optional).
6. `GET /api/v1/admin/onboarding/status` — confirms `ready_for_live: true`.
7. Test 3 frames via `SIM_TRANSPORT=mqtt npm run simulate` and verify in `GET /api/v1/devices/health`.
