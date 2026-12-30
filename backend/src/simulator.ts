import { TELEMETRY_SCHEMA_VERSION, TelemetryEnvelope } from './schemas/telemetry';

export type SimulatorScenario =
  | 'normal_load'
  | 'overload'
  | 'phase_unbalance'
  | 'sensor_failure'
  | 'lost_connection';

export interface SoakDevice {
  device_id: string;
  asset_id: string;
  device_key: string;
  scenario?: SimulatorScenario;
}

export interface SoakOptions {
  ingestUrl: string;
  devices: SoakDevice[];
  ticks: number;
  disconnectRate?: number; // probability (0..1) a device buffers offline for a tick
  concurrency?: number;
  startSeq?: number;
  tickDelayMs?: number;
}

export interface SoakSummary {
  devices: number;
  ticks: number;
  generated: number;
  buffered_offline: number;
  replayed: number;
  accepted: number;
  duplicate: number;
  failed: number;
  lost: number;
  duration_ms: number;
}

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
    try {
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
    } catch {
      failed += 1;
    }
  }

  return { accepted, duplicate, failed };
}

export function buildMqttTopic(organisationId: string, deviceId: string): string {
  return `gridguard/${organisationId}/devices/${deviceId}/telemetry`;
}

export async function sendEnvelopeBatchMqtt(params: {
  mqttUrl: string;
  organisationId: string;
  deviceKey: string;
  envelopes: TelemetryEnvelope[];
  username?: string;
  password?: string;
  clientId?: string;
}): Promise<{ published: number; failed: number; topic: string }> {
  let mqtt: any;
  try {
    mqtt = require('mqtt');
  } catch {
    throw new Error('Package "mqtt" is not installed. Run `npm install mqtt` (or `--no-save mqtt`) in backend/.');
  }

  const isTls = /^mqtts:\/\//i.test(params.mqttUrl);
  const client = mqtt.connect(params.mqttUrl, {
    clientId: params.clientId || `gridguard-sim-${process.pid}-${Date.now()}`,
    username: params.username || undefined,
    password: params.password || undefined,
    ...(isTls ? { rejectUnauthorized: true } : {}),
  });

  let published = 0;
  let failed = 0;
  let lastTopic = '';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MQTT connect timeout after 15s')), 15_000);
      client.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
      client.once('error', (err: Error) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    for (const env of params.envelopes) {
      lastTopic = buildMqttTopic(params.organisationId, env.device_id);
      const payload = JSON.stringify({ ...env, device_key: params.deviceKey });
      try {
        await new Promise<void>((resolve, reject) => {
          client.publish(lastTopic, payload, { qos: 1 }, (err?: Error) => {
            if (err) reject(err);
            else resolve();
          });
        });
        published += 1;
      } catch {
        failed += 1;
      }
    }
  } finally {
    client.end(true);
  }

  return { published, failed, topic: lastTopic };
}

/**
 * Multi-device soak-test runner (supports 500+ simulated transformers).
 * Simulates periodic forced disconnects by buffering frames per device and
 * replaying them on reconnect, reporting exact lost-reading accounting.
 */
export async function runSoakTest(opts: SoakOptions): Promise<SoakSummary> {
  const startedAt = Date.now();
  const disconnectRate = Math.max(0, Math.min(1, opts.disconnectRate ?? 0.1));
  const concurrency = Math.max(1, opts.concurrency ?? 25);
  const startSeq = opts.startSeq ?? Math.floor(Date.now() / 1000) * 10;
  const scenarios: SimulatorScenario[] = [
    'normal_load',
    'normal_load',
    'overload',
    'phase_unbalance',
    'sensor_failure',
  ];

  const buffers = new Map<string, TelemetryEnvelope[]>();
  const seqByDevice = new Map<string, number>();
  for (const d of opts.devices) {
    buffers.set(d.device_id, []);
    seqByDevice.set(d.device_id, startSeq);
  }

  let generated = 0;
  let bufferedOffline = 0;
  let replayed = 0;
  let accepted = 0;
  let duplicate = 0;
  let failed = 0;

  const processInChunks = async <T,>(items: T[], fn: (item: T, index: number) => Promise<void>) => {
    for (let i = 0; i < items.length; i += concurrency) {
      await Promise.all(items.slice(i, i + concurrency).map((item, offset) => fn(item, i + offset)));
    }
  };

  for (let tick = 0; tick < opts.ticks; tick++) {
    const isFinalTick = tick === opts.ticks - 1;
    await processInChunks(opts.devices, async (device, deviceIdx) => {
      const nextSeq = (seqByDevice.get(device.device_id) ?? startSeq) + 1;
      seqByDevice.set(device.device_id, nextSeq);

      const chosen = device.scenario ?? scenarios[(nextSeq + deviceIdx + tick) % scenarios.length];
      const envelope = buildScenarioEnvelope(
        chosen,
        device.device_id,
        device.asset_id,
        nextSeq,
        new Date(startedAt + tick * 60_000).toISOString()
      );
      generated += 1;

      const buf = buffers.get(device.device_id)!;
      const hash = (Math.imul(nextSeq ^ Math.imul(deviceIdx + 1, 0x9e3779b1), 0x85ebca6b) >>> 0) / 0x100000000;
      const forceOffline = !isFinalTick && hash < disconnectRate;

      if (forceOffline) {
        buf.push(envelope);
        bufferedOffline += 1;
        return;
      }

      const toSend = buf.length > 0 ? [...buf, envelope] : [envelope];
      if (buf.length > 0) {
        replayed += buf.length;
        buf.length = 0;
      }

      const res = await sendEnvelopeBatch(opts.ingestUrl, device.device_key, toSend);
      accepted += res.accepted;
      duplicate += res.duplicate;
      failed += res.failed;
    });

    if (!isFinalTick && opts.tickDelayMs && opts.tickDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, opts.tickDelayMs));
    }
  }

  // Final flush ensures zero readings remain stuck in offline buffers
  const remainingBuffered = Array.from(buffers.values()).reduce((sum, b) => sum + b.length, 0);
  const lost = remainingBuffered + failed;

  return {
    devices: opts.devices.length,
    ticks: opts.ticks,
    generated,
    buffered_offline: bufferedOffline,
    replayed,
    accepted,
    duplicate,
    failed,
    lost,
    duration_ms: Date.now() - startedAt,
  };
}

async function runCli() {
  const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
  const mode = (process.env.SIM_MODE || (process.argv.includes('--soak') ? 'soak' : 'single')).toLowerCase();

  if (mode === 'soak') {
    const manifestPath = process.env.SIM_DEVICES_FILE;
    if (!manifestPath) {
      console.error(
        'Usage (soak): SIM_MODE=soak SIM_DEVICES_FILE=./devices.json [SIM_TICKS=10] [SIM_DISCONNECT_RATE=0.1] [SIM_CONCURRENCY=25] npm run simulate:soak'
      );
      process.exit(1);
    }
    const fs = await import('fs');
    const devices = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SoakDevice[];
    const summary = await runSoakTest({
      ingestUrl: `${apiBase}/api/v1/ingest/telemetry`,
      devices: devices.slice(0, Number(process.env.SIM_DEVICE_COUNT || 500)),
      ticks: Math.max(1, Number(process.env.SIM_TICKS || 10)),
      disconnectRate: Number(process.env.SIM_DISCONNECT_RATE || 0.1),
      concurrency: Number(process.env.SIM_CONCURRENCY || 25),
      tickDelayMs: Number(process.env.SIM_TICK_DELAY_MS || 0),
    });
    console.log('[SIM-SOAK]', JSON.stringify(summary, null, 2));
    if (summary.lost > 0) process.exit(1);
    return;
  }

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

  const transport = (process.env.SIM_TRANSPORT || (process.argv.includes('--mqtt') ? 'mqtt' : 'http')).toLowerCase();
  if (transport === 'mqtt') {
    const mqttUrl = process.env.MQTT_URL?.trim() || '';
    const orgId = process.env.ORG_ID?.trim() || '';
    if (!mqttUrl || !orgId) {
      console.error(
        'Usage (mqtt): SIM_TRANSPORT=mqtt MQTT_URL=mqtts://... ORG_ID=... DEVICE_ID=... DEVICE_KEY=... ASSET_ID=... [MQTT_USERNAME=...] npm run simulate'
      );
      process.exit(1);
    }
    const summary = await sendEnvelopeBatchMqtt({
      mqttUrl,
      organisationId: orgId,
      deviceKey,
      envelopes: buffer,
      username: process.env.MQTT_USERNAME,
      password: process.env.MQTT_PASSWORD,
    });
    console.log(`[SIM-MQTT] scenario=${scenario} sent=${buffer.length}`, summary);
    if (summary.failed > 0) process.exit(1);
    return;
  }

  const summary = await sendEnvelopeBatch(`${apiBase}/api/v1/ingest/telemetry`, deviceKey, buffer);
  console.log(`[SIM] scenario=${scenario} sent=${buffer.length}`, summary);
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('[SIM] failed:', err);
    process.exit(1);
  });
}
