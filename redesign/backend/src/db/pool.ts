import pg from 'pg';
import type { Db } from './types.ts';

// NUMERIC columns come back as strings by default; the app wants numbers (KWD has 3 decimals, safe in a double).
pg.types.setTypeParser(1700, v => Number(v));
pg.types.setTypeParser(20, v => Number(v));   // bigint ids

export const createPool = (url: string) => new pg.Pool({ connectionString: url, max: 10 });

/** Runs `fn` in one transaction: commits on success, rolls back on any error. */
export async function withTx<T>(pool: pg.Pool, fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c as unknown as Db);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
