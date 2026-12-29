import 'dotenv/config';
import crypto from 'crypto';
import { DEFAULT_ORG_ID } from '../database';
import { closePostgresPool, getPostgresPool, withTenantTransaction } from './postgres';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Idempotent PostgreSQL / Supabase seed script.
 * Copies the baseline demo organisation, RBAC accounts (password read strictly from
 * DEMO_USER_PASSWORD), and synthetic utility fleet records from local SQLite into Postgres.
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." DEMO_USER_PASSWORD="..." npm run seed:pg
 */
async function main() {
  const seedPassword = process.env.DEMO_USER_PASSWORD?.trim();
  if (!seedPassword) {
    throw new Error('DEMO_USER_PASSWORD environment variable is required to seed Postgres users.');
  }

  const pool = await getPostgresPool();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(seedPassword);

  await pool.query(
    `INSERT INTO organisations (organisation_id, name, slug, plan, data_region, status, created_at)
     VALUES ($1, 'GridGuard Demo Utility', 'gridguard-demo', 'PILOT', 'ap-south-1', 'ACTIVE', $2)
     ON CONFLICT (organisation_id) DO NOTHING`,
    [DEFAULT_ORG_ID, now]
  );

  await withTenantTransaction(DEFAULT_ORG_ID, async (client) => {
    const users = [
      ['USR-ADMIN-01', 'Pal Ghori', 'admin@gridguard.in', 'ADMIN', 'Gujarat West Circle'],
      ['USR-OP-02', 'Aarav Mehta', 'operator@gridguard.in', 'OPERATOR', 'Ahmedabad 33kV Zone'],
      ['USR-FE-03', 'Rohan Patel', 'field@gridguard.in', 'FIELD_ENGINEER', 'Substation North'],
    ];
    for (const [id, name, email, role, region] of users) {
      await client.query(
        `INSERT INTO users (id, organisation_id, name, email, password_hash, role, region, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (email) DO NOTHING`,
        [id, DEFAULT_ORG_ID, name, email, passwordHash, role, region, now]
      );
    }

    const { initializeDatabase, getDb } = await import('../database');
    initializeDatabase();
    const sqlite = getDb();

    const substations = sqlite.prepare('SELECT * FROM substations').all() as any[];
    for (const s of substations) {
      await client.query(
        `INSERT INTO substations (substation_id, organisation_id, name, latitude, longitude, region, zone, voltage_level, importance, connected_feeders, redundancy)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (substation_id) DO NOTHING`,
        [s.substation_id, DEFAULT_ORG_ID, s.name, s.latitude, s.longitude, s.region, s.zone, s.voltage_level, s.importance, s.connected_feeders, s.redundancy]
      );
    }

    const assets = sqlite.prepare('SELECT * FROM assets').all() as any[];
    for (const a of assets) {
      await client.query(
        `INSERT INTO assets (
           asset_id, organisation_id, substation_id, asset_name, asset_type, manufacturer, model, serial_number,
           installation_date, commissioning_date, latitude, longitude, region, zone, rated_power_mva, voltage_level,
           criticality, customers_served, critical_load, maintenance_status, health_status, last_inspection,
           last_maintenance, next_scheduled_maintenance
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24
         ) ON CONFLICT (asset_id) DO NOTHING`,
        [
          a.asset_id, DEFAULT_ORG_ID, a.substation_id, a.asset_name, a.asset_type, a.manufacturer, a.model, a.serial_number,
          a.installation_date, a.commissioning_date, a.latitude, a.longitude, a.region, a.zone, a.rated_power_mva, a.voltage_level,
          a.criticality, a.customers_served, a.critical_load, a.maintenance_status, a.health_status, a.last_inspection,
          a.last_maintenance, a.next_scheduled_maintenance,
        ]
      );
    }

    const crews = sqlite.prepare('SELECT * FROM crews').all() as any[];
    for (const c of crews) {
      await client.query(
        `INSERT INTO crews (crew_id, organisation_id, crew_name, skills, base_latitude, base_longitude, base_location, availability, shift, status, capacity)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (crew_id) DO NOTHING`,
        [c.crew_id, DEFAULT_ORG_ID, c.crew_name, c.skills, c.base_latitude, c.base_longitude, c.base_location, c.availability, c.shift, c.status, c.capacity]
      );
    }

    const alerts = sqlite.prepare('SELECT * FROM alerts').all() as any[];
    for (const al of alerts) {
      await client.query(
        `INSERT INTO alerts (alert_id, organisation_id, asset_id, timestamp, alert_type, severity, title, message, status, acknowledged_by, resolved_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (alert_id) DO NOTHING`,
        [al.alert_id, DEFAULT_ORG_ID, al.asset_id, al.timestamp, al.alert_type, al.severity, al.title, al.message, al.status, al.acknowledged_by, al.resolved_at]
      );
    }

    const wos = sqlite.prepare('SELECT * FROM work_orders').all() as any[];
    for (const w of wos) {
      await client.query(
        `INSERT INTO work_orders (work_order_id, organisation_id, asset_id, type, priority, created_at, recommended_by, assigned_crew, status, due_date, notes, resolution, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (work_order_id) DO NOTHING`,
        [w.work_order_id, DEFAULT_ORG_ID, w.asset_id, w.type, w.priority, w.created_at, w.recommended_by, w.assigned_crew, w.status, w.due_date, w.notes, w.resolution, w.completed_at]
      );
    }

    const incidents = sqlite.prepare('SELECT * FROM incidents').all() as any[];
    for (const i of incidents) {
      await client.query(
        `INSERT INTO incidents (incident_id, organisation_id, asset_id, timestamp, incident_type, severity, duration_hours, root_cause, weather_condition, load_condition, maintenance_before, resolution, downtime_hours, customers_affected)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (incident_id) DO NOTHING`,
        [i.incident_id, DEFAULT_ORG_ID, i.asset_id, i.timestamp, i.incident_type, i.severity, i.duration_hours, i.root_cause, i.weather_condition, i.load_condition, Boolean(i.maintenance_before), i.resolution, i.downtime_hours, i.customers_affected]
      );
    }

    const thresholds = sqlite.prepare('SELECT * FROM thresholds').all() as any[];
    for (const t of thresholds) {
      await client.query(
        `INSERT INTO thresholds (organisation_id, asset_type, sensor_field, watch_low, watch_high, warning_low, warning_high, critical_low, critical_high, unit)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (organisation_id, asset_type, sensor_field) DO NOTHING`,
        [DEFAULT_ORG_ID, t.asset_type, t.sensor_field, t.watch_low, t.watch_high, t.warning_low, t.warning_high, t.critical_low, t.critical_high, t.unit]
      );
    }

    console.log(
      `[SEED-PG] Synced org=${DEFAULT_ORG_ID} substations=${substations.length} assets=${assets.length} crews=${crews.length} alerts=${alerts.length} work_orders=${wos.length} incidents=${incidents.length} thresholds=${thresholds.length}`
    );
  });

  await closePostgresPool();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[SEED-PG] Failed:', err);
    process.exit(1);
  });
}
