import type { Pool } from 'pg';
import type { Settings } from '../settings.ts';
import { LOGO_CID, LOGO_PNG_BASE64 } from './logo.ts';
import { loginCodeMail, orderMail, type Lang, type Mail } from './templates.ts';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;   // eslint-disable-line @typescript-eslint/no-explicit-any

/** Sends through Resend with the key saved in the admin page. Without a key it fails (or, on the test site only, prints sign-in codes to the log). */
export function createMailer(o: { settings: Settings; siteUrl: string; pool: Pool; fetchImpl?: FetchLike; logCodes?: boolean }) {
  const f: FetchLike = o.fetchImpl ?? (fetch as never);
  async function send(to: string, mail: Mail): Promise<string> {
    const v = await o.settings.values('resend');
    if (!v.api_key) throw new Error('Email is not set up yet');
    const r = await f('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${v.api_key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: v.from || 'Prime Printing <sales@primekw.net>', to: [to], reply_to: 'sales@primekw.net', subject: mail.subject, html: mail.html, text: mail.text, attachments: [{ filename: 'prime-logo.png', content: LOGO_PNG_BASE64, content_id: LOGO_CID }] }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`Email provider refused the message (HTTP ${r.status}${j?.message ? `: ${String(j.message).slice(0, 120)}` : ''})`);
    return String(j?.id ?? '');
  }
  return {
    send,
    async sendLoginCode(email: string, code: string, lang: Lang) {
      if (!(await o.settings.get('resend', 'api_key'))) {
        if (o.logCodes) { console.log(`[test-site] sign-in code for ${email}: ${code}`); return; }
        throw new Error('No email sender configured');
      }
      await send(email, loginCodeMail(lang, o.siteUrl, code));
    },
    /** Sends what the order flow queued (payment received, proof ready, ready, out for delivery, delivered). Safe to call often. */
    async flush(limit = 25) {
      if (!(await o.settings.get('resend', 'api_key'))) return { sent: 0, failed: 0 };
      const rows = (await o.pool.query<{ id: number; template: string; language: Lang; number: string; token: string; name: string; email: string | null }>(
        `SELECT n.id, n.template, n.language, o.number, o.access_token AS token, o.contact_name AS name, coalesce(o.guest_email::text, c.email::text) AS email
           FROM notifications n JOIN orders o ON o.id = n.order_id LEFT JOIN customers c ON c.id = o.customer_id
          WHERE n.status = 'queued' AND n.channel IN ('email', 'whatsapp') ORDER BY n.id LIMIT $1`, [limit])).rows;
      let sent = 0, failed = 0;
      for (const r of rows) {
        const mail = r.email ? orderMail(r.template, r.language, o.siteUrl, { number: r.number, token: r.token, name: r.name }) : null;
        if (!mail || !r.email) { await o.pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, r.email ? 'unknown template' : 'no email address']); failed++; continue; }
        try { const ref = await send(r.email, mail); await o.pool.query("UPDATE notifications SET status = 'sent', channel = 'email', provider_ref = $2 WHERE id = $1", [r.id, ref]); sent++; }
        catch (e) { await o.pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, (e instanceof Error ? e.message : 'failed').slice(0, 300)]); failed++; }
      }
      return { sent, failed };
    },
  };
}
export type AppMailer = ReturnType<typeof createMailer>;
