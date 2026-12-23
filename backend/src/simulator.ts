import { TELEMETRY_SCHEMA_VERSION, TelemetryEnvelope } from './schemas/telemetry';

export type SimulatorScenario =
  | 'normal_load'
  | 'overload'
  | 'phase_unbalance'
  | 'sensor_failure'
  | 'lost_connection';

export function buildScenarioEnvelope(
  scenario: SimulatorScenario,
  deviceId: string,
  assetId: string,
  sequenceNumber: number,
  timestamp: string = new Date().toISOString()
): TelemetryEnvelope {
  switch (scenario) {
    case 'overload':
      return {
        schema_version: TELEMETRY_SCHEMA_VERSION,
        device_id: deviceId,
        asset_id: assetId,
        timestamp,
        sequence_number: sequenceNumber,
        quality_flag: 'GOOD',
        measurements: {
          temperature: { value: 47.2, unit: 'degC' },
          oil_temperature: { value: 92.8, unit: 'degC' },
          hotspot_temperature: { value: 112.4, unit: 'degC' },
          load_percent: { value: 114.5, unit: '%' },
          current_unbalance: { value: 4.1, unit: '%' },
          power_factor: { value: 0.86, unit: 'ratio' },
        },
      };
    case 'phase_unbalance':
      return {
        schema_version: TELEMETRY_SCHEMA_VERSION,
        device_id: deviceId,
        asset_id: assetId,
        timestamp,
        sequence_number: sequenceNumber,
        quality_flag: 'GOOD',
        measurements: {
          temperature: { value: 43.0, unit: 'degC' },
          oil_temperature: { value: 81.5, unit: 'degC' },
          load_percent: { value: 86.0, unit: '%' },
          current_unbalance: { value: 18.7, unit: '%' },
          voltage_unbalance: { value: 5.4, unit: '%' },
          power_factor: { value: 0.81, unit: 'ratio' },
        },
      };
    case 'sensor_failure':
      return {
        schema_version: TELEMETRY_SCHEMA_VERSION,
        device_id: deviceId,
        asset_id: assetId,
        timestamp,
        sequence_number: sequenceNumber,
        quality_flag: 'SUSPECT',
        measurements: {
          // Physically impossible temperature reading triggers BAD quality flag on ingest
          temperature: { value: 999.0, unit: 'degC' },
          load_percent: { value: 65.0, unit: '%' },
        },
      };
    case 'lost_connection':
    case 'normal_load':
    default:
      return {
        schema_version: TELEMETRY_SCHEMA_VERSION,
        device_id: deviceId,
        asset_id: assetId,
        timestamp,
        sequence_number: sequenceNumber,
        quality_flag: 'GOOD',
        measurements: {
          temperature: { value: 38.4, unit: 'degC' },
          oil_temperature: { value: 66.2, unit: 'degC' },
          load_percent: { value: 68.5, unit: '%' },
          current_unbalance: { value: 2.3, unit: '%' },
          power_factor: { value: 0.94, unit: 'ratio' },
        },
      };
  }
}

export async function sendEnvelopeBatch(
  ingestUrl: string,
  deviceKey: string,
  envelopes: TelemetryEnvelope[]
): Promise<{ accepted: number; duplicate: number; failed: number }> {
  let accepted = 0;
  let duplicate = 0;
  let failed = 0;

  for (const env of envelopes) {
    const res = await fetch(ingestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': env.device_id,
        'X-Device-Key': deviceKey,
      },
      body: JSON.stringify(env),
    });
    if (!res.ok) {
      failed += 1;
      continue;
    }
    const json = (await res.json()) as { status?: string };
    if (json.status === 'accepted') accepted += 1;
    else if (json.status === 'duplicate') duplicate += 1;
  }

  return { accepted, duplicate, failed };
}

async function runCli() {
  const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
  const deviceId = process.env.DEVICE_ID || '';
  const deviceKey = process.env.DEVICE_KEY || '';
  const assetId = process.env.ASSET_ID || '';
  const scenario = (process.env.SIM_SCENARIO || 'normal_load') as SimulatorScenario;
  const count = Math.max(1, Number(process.env.SIM_COUNT || 5));

  if (!deviceId || !deviceKey || !assetId) {
    console.error('Usage: DEVICE_ID=... DEVICE_KEY=... ASSET_ID=... [SIM_SCENARIO=normal_load] [SIM_COUNT=5] npm run simulate');
    process.exit(1);
  }

  const startSeq = Math.floor(Date.now() / 1000);
  const buffer = Array.from({ length: count }, (_, idx) =>
    buildScenarioEnvelope(
      scenario,
      deviceId,
      assetId,
      startSeq + idx,
      new Date(Date.now() - (count - idx) * 60_000).toISOString()
    )
  );

  // If simulating lost_connection, buffer offline and replay the full batch once reconnected
  const summary = await sendEnvelopeBatch(`${apiBase}/api/v1/ingest/telemetry`, deviceKey, buffer);
  console.log(`[SIM] scenario=${scenario} sent=${buffer.length}`, summary);
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[SIM] failed:', err);
    process.exit(1);
  });
}
