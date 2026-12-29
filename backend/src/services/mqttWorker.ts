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

export interface MqttWorkerStatus {
  enabled: boolean;
  connected: boolean;
  broker_host: string | null;
  topic_filter: string;
  messages_processed: number;
  last_message_at: string | null;
  last_error: string | null;
}

const TOPIC_FILTER = 'gridguard/+/devices/+/telemetry';

const workerState: MqttWorkerStatus = {
  enabled: false,
  connected: false,
  broker_host: null,
  topic_filter: TOPIC_FILTER,
  messages_processed: 0,
  last_message_at: null,
  last_error: null,
};

function parseBrokerHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

export function getMqttWorkerStatus(): MqttWorkerStatus {
  return { ...workerState };
}

/**
 * Starts the MQTT-over-TLS ingestion worker when MQTT_URL is configured.
 * Uses dynamic `require('mqtt')` so environments without the `mqtt` package still build cleanly.
 */
export function startMqttWorker(): void {
  const mqttUrl = process.env.MQTT_URL?.trim();
  const enabled = Boolean(mqttUrl && process.env.MQTT_WORKER_ENABLED === 'true');
  workerState.enabled = enabled;
  workerState.broker_host = enabled ? parseBrokerHost(mqttUrl) : null;
  workerState.connected = false;
  workerState.last_error = null;

  if (!enabled || !mqttUrl) {
    return;
  }

  let mqtt: any;
  try {
    mqtt = require('mqtt');
  } catch {
    workerState.last_error = 'Package "mqtt" is not installed.';
    console.warn('[MQTT] MQTT_WORKER_ENABLED=true but package "mqtt" is not installed. Run `npm install mqtt` in backend/.');
    return;
  }

  const isTls = /^mqtts:\/\//i.test(mqttUrl);
  activeMqttClient = mqtt.connect(mqttUrl, {
    clientId: process.env.MQTT_CLIENT_ID || `gridguard-backend-${process.pid}`,
    username: process.env.MQTT_USERNAME || undefined,
    password: process.env.MQTT_PASSWORD || undefined,
    reconnectPeriod: 5000,
    ...(isTls ? { rejectUnauthorized: true } : {}),
  });

  activeMqttClient.on('connect', () => {
    workerState.connected = true;
    workerState.last_error = null;
    console.log(`[MQTT] Connected to ${workerState.broker_host}; subscribing to ${TOPIC_FILTER}`);
    activeMqttClient.subscribe(TOPIC_FILTER, { qos: 1 });
  });

  activeMqttClient.on('close', () => {
    workerState.connected = false;
  });

  activeMqttClient.on('offline', () => {
    workerState.connected = false;
  });

  activeMqttClient.on('message', (topic: string, payload: Buffer) => {
    void processMqttTelemetryMessage(topic, payload)
      .then((res) => {
        workerState.messages_processed += 1;
        workerState.last_message_at = new Date().toISOString();
        if (res.httpStatus >= 400) {
          console.warn(`[MQTT] Rejected frame on ${topic}: HTTP ${res.httpStatus}`, res.body);
        }
      })
      .catch((err) => {
        workerState.last_error = err instanceof Error ? err.message : 'Message handler error';
        console.error(`[MQTT] Error processing ${topic}:`, err);
      });
  });

  activeMqttClient.on('error', (err: Error) => {
    workerState.connected = false;
    workerState.last_error = err.message;
    console.error('[MQTT] Broker error:', err.message);
  });
}

export function stopMqttWorker(): void {
  if (activeMqttClient) {
    activeMqttClient.end(true);
    activeMqttClient = null;
  }
  workerState.connected = false;
}
