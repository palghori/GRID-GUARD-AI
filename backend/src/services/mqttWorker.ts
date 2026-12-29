import { ingestTelemetryEnvelope, IngestResult } from '../routes/devices';
import { telemetryEnvelopeSchema } from '../schemas/telemetry';

export interface ParsedMqttTopic {
  organisationId: string;
  deviceId: string;
}

const TOPIC_REGEX = /^gridguard\/([^/]+)\/devices\/([^/]+)\/telemetry$/;

export function parseMqttTopic(topic: string): ParsedMqttTopic | null {
  const match = String(topic || '').trim().match(TOPIC_REGEX);
  if (!match) return null;
  return {
    organisationId: match[1],
    deviceId: match[2],
  };
}

/**
 * Shared MQTT message processor — validates topic, device credential, and v1 envelope,
 * then writes through the exact same idempotent ingestion path as HTTP /api/v1/ingest/telemetry.
 *
 * Expected payload JSON:
 *   { ...telemetryEnvelope, device_key?: "ggd_..." }
 */
export async function processMqttTelemetryMessage(
  topic: string,
  rawPayload: string | Buffer
): Promise<IngestResult> {
  const parsedTopic = parseMqttTopic(topic);
  if (!parsedTopic) {
    return { httpStatus: 400, body: { error: 'Invalid MQTT topic. Expected gridguard/<org>/devices/<deviceId>/telemetry' } };
  }

  let json: any;
  try {
    json = JSON.parse(rawPayload.toString());
  } catch {
    return { httpStatus: 400, body: { error: 'Malformed JSON payload.' } };
  }

  const deviceKey = String(json?.device_key || '').trim();
  const envelopeParsed = telemetryEnvelopeSchema.safeParse(json);
  if (!envelopeParsed.success) {
    return {
      httpStatus: 400,
      body: {
        error: 'Telemetry envelope validation failed',
        details: envelopeParsed.error.issues.map((i) => ({ path: i.path.join('.') || 'body', message: i.message })),
      },
    };
  }

  if (envelopeParsed.data.device_id !== parsedTopic.deviceId) {
    return { httpStatus: 403, body: { error: 'MQTT topic deviceId does not match payload device_id.' } };
  }

  return ingestTelemetryEnvelope({
    headerDeviceId: parsedTopic.deviceId,
    headerKey: deviceKey,
    expectedOrgId: parsedTopic.organisationId,
    envelope: envelopeParsed.data,
  });
}

let activeMqttClient: any = null;

/**
 * Starts the MQTT-over-TLS ingestion worker when MQTT_URL is configured.
 * Uses dynamic `require('mqtt')` so environments without the `mqtt` package still build cleanly.
 */
export function startMqttWorker(): void {
  const mqttUrl = process.env.MQTT_URL?.trim();
  if (!mqttUrl || process.env.MQTT_WORKER_ENABLED !== 'true') {
    return;
  }

  let mqtt: any;
  try {
    mqtt = require('mqtt');
  } catch {
    console.warn('[MQTT] MQTT_WORKER_ENABLED=true but package "mqtt" is not installed. Run `npm install mqtt` in backend/.');
    return;
  }

  activeMqttClient = mqtt.connect(mqttUrl, {
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    reconnectPeriod: 5000,
  });

  activeMqttClient.on('connect', () => {
    console.log(`[MQTT] Connected to ${mqttUrl}; subscribing to gridguard/+/devices/+/telemetry`);
    activeMqttClient.subscribe('gridguard/+/devices/+/telemetry', { qos: 1 });
  });

  activeMqttClient.on('message', (topic: string, payload: Buffer) => {
    void processMqttTelemetryMessage(topic, payload)
      .then((res) => {
        if (res.httpStatus >= 400) {
          console.warn(`[MQTT] Rejected frame on ${topic}: HTTP ${res.httpStatus}`, res.body);
        }
      })
      .catch((err) => console.error(`[MQTT] Error processing ${topic}:`, err));
  });

  activeMqttClient.on('error', (err: Error) => {
    console.error('[MQTT] Broker error:', err.message);
  });
}

export function stopMqttWorker(): void {
  if (activeMqttClient) {
    activeMqttClient.end(true);
    activeMqttClient = null;
  }
}
