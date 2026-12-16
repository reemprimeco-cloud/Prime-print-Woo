import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/types.ts';

export const tokenHash = (t: string) =>
  createHash('sha256').update(t).digest('hex');
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
export type SessionOwner = { customerId: number } | { staffId: number };

/** The browser gets a random token; the database keeps only its hash, so a database leak does not leak sessions. */
export async function createSession(db: Db, owner: SessionOwner, ttlDays: number, userAgent?: string | null, now = new Date()) {
  const token = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions (customer_id, staff_id, token_hash, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5)', [
    'customerId' in owner ? owner.customerId : null,
    'staffId' in owner ? owner.staffId : null,
    hash(token), userAgent?.slice(0, 200) ?? null, new Date(now.getTime() + ttlDays * 86400_000),
  ]);
  return token;
}

export async function findSession(db: Db, token: string | undefined, kind: 'customer' | 'staff', now = new Date()) {
  if (!token) return null;
  const s = (await db.query<{ customer_id: number | null; staff_id: number | null }>('SELECT customer_id, staff_id FROM sessions WHERE token_hash = $1 AND expires_at > $2', [hash(token), now])).rows[0];
  if (!s) return null;
  if (kind === 'customer' && s.customer_id) return { customerId: s.customer_id };
  if (kind === 'staff' && s.staff_id) return { staffId: s.staff_id };
  return null;
}

export const destroySession = (db: Db, token: string) => db.query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
