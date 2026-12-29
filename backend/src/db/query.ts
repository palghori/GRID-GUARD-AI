import { getDb } from '../database';
import { getDatabaseDriver } from './adapter';
import { getPostgresPool, withTenantTransaction } from './postgres';

/**
 * Converts SQLite-style `?` positional placeholders into PostgreSQL `$1, $2, ...`
 * while ignoring `?` characters inside single-quoted string literals.
 */
export function toPostgresPlaceholders(sql: string): string {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
      continue;
    }
    if (ch === '?' && !inSingleQuote) {
      idx += 1;
      out += `$${idx}`;
      continue;
    }
    out += ch;
  }

  return out;
}

export async function queryAll<T = Record<string, any>>(
  sql: string,
  params: unknown[] = [],
  organisationId?: string
): Promise<T[]> {
  if (getDatabaseDriver() === 'postgres') {
    const pgSql = toPostgresPlaceholders(sql);
    if (organisationId) {
      return withTenantTransaction(organisationId, async (client) => {
        const res = await client.query<T>(pgSql, params);
        return res.rows;
      });
    }
    const pool = await getPostgresPool();
    const res = await pool.query<T>(pgSql, params);
    return res.rows;
  }

  return getDb().prepare(sql).all(...params) as T[];
}

export async function queryOne<T = Record<string, any>>(
  sql: string,
  params: unknown[] = [],
  organisationId?: string
): Promise<T | null> {
  const rows = await queryAll<T>(sql, params, organisationId);
  return rows[0] ?? null;
}

export async function execute(
  sql: string,
  params: unknown[] = [],
  organisationId?: string
): Promise<{ changes: number }> {
  if (getDatabaseDriver() === 'postgres') {
    const pgSql = toPostgresPlaceholders(sql);
    if (organisationId) {
      return withTenantTransaction(organisationId, async (client) => {
        const res = await client.query(pgSql, params);
        return { changes: res.rowCount ?? 0 };
      });
    }
    const pool = await getPostgresPool();
    const res = await pool.query(pgSql, params);
    return { changes: res.rowCount ?? 0 };
  }

  const info = getDb().prepare(sql).run(...params);
  return { changes: info.changes };
}

/**
 * Normalizes Postgres BIGINT/COUNT string values safely into JS numbers.
 */
export function toCount(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}
