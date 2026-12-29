import { DEFAULT_ORG_ID } from '../database';
import { getDatabaseDriver } from './adapter';
import { getPostgresPool, withTenantTransaction } from './postgres';

/**
 * Fast batched backfill populating baseline `sensor_readings` and `sensor_rollups_hourly`
 * into Supabase PostgreSQL when `sensor_readings` is empty (so asset charts, DGA, and
 * India Grid Intelligence display live Postgres time-series immediately).
 */
export async function backfillSampleReadingsIfEmpty(): Promise<{ backfilled: boolean; readings: number; rollups: number }> {
  if (getDatabaseDriver() !== 'postgres') {
    return { backfilled: false, readings: 0, rollups: 0 };
  }

  const pool = await getPostgresPool();
  const countRes = await pool.query<{ c: string | number }>('SELECT COUNT(*) as c FROM sensor_readings');
  if (Number(countRes.rows[0]?.c ?? 0) > 0) {
    return { backfilled: false, readings: 0, rollups: 0 };
  }

  const result = await withTenantTransaction(DEFAULT_ORG_ID, async (client) => {
    const assetsRes = await client.query<{ asset_id: string; health_status: string }>(
      "SELECT asset_id, health_status FROM assets WHERE organisation_id = $1 AND asset_type IN ('Transformer','Feeder','Substation') ORDER BY asset_id ASC LIMIT 60",
      [DEFAULT_ORG_ID]
    );
    const assets = assetsRes.rows;
    if (assets.length === 0) return { readings: 0, rollups: 0 };

    const nowMs = Date.now();
    const readingRows: unknown[][] = [];
    const rollupRows: unknown[][] = [];

    for (let aIdx = 0; aIdx < assets.length; aIdx++) {
      const asset = assets[aIdx];
      const stressed = asset.health_status === 'CRITICAL' || asset.health_status === 'WARNING';

      for (let h = 11; h >= 0; h--) {
        const tsDate = new Date(nowMs - h * 3600_000);
        tsDate.setUTCMinutes(0, 0, 0);
        const iso = tsDate.toISOString();
        const drift = stressed ? (11 - h) * 0.4 : 0;

        const temp = Number(((stressed ? 41 : 34) + (aIdx % 5) + drift * 0.4).toFixed(1));
        const oilTemp = Number(((stressed ? 82 : 63) + (aIdx % 7) + drift).toFixed(1));
        const hotspot = Number((oilTemp + (stressed ? 14 : 9)).toFixed(1));
        const winding = Number((oilTemp + (stressed ? 10 : 6)).toFixed(1));
        const load = Number((Math.min(118, (stressed ? 86 : 58) + ((aIdx + h) % 12))).toFixed(1));
        const pf = Number((stressed ? 0.84 : 0.94).toFixed(2));
        const unbalance = Number((stressed ? 11.2 + (aIdx % 6) : 2.8 + (aIdx % 3)).toFixed(1));
        const vUnbalance = Number((stressed ? 3.8 : 1.1).toFixed(1));
        const h2 = Number(((stressed ? 140 : 28) + (11 - h) * (stressed ? 8 : 1)).toFixed(1));

        readingRows.push([
          DEFAULT_ORG_ID,
          asset.asset_id,
          iso,
          'GOOD',
          temp,
          winding,
          hotspot,
          load,
          Number((load * 2.4).toFixed(1)),
          11.0,
          oilTemp,
          Number((stressed ? 32 : 14).toFixed(1)),
          h2,
          Number((h2 * 0.35).toFixed(1)),
          Number((stressed ? 4.2 : 0.6).toFixed(1)),
          Number((h2 * 0.22).toFixed(1)),
          Number((h2 * 0.18).toFixed(1)),
          Number((stressed ? 380 : 120).toFixed(1)),
          Number((stressed ? 2900 : 1100).toFixed(1)),
          pf,
          Number((stressed ? 6.4 : 2.3).toFixed(1)),
          unbalance,
          vUnbalance,
          Number((280 + (aIdx % 10)).toFixed(1)),
          Number((stressed ? 1.4 : 0.4).toFixed(2)),
          12 + h,
        ]);

        rollupRows.push([DEFAULT_ORG_ID, asset.asset_id, iso, 1, 0, temp, temp, load, load, oilTemp, unbalance]);
      }
    }

    // Batch insert readings in chunks of 120 rows
    const chunkSize = 120;
    for (let i = 0; i < readingRows.length; i += chunkSize) {
      const chunk = readingRows.slice(i, i + chunkSize);
      const params: unknown[] = [];
      const tuples = chunk.map((r) => `(${r.map((v) => { params.push(v); return `$${params.length}`; }).join(',')})`);
      await client.query(
        `INSERT INTO sensor_readings (
           organisation_id, asset_id, timestamp, quality_flag, temperature, winding_temperature,
           hotspot_temperature, load_percent, current_a, voltage_kv, oil_temperature, oil_moisture,
           hydrogen, methane, acetylene, ethylene, ethane, carbon_monoxide, carbon_dioxide,
           power_factor, harmonic_distortion, current_unbalance, voltage_unbalance,
           bushing_capacitance, bushing_tandelta, tap_changer_operations
         ) VALUES ${tuples.join(',')}`,
        params
      );
    }

    for (let i = 0; i < rollupRows.length; i += chunkSize) {
      const chunk = rollupRows.slice(i, i + chunkSize);
      const params: unknown[] = [];
      const tuples = chunk.map((r) => `(${r.map((v) => { params.push(v); return `$${params.length}`; }).join(',')})`);
      await client.query(
        `INSERT INTO sensor_rollups_hourly (
           organisation_id, asset_id, bucket_hour, reading_count, bad_count,
           avg_temperature, max_temperature, avg_load_percent, max_load_percent,
           avg_oil_temperature, avg_unbalance
         ) VALUES ${tuples.join(',')}
         ON CONFLICT (organisation_id, asset_id, bucket_hour) DO NOTHING`,
        params
      );
    }

    return { readings: readingRows.length, rollups: rollupRows.length };
  });

  console.log('[BACKFILL-PG] Populated baseline readings & hourly rollups:', result);
  return { backfilled: result.readings > 0, ...result };
}
