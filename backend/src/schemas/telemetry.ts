import { z } from 'zod';

/**
 * Frozen Phase 2 Standard Device Telemetry Envelope (v1)
 * Shared by the device simulator and future Modbus/MQTT edge gateways.
 */
export const TELEMETRY_SCHEMA_VERSION = '1.0' as const;
export const DEFAULT_RAW_RETENTION_DAYS = 90;

export const QUALITY_FLAGS = ['GOOD', 'SUSPECT', 'BAD', 'ESTIMATED'] as const;
export type QualityFlag = (typeof QUALITY_FLAGS)[number];

export const MEASUREMENT_UNITS = {
  temperature: 'degC',
  winding_temperature: 'degC',
  hotspot_temperature: 'degC',
  oil_temperature: 'degC',
  load_percent: '%',
  current_a: 'A',
  voltage_kv: 'kV',
  power_factor: 'ratio',
  harmonic_distortion: '%',
  current_unbalance: '%',
  voltage_unbalance: '%',
  oil_moisture: 'ppm',
  hydrogen: 'ppm',
} as const;

export const PHYSICAL_RANGES: Record<keyof typeof MEASUREMENT_UNITS, [number, number]> = {
  temperature: [-20, 160],
  winding_temperature: [-20, 220],
  hotspot_temperature: [-20, 250],
  oil_temperature: [-20, 180],
  load_percent: [0, 200],
  current_a: [0, 5000],
  voltage_kv: [0, 1000],
  power_factor: [0, 1],
  harmonic_distortion: [0, 100],
  current_unbalance: [0, 100],
  voltage_unbalance: [0, 100],
  oil_moisture: [0, 200],
  hydrogen: [0, 10000],
};

export const measurementValueSchema = z.object({
  value: z.number().finite(),
  unit: z.string().trim().min(1).max(16),
});

export const telemetryEnvelopeSchema = z.object({
  schema_version: z.literal(TELEMETRY_SCHEMA_VERSION).default(TELEMETRY_SCHEMA_VERSION),
  device_id: z.string().trim().min(1).max(80),
  asset_id: z.string().trim().min(1).max(80),
  timestamp: z.string().datetime({ offset: true }),
  sequence_number: z.number().int().nonnegative(),
  quality_flag: z.enum(QUALITY_FLAGS).default('GOOD'),
  measurements: z.record(z.string(), measurementValueSchema).refine((m) => Object.keys(m).length > 0, {
    message: 'At least one measurement is required.',
  }),
});

export type TelemetryEnvelope = z.infer<typeof telemetryEnvelopeSchema>;

export function evaluateTelemetryQuality(envelope: TelemetryEnvelope): {
  effectiveQuality: QualityFlag;
  issues: string[];
} {
  const issues: string[] = [];
  let effectiveQuality: QualityFlag = envelope.quality_flag;

  for (const [field, entry] of Object.entries(envelope.measurements)) {
    const range = PHYSICAL_RANGES[field as keyof typeof MEASUREMENT_UNITS];
    if (!range) continue;
    const expectedUnit = MEASUREMENT_UNITS[field as keyof typeof MEASUREMENT_UNITS];
    if (entry.unit !== expectedUnit) {
      issues.push(`${field}: unit '${entry.unit}' does not match expected '${expectedUnit}'`);
      effectiveQuality = 'SUSPECT';
    }
    if (entry.value < range[0] || entry.value > range[1]) {
      issues.push(`${field}: value ${entry.value} outside physical range [${range[0]}, ${range[1]}]`);
      effectiveQuality = 'BAD';
    }
  }

  return { effectiveQuality, issues };
}
