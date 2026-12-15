import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

type ScryptOpts = { N: number; r: number; p: number; maxmem: number };
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: ScryptOpts) => Promise<Buffer>;

// scrypt (built in to Node, memory-hard). Stored as: scrypt$N$r$p$salt$hash
const N = 2 ** 15, R = 8, P = 1, LEN = 64, MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(pw: string) {
  if (pw.length < 8) throw new Error('Password must be at least 8 characters');
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, LEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

/** Always does the same work, even for an unknown account, so timing does not reveal which emails exist. */
export async function verifyPassword(pw: string, stored: string | null | undefined) {
  const dummy = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(LEN).toString('base64')}`;
  const [, n, r, p, salt, hash] = (stored ?? dummy).split('$');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), LEN, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
  const want = Buffer.from(hash, 'base64');
  return !!stored && got.length === want.length && timingSafeEqual(got, want);
}
