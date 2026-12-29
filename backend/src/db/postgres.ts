import fs from 'fs';
import path from 'path';

export interface PostgresQueryResult<T = Record<string, any>> {
  rows: T[];
  rowCount: number;
}

export interface PostgresClientLike {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<PostgresQueryResult<T>>;
  release(): void;
}

export interface PostgresPoolLike {
  query<T = Record<string, any>>(text: string, params?: unknown[]): Promise<PostgresQueryResult<T>>;
  connect(): Promise<PostgresClientLike>;
  end(): Promise<void>;
}

let pgPool: PostgresPoolLike | null = null;

/**
 * Dynamically initializes a PostgreSQL / TimescaleDB pool when DATABASE_URL is configured.
 * Keeps `pg` optional at compile time so local SQLite development & CI stay zero-overhead
 * until you install `pg` and point DATABASE_URL at your Postgres cluster.
 */
export async function getPostgresPool(): Promise<PostgresPoolLike> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Configure DATABASE_URL to use the PostgreSQL adapter.');
  }
  if (!pgPool) {
    let pgModule: any;
    try {
      // Dynamic require avoids hard build failure before `npm install pg` is run.
      pgModule = require('pg');
    } catch {
      throw new Error(
        'PostgreSQL driver "pg" is not installed. Run `npm install pg @types/pg` inside backend/ to enable DATABASE_URL.'
      );
    }
    const { Pool } = pgModule;
    const isLocal = /@(localhost|127\.0\.0\.1|timescaledb)(:|\/|$)/i.test(connectionString);
    const useSsl = process.env.PG_SSL === 'true' || (!isLocal && process.env.PG_SSL !== 'false');
    pgPool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 20),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ...(useSsl ? { ssl: { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true' } } : {}),
    }) as PostgresPoolLike;
  }
  return pgPool;
}

/**
 * Runs a tenant-scoped callback inside a PostgreSQL transaction with
 * `SET LOCAL app.current_org_id = <orgId>` so RLS policies enforce isolation in the DB itself.
 */
export async function withTenantTransaction<T>(
  organisationId: string,
  fn: (client: PostgresClientLike) => Promise<T>
): Promise<T> {
  const pool = await getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_org_id', $1, true)", [organisationId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Applies all ordered SQL migration files in `backend/db/postgres/` idempotently.
 */
export async function runPostgresMigrations(migrationsDir?: string): Promise<string[]> {
  const dir = migrationsDir || path.join(__dirname, '..', '..', 'db', 'postgres');
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .sort();

  const pool = await getPostgresPool();
  const applied: string[] = [];
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await pool.query(sql);
    applied.push(file);
  }
  return applied;
}

export async function closePostgresPool(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}
