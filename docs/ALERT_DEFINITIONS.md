# GridGuard AI — Alert Definitions & Honesty Standards

Every alert in GridGuard AI is backed by a transparent, engineer-verifiable rule or statistical baseline. **No alert constitutes proof of failure or theft.**

All simulated evaluations and synthetic/demo datasets are explicitly labelled `evaluation_mode: "SIMULATED"` or `is_simulated: true`.

---

## Alert Catalog

| Alert Type | Signal / Unit | Watch | Warning (`HIGH`) | Critical (`CRITICAL`) | Dedup Window | SLA Escalation |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `OVERLOAD` | `load_percent` (`%`) | 85 | 95 | 110 | 60 min | 30m / 15m |
| `OIL_TEMP_HIGH` | `oil_temperature` (`degC`) | 75 | 85 | 92 | 60 min | 30m / 15m |
| `HOTSPOT_TEMP_HIGH` | `hotspot_temperature` (`degC`) | 95 | 105 | 112 | 60 min | 30m / 15m |
| `PHASE_UNBALANCE` | `current_unbalance` (`%`) | 8 | 12 | 18 | 60 min | 30m / 15m |
| `VOLTAGE_UNBALANCE` | `voltage_unbalance` (`%`) | 3 | 4 | 5 | 60 min | 30m / 15m |
| `THERMAL_HIGH` | `temperature` (`degC`) | 42 | 46 | 52 | 60 min | 30m / 15m |
| `ANOMALY_BASELINE` | Per-transformer z-score (`sigma`) | 2.5 | 3.0 | 3.5 | 60 min | 30m / 15m |
| `ATC_NEEDS_INSPECTION` | `unexplained_delta_pct` (`%`) | 4.5 | 6.5 | 10.0 | 1440 min | 120m / 60m |

### Notes on False Positives & Field Verification
- **`OVERLOAD`**: Confirm CT ratio/scaling and rule out brief motor inrush spikes before load shedding.
- **`OIL_TEMP_HIGH` / `HOTSPOT_TEMP_HIGH` / `THERMAL_HIGH`**: Account for ambient heatwaves, direct solar exposure, or drifting OTI probes.
- **`PHASE_UNBALANCE` / `VOLTAGE_UNBALANCE`**: May reflect single-phase switching, a blown downstream fuse, or upstream 33kV feeder imbalance.
- **`ANOMALY_BASELINE`**: Computed strictly against each transformer's own valid history (`quality_flag != 'BAD'`). Disabled (`INSUFFICIENT_HISTORY`) until at least 6 historical samples exist.
- **`ATC_NEEDS_INSPECTION` (Theft Indicator)**: **Strictly a "needs inspection" triage flag — never proof of theft.** Agricultural pumping, night-shift factories, unmetered street lighting, or CT drift can trigger identical signatures. Always confirm via physical metering inspection and close the work order with crew feedback (`TRUE_FAULT`, `FALSE_ALARM`, or `UNKNOWN`).

---

## Metadata Returned With Every Intelligence Result
Every response from `/api/v1/health-scores/*`, `/api/v1/india/*`, and `/api/v1/intelligence/*` includes:
- `reasons` — human-readable list of exact rules/deltas/z-scores that fired
- `data_freshness` — `{ latest_reading_at, age_minutes, is_stale, status }`
- `model_version` — semantic version of the rule or heuristic engine
- `is_simulated` / `evaluation_mode` — explicit honesty flag distinguishing simulated vs real field-validated data

---

## Failure Prediction Policy
- Failure-probability ML models are **gated off** (`ready_for_ml: false`) until an organisation has at least **30 confirmed, real dated `TRUE_FAULT` work-order closures** (`GET /api/v1/intelligence/prediction-readiness`).
- Model evaluations must use **`split_strategy: "time_and_asset_holdout"`** (holding out both future timestamps and unseen transformers) to prevent leakage (`GET /api/v1/intelligence/evaluation`).
