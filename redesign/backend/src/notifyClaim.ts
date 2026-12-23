import type { Pool } from 'pg';

/**
 * Takes one queued message for sending. The return page, the webhook and the scheduler can all flush at the same moment;
 * only one of them gets the row, so the customer never receives it twice. A sender that died is replaced after 5 minutes.
 */
export async function claimNotification(pool: Pool, id: number): Promise<boolean> {
  const r = await pool.query(
    `UPDATE notifications SET error = 'sending ' || extract(epoch FROM now())::bigint
      WHERE id = $1 AND status = 'queued'
        AND CASE WHEN error ~ '^sending [0-9]+$' THEN split_part(error, ' ', 2)::bigint < extract(epoch FROM now()) - 300 ELSE true END`, [id]);
  return r.rowCount === 1;
}
