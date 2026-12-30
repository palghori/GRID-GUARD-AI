#!/usr/bin/env bash
# GridGuard AI — 7-Day / 500-Device Continuous Soak Exit-Check Runner
# Runs 2016 ticks x 5 min (7 full days) against an always-on staging/India host.
set -euo pipefail

API_URL="${API_URL:-http://backend:4000}"
DEVICES_FILE="${SIM_DEVICES_FILE:-./devices-500.json}"
TICKS="${SIM_TICKS:-2016}"
TICK_DELAY_MS="${SIM_TICK_DELAY_MS:-300000}"
DISCONNECT_RATE="${SIM_DISCONNECT_RATE:-0.1}"
CONCURRENCY="${SIM_CONCURRENCY:-25}"

if [[ ! -f "$DEVICES_FILE" ]]; then
  echo "[SOAK] ERROR: $DEVICES_FILE not found."
  echo "[SOAK] Provide a JSON array of 500 registered devices: [{device_id, asset_id, device_key}, ...]"
  exit 1
fi

echo "[SOAK] Starting 7-day exit check: target=$API_URL ticks=$TICKS delay=${TICK_DELAY_MS}ms disconnect=${DISCONNECT_RATE}"
API_URL="$API_URL" \
SIM_MODE=soak \
SIM_DEVICES_FILE="$DEVICES_FILE" \
SIM_DEVICE_COUNT=500 \
SIM_TICKS="$TICKS" \
SIM_TICK_DELAY_MS="$TICK_DELAY_MS" \
SIM_DISCONNECT_RATE="$DISCONNECT_RATE" \
SIM_CONCURRENCY="$CONCURRENCY" \
npm run simulate:soak | tee soak-report.log
echo "[SOAK] Completed with exit code $? — see soak-report.log"
