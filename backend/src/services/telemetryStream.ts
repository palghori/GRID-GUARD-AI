import net from 'net';
import { getDb } from '../database';

export interface StreamStatus {
  modbusTcpPort: number;
  modbusListening: boolean;
  mqttTcpPort: number;
  mqttListening: boolean;
  framesIngested: number;
  lastFrameAt: string | null;
  lastAssetId: string | null;
}

const status: StreamStatus = {
  modbusTcpPort: Number(process.env.MODBUS_PORT || 5502),
  modbusListening: false,
  mqttTcpPort: Number(process.env.MQTT_BRIDGE_PORT || 5883),
  mqttListening: false,
  framesIngested: 0,
  lastFrameAt: null,
  lastAssetId: null,
};

let modbusServer: net.Server | null = null;
let mqttServer: net.Server | null = null;

export function ingestHardwareReading(payload: Record<string, any>): boolean {
  const db = getDb();
  const assetId = payload.asset_id;
  if (!assetId) return false;

  const exists = db.prepare('SELECT asset_id, organisation_id FROM assets WHERE asset_id = ?').get(assetId);
  if (!exists) return false;

  const ts = payload.timestamp || new Date().toISOString();
  const orgId = payload.organisation_id || (exists as any).organisation_id || 'ORG-DEFAULT-01';
  db.prepare(
    `INSERT INTO sensor_readings (
      organisation_id, asset_id, timestamp, temperature, winding_temperature, hotspot_temperature,
      oil_temperature, load_percent, current_a, voltage_kv, power_factor,
      current_unbalance, voltage_unbalance
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    orgId,
    assetId,
    ts,
    payload.temperature ?? null,
    payload.winding_temperature ?? null,
    payload.hotspot_temperature ?? null,
    payload.oil_temperature ?? null,
    payload.load_percent ?? null,
    payload.current_a ?? null,
    payload.voltage_kv ?? null,
    payload.power_factor ?? null,
    payload.current_unbalance ?? null,
    payload.voltage_unbalance ?? null
  );

  status.framesIngested += 1;
  status.lastFrameAt = ts;
  status.lastAssetId = assetId;
  return true;
}

function parseModbusRegisters(buf: Buffer): Record<string, any> | null {
  // Supports either JSON-over-TCP or a compact binary Modbus-TCP ADU (>= 18 bytes):
  // Bytes 0..6: MBAP header, Byte 7: Function code (0x03/0x04/0x10),
  // Bytes 8..17: 5x uint16 registers [assetIndex, temp*10, load*10, oilTemp*10, unbalance*10]
  const text = buf.toString('utf8').trim();
  if (text.startsWith('{')) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (buf.length < 18) return null;

  const db = getDb();
  const assetIdx = buf.readUInt16BE(8);
  const assets = db.prepare('SELECT asset_id FROM assets ORDER BY asset_id ASC').all() as any[];
  if (assets.length === 0) return null;
  const asset = assets[assetIdx % assets.length];

  return {
    asset_id: asset.asset_id,
    temperature: Number((buf.readUInt16BE(10) / 10).toFixed(1)),
    load_percent: Number((buf.readUInt16BE(12) / 10).toFixed(1)),
    oil_temperature: Number((buf.readUInt16BE(14) / 10).toFixed(1)),
    current_unbalance: Number((buf.readUInt16BE(16) / 10).toFixed(1)),
  };
}

export function startTelemetryListeners(): void {
  if (!modbusServer) {
    modbusServer = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const parsed = parseModbusRegisters(chunk);
        if (parsed && ingestHardwareReading(parsed)) {
          socket.write(JSON.stringify({ ok: true, protocol: 'MODBUS_TCP', asset_id: parsed.asset_id }) + '\n');
        } else {
          socket.write(JSON.stringify({ ok: false, error: 'Invalid Modbus frame' }) + '\n');
        }
      });
    });

    modbusServer.on('error', () => {
      status.modbusListening = false;
    });

    modbusServer.listen(status.modbusTcpPort, '127.0.0.1', () => {
      status.modbusListening = true;
      console.log(`   📡 Modbus-TCP Telemetry Listener on 127.0.0.1:${status.modbusTcpPort}`);
    });
  }

  if (!mqttServer) {
    mqttServer = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const lines = chunk.toString('utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        let accepted = 0;
        for (const line of lines) {
          if (line.startsWith('{')) {
            try {
              const payload = JSON.parse(line);
              if (ingestHardwareReading(payload)) accepted += 1;
            } catch {
              // ignore malformed line
            }
          }
        }
        socket.write(JSON.stringify({ ok: true, protocol: 'MQTT_BRIDGE_TCP', accepted }) + '\n');
      });
    });

    mqttServer.on('error', () => {
      status.mqttListening = false;
    });

    mqttServer.listen(status.mqttTcpPort, '127.0.0.1', () => {
      status.mqttListening = true;
      console.log(`   📶 MQTT/JSON Stream Bridge on 127.0.0.1:${status.mqttTcpPort}`);
    });
  }
}

export function getTelemetryStreamStatus(): StreamStatus {
  return { ...status };
}
