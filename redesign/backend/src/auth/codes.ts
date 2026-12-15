import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db } from '../db/types.ts';

export type AuthErrorCode = 'RATE_LIMIT' | 'INVALID_CODE' | 'INVALID_LOGIN' | 'INVALID_TOKEN' | 'UNAUTHENTICATED';
export class AuthError extends Error {
  code: AuthErrorCode;
  constructor(code: AuthErrorCode, message: string) { super(message); this.code = code; }
}
const TTL_MS = 10 * 60 * 1000, MAX_PER_HOUR = 5, MAX_ATTEMPTS = 5;
const mac = (pepper: string, email: string, code: string) => createHmac('sha256', pepper).update(`${email}:${code}`).digest('hex');

/** Creates a 6-digit sign-in code. Only a keyed hash is stored. The caller emails the returned code. */
export async function requestLoginCode(db: Db, pepper: string, email: string, ip: string | null, now = new Date()) {
  const since = new Date(now.getTime() - 3600_000);
  const recent = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM login_codes WHERE email = $1 AND created_at > $2', [email, since])).rows[0].n;
  if (recent >= MAX_PER_HOUR) throw new AuthError('RATE_LIMIT', 'Too many codes requested. Try again later.');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.query('INSERT INTO login_codes (email, code_hash, expires_at, ip) VALUES ($1,$2,$3,$4)', [email, mac(pepper, email, code), new Date(now.getTime() + TTL_MS), ip]);
  return code;
}

/**
 * True once, for the newest unused, unexpired code. Five wrong tries burn it.
 * It returns false instead of throwing on purpose: the caller must COMMIT after a wrong guess so the attempt is counted
 * (a thrown error would roll the counter back and the limit would never trigger). The caller raises the error afterwards.
 */
export async function verifyLoginCode(db: Db, pepper: string, email: string, code: string, now = new Date()): Promise<boolean> {
  const row = (await db.query<{ id: number; code_hash: string; attempts: number }>(
    'SELECT id, code_hash, attempts FROM login_codes WHERE email = $1 AND used_at IS NULL AND expires_at > $2 ORDER BY created_at DESC LIMIT 1 FOR UPDATE', [email, now])).rows[0];
  if (!row || row.attempts >= MAX_ATTEMPTS) return false;
  await db.query('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
  const a = Buffer.from(mac(pepper, email, code)), b = Buffer.from(row.code_hash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  await db.query('UPDATE login_codes SET used_at = $2 WHERE id = $1', [row.id, now]);
  return true;
}
export const invalidCode = () => new AuthError('INVALID_CODE', 'That code is not valid. Ask for a new one.');
