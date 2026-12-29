import 'dotenv/config';
import crypto from 'crypto';
import { DEFAULT_ORG_ID } from '../database';
import { getDatabaseDriver } from './adapter';
import { closePostgresPool, getPostgresPool, withTenantTransaction } from './postgres';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

async function batchInsert(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  table: string,
  columns: string[],
  rows: unknown[][],
  conflictClause: string
): Promise<void> {
  if (rows.length === 0) return;
  const cols = columns.join(', ');
  const params: unknown[] = [];
  const tuples = rows.map((row) => {
    const placeholders = row.map((val) => {
      params.push(val);
      return `$${params.length}`;
    });
    return `(${placeholders.join(',')})`;
  });
  await client.query(`INSERT INTO ${table} (${cols}) VALUES ${tuples.join(',')} ${conflictClause}`, params);
}

/**
 * Idempotent PostgreSQL / Supabase seed routine.
 * Only populates tables when `organisations` is empty (safe on every boot).
 * Reads the initial user password strictly from DEMO_USER_PASSWORD.
 */
export async function seedPostgresIfEmpty(): Promise<{ seeded: boolean; counts?: Record<string, number> }> {
  if (getDatabaseDriver() !== 'postgres') {
    return { seeded: false };
  }

  const pool = await getPostgresPool();
  const existing = await pool.query<{ c: string | number }>('SELECT COUNT(*) as c FROM organisations');
  if (Number(existing.rows[0]?.c ?? 0) > 0) {
    return { seeded: false };
  }

  const seedPassword = process.env.DEMO_USER_PASSWORD?.trim();
  if (!seedPassword) {
    console.warn('[SEED-PG] Skipping auto-seed: DEMO_USER_PASSWORD is not set.');
    return { seeded: false };
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(seedPassword);

  await pool.query(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ($1, 'GridGuard Demo Utility', 'gridguard-demo', 'PILOT', 'ap-south-1', 'ACTIVE', $2)
     ON CONFLICT (organisation_id) DO NOTHING`,
    [DEFAULT_ORG_ID, now]
  );

  const counts = await withTenantTransaction(DEFAULT_ORG_ID, async (client) => {
    await batchInsert(
      client,
      'users',
      ['id', 'organisation_id', 'name', 'email', 'password_hash', 'role', 'region', 'created_at'],
      [
        ['USR-ADMIN-01', DEFAULT_ORG_ID, 'Pal Ghori', 'admin@gridguard.in', passwordHash, 'ADMIN', 'Gujarat West Circle', now],
        ['USR-OP-02', DEFAULT_ORG_ID, 'Aarav Mehta', 'operator@gridguard.in', passwordHash, 'OPERATOR', 'Ahmedabad 33kV Zone', now],
        ['USR-FE-03', DEFAULT_ORG_ID, 'Rohan Patel', 'field@gridguard.in', passwordHash, 'FIELD_ENGINEER', 'Substation North', now],
      ],
      'ON CONFLICT (email) DO NOTHING'
    );

    const { initializeDatabase, getDb } = await import('../database');
    initializeDatabase();
    const sqlite = getDb();

    const substations = sqlite.prepare('SELECT * FROM substations').all() as any[];
    await batchInsert(
      client,
      'substations',
      ['substation_id', 'organisation_id', 'name', 'latitude', 'longitude', 'region', 'zone', 'voltage_level', 'importance', 'connected_feeders', 'redundancy'],
      substations.map((s) => [s.substation_id, DEFAULT_ORG_ID, s.name, s.latitude, s.longitude, s.region, s.zone, s.voltage_level, s.importance, s.connected_feeders, s.redundancy]),
      'ON CONFLICT (substation_id) DO NOTHING'
    );

    const assets = sqlite.prepare('SELECT * FROM assets').all() as any[];
    await batchInsert(
      client,
      'assets',
      [
        'asset_id', 'organisation_id', 'substation_id', 'asset_name', 'asset_type', 'manufacturer', 'model', 'serial_number',
        'installation_date', 'commissioning_date', 'latitude', 'longitude', 'region', 'zone', 'rated_power_mva', 'voltage_level',
        'criticality', 'customers_served', 'critical_load', 'maintenance_status', 'health_status', 'last_inspection',
        'last_maintenance', 'next_scheduled_maintenance',
      ],
      assets.map((a) => [
        a.asset_id, DEFAULT_ORG_ID, a.substation_id, a.asset_name, a.asset_type, a.manufacturer, a.model, a.serial_number,
        a.installation_date, a.commissioning_date, a.latitude, a.longitude, a.region, a.zone, a.rated_power_mva, a.voltage_level,
        a.criticality, a.customers_served, a.critical_load, a.maintenance_status, a.health_status, a.last_inspection,
        a.last_maintenance, a.next_scheduled_maintenance,
      ]),
      'ON CONFLICT (asset_id) DO NOTHING'
    );

    const crews = sqlite.prepare('SELECT * FROM crews').all() as any[];
    await batchInsert(
      client,
      'crews',
      ['crew_id', 'organisation_id', 'crew_name', 'skills', 'base_latitude', 'base_longitude', 'base_location', 'availability', 'shift', 'status', 'capacity'],
      crews.map((c) => [c.crew_id, DEFAULT_ORG_ID, c.crew_name, c.skills, c.base_latitude, c.base_longitude, c.base_location, c.availability, c.shift, c.status, c.capacity]),
      'ON CONFLICT (crew_id) DO NOTHING'
    );

    const alerts = sqlite.prepare('SELECT * FROM alerts').all() as any[];
    await batchInsert(
      client,
      'alerts',
      ['alert_id', 'organisation_id', 'asset_id', 'timestamp', 'alert_type', 'severity', 'title', 'message', 'status', 'acknowledged_by', 'resolved_at'],
      alerts.map((al) => [al.alert_id, DEFAULT_ORG_ID, al.asset_id, al.timestamp, al.alert_type, al.severity, al.title, al.message, al.status, al.acknowledged_by, al.resolved_at]),
      'ON CONFLICT (alert_id) DO NOTHING'
    );

    const wos = sqlite.prepare('SELECT * FROM work_orders').all() as any[];
    await batchInsert(
      client,
      'work_orders',
      ['work_order_id', 'organisation_id', 'asset_id', 'type', 'priority', 'created_at', 'recommended_by', 'assigned_crew', 'status', 'due_date', 'notes', 'resolution', 'completed_at'],
      wos.map((w) => [w.work_order_id, DEFAULT_ORG_ID, w.asset_id, w.type, w.priority, w.created_at, w.recommended_by, w.assigned_crew, w.status, w.due_date, w.notes, w.resolution, w.completed_at]),
      'ON CONFLICT (work_order_id) DO NOTHING'
    );

    const incidents = sqlite.prepare('SELECT * FROM incidents').all() as any[];
    await batchInsert(
      client,
      'incidents',
      ['incident_id', 'organisation_id', 'asset_id', 'timestamp', 'incident_type', 'severity', 'duration_hours', 'root_cause', 'weather_condition', 'load_condition', 'maintenance_before', 'resolution', 'downtime_hours', 'customers_affected'],
      incidents.map((i) => [i.incident_id, DEFAULT_ORG_ID, i.asset_id, i.timestamp, i.incident_type, i.severity, i.duration_hours, i.root_cause, i.weather_condition, i.load_condition, Boolean(i.maintenance_before), i.resolution, i.downtime_hours, i.customers_affected]),
      'ON CONFLICT (incident_id) DO NOTHING'
    );

    const thresholds = sqlite.prepare('SELECT * FROM thresholds').all() as any[];
    await batchInsert(
      client,
      'thresholds',
      ['organisation_id', 'asset_type', 'sensor_field', 'watch_low', 'watch_high', 'warning_low', 'warning_high', 'critical_low', 'critical_high', 'unit'],
      thresholds.map((t) => [DEFAULT_ORG_ID, t.asset_type, t.sensor_field, t.watch_low, t.watch_high, t.warning_low, t.warning_high, t.critical_low, t.critical_high, t.unit]),
      'ON CONFLICT (organisation_id, asset_type, sensor_field) DO NOTHING'
    );

    return {
      organisations: 1,
      users: 3,
      substations: substations.length,
      assets: assets.length,
      crews: crews.length,
      alerts: alerts.length,
      work_orders: wos.length,
      incidents: incidents.length,
      thresholds: thresholds.length,
    };
  });

  console.log('[SEED-PG] Synced empty Postgres database:', counts);
  return { seeded: true, counts };
}

async function main() {
  const result = await seedPostgresIfEmpty();
  if (!result.seeded) {
    console.log('[SEED-PG] No seeding needed (either DATABASE_URL is unset or organisations already populated).');
  }
  await closePostgresPool();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[SEED-PG] Failed:', err);
    process.exit(1);
  });
}
