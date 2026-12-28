import { getDb, initializeDatabase } from '../database';
import { getPostgresPool } from './postgres';

export type DatabaseDriver = 'sqlite' | 'postgres';

/**
 * Single switch controlled by DATABASE_URL:
 * - Unset / empty -> SQLite (default for local dev & unit tests)
 * - Set (postgres:// or postgresql://) -> PostgreSQL / TimescaleDB adapter
 */
export function getDatabaseDriver(): DatabaseDriver {
  const url = process.env.DATABASE_URL?.trim();
  if (url && /^postgres(ql)?:\/\//i.test(url)) {
    return 'postgres';
  }
  return 'sqlite';
}

export async function checkDatabaseHealth(): Promise<{
  driver: DatabaseDriver;
  ok: boolean;
  error?: string;
}> {
  const driver = getDatabaseDriver();
  if (driver === 'postgres') {
    try {
      const pool = await getPostgresPool();
      await pool.query('SELECT 1');
      return { driver, ok: true };
    } catch (err) {
      return {
        driver,
        ok: false,
        error: err instanceof Error ? err.message : 'PostgreSQL health check failed',
      };
    }
  }

  try {
    initializeDatabase();
    getDb().prepare('SELECT 1').get();
    return { driver, ok: true };
  } catch (err) {
    return {
      driver,
      ok: false,
      error: err instanceof Error ? err.message : 'SQLite health check failed',
    };
  }
}
