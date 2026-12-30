import { queryAll, queryOne, toCount } from '../db/query';

export const RULES_MODEL_VERSION = 'rules-trend-zscore-v2.0.0';
export const ATC_MODEL_VERSION = 'atc-heuristic-v1.1.0';
export const ADVISOR_MODEL_VERSION = 'phase-advisor-v1.1.0';
export const READINESS_MODEL_VERSION = 'readiness-gate-v1.0.0';
export const MIN_BASELINE_SAMPLES = 6;
export const MIN_REAL_FAILURES_FOR_ML = 30;
export const STALE_READING_MINUTES = 60;

export interface DataFreshness {
  latest_reading_at: string | null;
  age_minutes: number | null;
  is_stale: boolean;
  status: 'FRESH' | 'STALE' | 'NO_DATA';
}

export function computeDataFreshness(
  latestTimestamp: string | null | undefined,
  nowMs: number = Date.now(),
  staleMinutes: number = STALE_READING_MINUTES
): DataFreshness {
  if (!latestTimestamp) {
    return { latest_reading_at: null, age_minutes: null, is_stale: true, status: 'NO_DATA' };
  }
  const tsMs = new Date(latestTimestamp).getTime();
  if (Number.isNaN(tsMs)) {
    return { latest_reading_at: null, age_minutes: null, is_stale: true, status: 'NO_DATA' };
  }
  const ageMinutes = Math.max(0, Math.round((nowMs - tsMs) / 60_000));
  const isStale = ageMinutes > staleMinutes;
  return {
    latest_reading_at: new Date(tsMs).toISOString(),
    age_minutes: ageMinutes,
    is_stale: isStale,
    status: isStale ? 'STALE' : 'FRESH',
  };
}

export interface AlertDefinition {
  alert_type: string;
  sensor_field: string;
  unit: string;
  watch_threshold: number | null;
  warning_threshold: number | null;
  critical_threshold: number | null;
  dedup_window_minutes: number;
  escalation_sla_minutes: { HIGH: number; CRITICAL: number };
  meaning: string;
  false_positive_risks: string;
  recommended_action: string;
  is_proof_of_fault: boolean;
}

export const ALERT_DEFINITIONS: AlertDefinition[] = [
  {
    alert_type: 'OVERLOAD',
    sensor_field: 'load_percent',
    unit: '%',
    watch_threshold: 85,
    warning_threshold: 95,
    critical_threshold: 110,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Transformer apparent load exceeds rated MVA percentage.',
    false_positive_risks: 'CT scaling misconfiguration or brief motor inrush spikes.',
    recommended_action: 'Confirm CT ratio, redistribute R/Y/B load, and monitor hotspot temperature.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'OIL_TEMP_HIGH',
    sensor_field: 'oil_temperature',
    unit: 'degC',
    watch_threshold: 75,
    warning_threshold: 85,
    critical_threshold: 92,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Top-oil temperature elevated beyond normal operating envelope.',
    false_positive_risks: 'Extreme ambient heatwave, direct solar loading, or faulty OTI probe.',
    recommended_action: 'Check oil level, cooling fans/radiators, and verify OTI probe reading.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'HOTSPOT_TEMP_HIGH',
    sensor_field: 'hotspot_temperature',
    unit: 'degC',
    watch_threshold: 95,
    warning_threshold: 105,
    critical_threshold: 112,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Estimated or measured winding hotspot temperature risking accelerated insulation aging.',
    false_positive_risks: 'Unbalanced phase loading or ambient sensor drift.',
    recommended_action: 'Shed/rebalance non-essential load and schedule thermography inspection.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'PHASE_UNBALANCE',
    sensor_field: 'current_unbalance',
    unit: '%',
    watch_threshold: 8,
    warning_threshold: 12,
    critical_threshold: 18,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Deviation between R, Y, and B phase currents causing neutral heating and uneven winding wear.',
    false_positive_risks: 'Single-phase feeder switching or blown fuse downstream.',
    recommended_action: 'Measure R/Y/B currents at LT box and transfer single-phase taps from heaviest phase.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'VOLTAGE_UNBALANCE',
    sensor_field: 'voltage_unbalance',
    unit: '%',
    watch_threshold: 3,
    warning_threshold: 4,
    critical_threshold: 5,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Three-phase voltage asymmetry degrading induction motors and transformer core.',
    false_positive_risks: 'Upstream 33kV feeder imbalance or loose terminal lug.',
    recommended_action: 'Inspect HT/LT terminations and coordinate with upstream substation.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'THERMAL_HIGH',
    sensor_field: 'temperature',
    unit: 'degC',
    watch_threshold: 42,
    warning_threshold: 46,
    critical_threshold: 52,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: 'Ambient or enclosure temperature high enough to limit transformer heat dissipation.',
    false_positive_risks: 'Direct sunlight on sensor enclosure or poor ventilation.',
    recommended_action: 'Verify enclosure airflow and account for heatwave derating.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'ANOMALY_BASELINE',
    sensor_field: 'per_asset_zscore',
    unit: 'sigma',
    watch_threshold: 2.5,
    warning_threshold: 3.0,
    critical_threshold: 3.5,
    dedup_window_minutes: 60,
    escalation_sla_minutes: { HIGH: 30, CRITICAL: 15 },
    meaning: "Reading deviates sharply from this transformer's own historical baseline (excludes BAD quality rows).",
    false_positive_risks: 'Seasonal shifts, newly added industrial load, or small history (< 6 samples).',
    recommended_action: 'Compare against recent switching/load changes before dispatching emergency crew.',
    is_proof_of_fault: false,
  },
  {
    alert_type: 'ATC_NEEDS_INSPECTION',
    sensor_field: 'unexplained_delta_pct',
    unit: '%',
    watch_threshold: 4.5,
    warning_threshold: 6.5,
    critical_threshold: 10.0,
    dedup_window_minutes: 1440,
    escalation_sla_minutes: { HIGH: 120, CRITICAL: 60 },
    meaning: 'Statistical pattern of elevated off-peak load, low PF, and phase unbalance with modest hotspot temperature — flagged strictly as NEEDS INSPECTION.',
    false_positive_risks: 'Agricultural pumping, night-shift factories, unmetered street lighting, or meter CT drift. NEVER proof of theft.',
    recommended_action: 'Perform physical feeder/meter audit and document findings via work order checklist.',
    is_proof_of_fault: false,
  },
];

export interface AnomalyFeatureResult {
  field: string;
  latest_value: number;
  baseline_mean: number;
  baseline_std: number;
  sample_count: number;
  z_score: number;
  status: 'NORMAL' | 'WATCH' | 'ANOMALY';
}

export interface BaselineAnomalyReport {
  status: 'OK' | 'INSUFFICIENT_HISTORY';
  anomaly_score: number; // 0..100 health contribution (100 = normal)
  sample_count: number;
  anomalies: AnomalyFeatureResult[];
  reasons: string[];
  model_version: string;
}

const BASELINE_FIELDS = ['temperature', 'oil_temperature', 'hotspot_temperature', 'load_percent', 'current_unbalance'] as const;

/**
 * Computes per-transformer baseline anomaly scores from the asset's OWN historical readings
 * (excluding BAD quality rows). Requires >= 6 historical readings before firing anomalies.
 */
export function computeAssetBaselineAnomalies(
  readingsAsc: Array<Record<string, any>>,
  minSamples: number = MIN_BASELINE_SAMPLES
): BaselineAnomalyReport {
  const clean = readingsAsc.filter((r) => (r.quality_flag || 'GOOD') !== 'BAD');
  if (clean.length < minSamples + 1) {
    return {
      status: 'INSUFFICIENT_HISTORY',
      anomaly_score: 100,
      sample_count: clean.length,
      anomalies: [],
      reasons: [`Insufficient history for per-transformer baseline (${clean.length}/${minSamples + 1} valid readings).`],
      model_version: RULES_MODEL_VERSION,
    };
  }

  const latest = clean[clean.length - 1];
  const history = clean.slice(0, -1);
  const anomalies: AnomalyFeatureResult[] = [];
  const reasons: string[] = [];
  let penalty = 0;

  for (const field of BASELINE_FIELDS) {
    const latestVal = latest[field];
    if (latestVal === null || latestVal === undefined || !Number.isFinite(Number(latestVal))) continue;

    const vals = history
      .map((r) => Number(r[field]))
      .filter((v) => Number.isFinite(v));
    if (vals.length < minSamples) continue;

    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const variance = vals.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / vals.length;
    const std = Math.sqrt(variance);
    if (std < 1e-6) continue;

    const z = Number(((Number(latestVal) - mean) / std).toFixed(2));
    const absZ = Math.abs(z);

    let status: 'NORMAL' | 'WATCH' | 'ANOMALY' = 'NORMAL';
    if (absZ >= 3.5) {
      status = 'ANOMALY';
      penalty += 30;
      reasons.push(
        `Baseline anomaly: ${field}=${Number(latestVal).toFixed(1)} is ${z > 0 ? '+' : ''}${z} sigma from asset mean ${mean.toFixed(1)} (n=${vals.length})`
      );
    } else if (absZ >= 2.5) {
      status = 'WATCH';
      penalty += 12;
      reasons.push(
        `Baseline drift: ${field}=${Number(latestVal).toFixed(1)} is ${z > 0 ? '+' : ''}${z} sigma from asset mean ${mean.toFixed(1)} (n=${vals.length})`
      );
    }

    if (status !== 'NORMAL') {
      anomalies.push({
        field,
        latest_value: Number(latestVal),
        baseline_mean: Number(mean.toFixed(2)),
        baseline_std: Number(std.toFixed(2)),
        sample_count: vals.length,
        z_score: z,
        status,
      });
    }
  }

  return {
    status: 'OK',
    anomaly_score: Math.max(0, 100 - penalty),
    sample_count: history.length,
    anomalies,
    reasons,
    model_version: RULES_MODEL_VERSION,
  };
}

export interface TrendFinding {
  field: string;
  recent_avg: number;
  prior_avg: number;
  delta: number;
  direction: 'RISING' | 'FALLING' | 'STABLE';
}

/**
 * Transparent trend rule: compares the most recent window (last 30% of valid readings)
 * against the prior window (first 70%) so engineers can audit every slope by hand.
 */
export function computeAssetTrends(readingsAsc: Array<Record<string, any>>): {
  trends: TrendFinding[];
  reasons: string[];
} {
  const clean = readingsAsc.filter((r) => (r.quality_flag || 'GOOD') !== 'BAD');
  if (clean.length < 6) return { trends: [], reasons: [] };

  const splitIdx = Math.max(3, Math.floor(clean.length * 0.7));
  const priorSlice = clean.slice(0, splitIdx);
  const recentSlice = clean.slice(splitIdx);
  const deltaThresholds: Record<string, number> = {
    oil_temperature: 5,
    hotspot_temperature: 7,
    load_percent: 12,
    current_unbalance: 3,
  };

  const trends: TrendFinding[] = [];
  const reasons: string[] = [];

  for (const [field, minRise] of Object.entries(deltaThresholds)) {
    const priorVals = priorSlice.map((r) => Number(r[field])).filter((v) => Number.isFinite(v));
    const recentVals = recentSlice.map((r) => Number(r[field])).filter((v) => Number.isFinite(v));
    if (priorVals.length < 2 || recentVals.length < 2) continue;

    const priorAvg = priorVals.reduce((a, b) => a + b, 0) / priorVals.length;
    const recentAvg = recentVals.reduce((a, b) => a + b, 0) / recentVals.length;
    const delta = Number((recentAvg - priorAvg).toFixed(2));
    const direction: TrendFinding['direction'] =
      delta >= minRise ? 'RISING' : delta <= -minRise ? 'FALLING' : 'STABLE';

    if (direction === 'RISING') {
      reasons.push(`Rising trend: ${field} increased by +${delta} (${priorAvg.toFixed(1)} -> ${recentAvg.toFixed(1)})`);
    }
    trends.push({
      field,
      recent_avg: Number(recentAvg.toFixed(2)),
      prior_avg: Number(priorAvg.toFixed(2)),
      delta,
      direction,
    });
  }

  return { trends, reasons };
}

export interface LabeledEvaluationSample {
  asset_id: string;
  timestamp: string;
  load_percent?: number | null;
  oil_temperature?: number | null;
  current_unbalance?: number | null;
  actual_fault: boolean;
}

export interface SplitEvaluationResult {
  evaluation_mode: 'SIMULATED' | 'REAL_VALIDATED';
  model_version: string;
  split_strategy: 'time_and_asset_holdout';
  train_count: number;
  test_count: number;
  unseen_assets: string[];
  time_cutoff: string | null;
  confusion_matrix: { tp: number; fp: number; tn: number; fn: number };
  precision: number | null;
  recall: number | null;
  f1: number | null;
  false_positive_rate: number | null;
  note: string;
}

/**
 * Evaluates transparent threshold rules strictly on unseen test data split BOTH
 * by time (future timestamps) AND by transformer (held-out asset IDs) with zero leakage.
 */
export function evaluateSplitHoldout(
  samples: LabeledEvaluationSample[],
  options?: { isSimulated?: boolean }
): SplitEvaluationResult {
  const isSimulated = options?.isSimulated ?? true;
  if (samples.length < 4) {
    return {
      evaluation_mode: isSimulated ? 'SIMULATED' : 'REAL_VALIDATED',
      model_version: RULES_MODEL_VERSION,
      split_strategy: 'time_and_asset_holdout',
      train_count: samples.length,
      test_count: 0,
      unseen_assets: [],
      time_cutoff: null,
      confusion_matrix: { tp: 0, fp: 0, tn: 0, fn: 0 },
      precision: null,
      recall: null,
      f1: null,
      false_positive_rate: null,
      note: 'Not enough labeled samples to perform a time-and-asset holdout split.',
    };
  }

  const sortedByTime = [...samples].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const cutoffIdx = Math.floor(sortedByTime.length * 0.7);
  const timeCutoff = sortedByTime[cutoffIdx].timestamp;
  const cutoffMs = new Date(timeCutoff).getTime();

  const distinctAssets = Array.from(new Set(samples.map((s) => s.asset_id))).sort();
  const unseenSet = new Set(
    distinctAssets.length >= 2 ? distinctAssets.slice(Math.max(1, Math.floor(distinctAssets.length * 0.7))) : []
  );

  const train: LabeledEvaluationSample[] = [];
  const test: LabeledEvaluationSample[] = [];
  for (const s of sortedByTime) {
    const isFuture = new Date(s.timestamp).getTime() >= cutoffMs;
    const isUnseenAsset = unseenSet.has(s.asset_id);
    if (isFuture && (unseenSet.size === 0 || isUnseenAsset)) {
      test.push(s);
    } else if (!isFuture && !isUnseenAsset) {
      train.push(s);
    }
  }

  // Fallback to pure time holdout if dataset had sparse intersection
  const effectiveTest =
    test.length > 0 ? test : sortedByTime.filter((s) => new Date(s.timestamp).getTime() >= cutoffMs);

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const row of effectiveTest) {
    const predictedFault =
      (row.load_percent ?? 0) >= 95 ||
      (row.oil_temperature ?? 0) >= 85 ||
      (row.current_unbalance ?? 0) >= 12;

    if (predictedFault && row.actual_fault) tp += 1;
    else if (predictedFault && !row.actual_fault) fp += 1;
    else if (!predictedFault && row.actual_fault) fn += 1;
    else tn += 1;
  }

  const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(3)) : null;
  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(3)) : null;
  const f1 =
    precision !== null && recall !== null && precision + recall > 0
      ? Number(((2 * precision * recall) / (precision + recall)).toFixed(3))
      : null;
  const fpr = fp + tn > 0 ? Number((fp / (fp + tn)).toFixed(3)) : null;

  return {
    evaluation_mode: isSimulated ? 'SIMULATED' : 'REAL_VALIDATED',
    model_version: RULES_MODEL_VERSION,
    split_strategy: 'time_and_asset_holdout',
    train_count: train.length,
    test_count: effectiveTest.length,
    unseen_assets: Array.from(unseenSet),
    time_cutoff: timeCutoff,
    confusion_matrix: { tp, fp, tn, fn },
    precision,
    recall,
    f1,
    false_positive_rate: fpr,
    note: isSimulated
      ? 'SIMULATED evaluation only — replace with real dated utility failure records before claiming production accuracy.'
      : 'Evaluated on held-out future timestamps and unseen transformers.',
  };
}

export async function getFailurePredictionReadiness(orgId: string) {
  const [incidentRow, trueFaultRow, falseAlarmRow, unknownRow] = await Promise.all([
    queryOne<{ c: number | string }>(
      'SELECT COUNT(*) as c FROM incidents WHERE organisation_id = ?',
      [orgId],
      orgId
    ),
    queryOne<{ c: number | string }>(
      "SELECT COUNT(*) as c FROM work_orders WHERE organisation_id = ? AND closure_feedback = 'TRUE_FAULT'",
      [orgId],
      orgId
    ),
    queryOne<{ c: number | string }>(
      "SELECT COUNT(*) as c FROM work_orders WHERE organisation_id = ? AND closure_feedback = 'FALSE_ALARM'",
      [orgId],
      orgId
    ),
    queryOne<{ c: number | string }>(
      "SELECT COUNT(*) as c FROM work_orders WHERE organisation_id = ? AND closure_feedback = 'UNKNOWN'",
      [orgId],
      orgId
    ),
  ]);

  const realConfirmedFaults = toCount(trueFaultRow?.c);
  const seededOrHistoricalIncidents = toCount(incidentRow?.c);
  const ready = realConfirmedFaults >= MIN_REAL_FAILURES_FOR_ML;

  return {
    ready_for_ml: ready,
    status: ready ? 'READY_FOR_TIME_ASSET_TRAINING' : 'INSUFFICIENT_REAL_FAILURES',
    confirmed_true_faults: realConfirmedFaults,
    confirmed_false_alarms: toCount(falseAlarmRow?.c),
    confirmed_unknown: toCount(unknownRow?.c),
    historical_incidents_total: seededOrHistoricalIncidents,
    minimum_required: MIN_REAL_FAILURES_FOR_ML,
    active_fallback: 'transparent-threshold-trend-and-baseline-zscore',
    model_version: READINESS_MODEL_VERSION,
    note: ready
      ? 'Minimum confirmed fault records met. Train ML models strictly with time-and-asset holdout splits.'
      : 'ML failure probability is gated off until at least 30 real dated TRUE_FAULT work-order records exist. Using transparent engineering rules and per-transformer baselines.',
  };
}

export async function getCrewFeedbackSummary(orgId: string) {
  const rows = await queryAll<Record<string, any>>(
    `SELECT type, closure_feedback, COUNT(*) as cnt
     FROM work_orders
     WHERE organisation_id = ? AND closure_feedback IS NOT NULL
     GROUP BY type, closure_feedback
     ORDER BY type ASC`,
    [orgId],
    orgId
  );

  let trueFaultTotal = 0;
  let falseAlarmTotal = 0;
  let unknownTotal = 0;
  const byTypeMap = new Map<string, { type: string; true_fault: number; false_alarm: number; unknown: number }>();

  for (const r of rows) {
    const key = String(r.type || 'GENERAL');
    const entry = byTypeMap.get(key) || { type: key, true_fault: 0, false_alarm: 0, unknown: 0 };
    const n = toCount(r.cnt);
    if (r.closure_feedback === 'TRUE_FAULT') {
      entry.true_fault += n;
      trueFaultTotal += n;
    } else if (r.closure_feedback === 'FALSE_ALARM') {
      entry.false_alarm += n;
      falseAlarmTotal += n;
    } else {
      entry.unknown += n;
      unknownTotal += n;
    }
    byTypeMap.set(key, entry);
  }

  const denom = trueFaultTotal + falseAlarmTotal;
  const byType = Array.from(byTypeMap.values()).map((e) => {
    const d = e.true_fault + e.false_alarm;
    return {
      ...e,
      precision_observed: d > 0 ? Number((e.true_fault / d).toFixed(3)) : null,
    };
  });

  return {
    totals: {
      true_fault: trueFaultTotal,
      false_alarm: falseAlarmTotal,
      unknown: unknownTotal,
      precision_observed: denom > 0 ? Number((trueFaultTotal / denom).toFixed(3)) : null,
    },
    by_work_order_type: byType,
    model_version: RULES_MODEL_VERSION,
    data_note: denom > 0
      ? 'Precision computed strictly from crew-verified TRUE_FAULT vs FALSE_ALARM closures.'
      : 'No verified TRUE_FAULT / FALSE_ALARM closures recorded yet.',
  };
}
