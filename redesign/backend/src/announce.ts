import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import type { Mail } from './mail/templates.ts';

/**
 * One-off announcement emails to past customers (for example "the new website is live").
 * Recipients are stored per announcement with a status, and a batch is sent each day so the
 * email provider's daily limit always leaves room for order emails. Everyone can unsubscribe;
 * an unsubscribed address never gets another announcement (order emails are not affected).
 */
export const DAILY_CAP = Math.max(1, Number(process.env.ANNOUNCE_DAILY_CAP) || 50);   // the email account's daily limit leaves room for order emails

export const unsubToken = (secret: string, email: string) => createHmac('sha256', secret).update(`unsub:${email.trim().toLowerCase()}`).digest('base64url');
export function unsubOk(secret: string, email: string, token: string) {
  const a = Buffer.from(unsubToken(secret, email)), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
export const unsubUrl = (siteUrl: string, secret: string, email: string) =>
  `${siteUrl.replace(/\/$/, '')}/unsubscribe?e=${encodeURIComponent(email.trim().toLowerCase())}&t=${unsubToken(secret, email)}`;

export type AnnounceDeps = { pool: Pool; send: (to: string, mail: Mail) => Promise<string>; build: (r: { email: string; name: string | null; unsubscribe: string }) => Mail; siteUrl: string; secret: string };

/** Sends the next batch of a released announcement, up to what is left of today's allowance (Kuwait day). */
export async function sendAnnouncementBatch(d: AnnounceDeps, slug: string, cap = DAILY_CAP) {
  const a = (await d.pool.query<{ id: number; released: boolean }>('SELECT id, released FROM announcements WHERE slug = $1', [slug])).rows[0];
  if (!a) return { slug, skipped: 'unknown' as const, sent: 0, failed: 0, left: 0 };
  if (!a.released) return { slug, skipped: 'not_released' as const, sent: 0, failed: 0, left: await left(d.pool, a.id) };
  const today = (await d.pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM announcement_recipients WHERE status = 'sent' AND (sent_at AT TIME ZONE 'Asia/Kuwait')::date = (now() AT TIME ZONE 'Asia/Kuwait')::date")).rows[0].n;
  const room = Math.max(0, cap - today);
  // Anyone who unsubscribed in the meantime is skipped, never emailed.
  await d.pool.query("UPDATE announcement_recipients r SET status = 'skipped', error = 'unsubscribed' WHERE r.announcement_id = $1 AND r.status = 'pending' AND EXISTS (SELECT 1 FROM email_suppressions s WHERE s.email = r.email)", [a.id]);
  const due = room ? (await d.pool.query<{ id: number; email: string; name: string | null }>(
    "SELECT id, email::text AS email, name FROM announcement_recipients WHERE announcement_id = $1 AND status = 'pending' ORDER BY id LIMIT $2", [a.id, room])).rows : [];
  let sent = 0, failed = 0;
  for (const r of due) {
    try {
      const id = await d.send(r.email, d.build({ email: r.email, name: r.name, unsubscribe: unsubUrl(d.siteUrl, d.secret, r.email) }));
      await d.pool.query("UPDATE announcement_recipients SET status = 'sent', sent_at = now(), provider_id = $2, error = NULL WHERE id = $1", [r.id, id]);
      sent++;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      if (/HTTP 429/.test(msg)) break;   // the provider's daily limit is reached: try again tomorrow, nothing is marked failed
      await d.pool.query("UPDATE announcement_recipients SET status = 'failed', error = $2 WHERE id = $1", [r.id, msg]);
      failed++;
    }
  }
  return { slug, sent, failed, left: await left(d.pool, a.id) };
}

async function left(pool: Pool, id: number) {
  return (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM announcement_recipients WHERE announcement_id = $1 AND status = 'pending'", [id])).rows[0].n;
}

export async function announcementStatus(pool: Pool) {
  return (await pool.query(
    `SELECT a.slug, a.released, a.created_at,
            count(r.*) FILTER (WHERE r.status = 'pending')::int AS pending, count(r.*) FILTER (WHERE r.status = 'sent')::int AS sent,
            count(r.*) FILTER (WHERE r.status = 'failed')::int AS failed, count(r.*) FILTER (WHERE r.status = 'skipped')::int AS skipped
       FROM announcements a LEFT JOIN announcement_recipients r ON r.announcement_id = a.id GROUP BY a.id ORDER BY a.id DESC`)).rows;
}
