import { claimNotification } from '../notifyClaim.ts';
import type { Pool } from 'pg';
import type { Settings } from '../settings.ts';
import { LOGO_CID, LOGO_PNG_BASE64 } from './logo.ts';
import { loginCodeMail, orderMail, staffOrderMail, type Lang, type Mail } from './templates.ts';
import { buildInvoicePdf, loadInvoiceData } from '../invoice/pdf.ts';
import type { FileStore } from '../storage.ts';
import { ARTWORK_STATE } from '../artworkNeed.ts';
import { completedOrder, requestReviewForOrder, REVIEW_DELAY } from '../reviews.ts';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;   // eslint-disable-line @typescript-eslint/no-explicit-any

/** Sends through Resend with the key saved in the admin page. Without a key it fails (or, on the test site only, prints sign-in codes to the log). */
export function createMailer(o: { settings: Settings; siteUrl: string; pool: Pool; fetchImpl?: FetchLike; logCodes?: boolean; orderFiles?: FileStore | null; /** the files of digital products */ digitalFiles?: FileStore | null }) {
  const f: FetchLike = o.fetchImpl ?? (fetch as never);
  async function send(to: string | string[], mail: Mail): Promise<string> {
    const v = await o.settings.values('resend');
    if (!v.api_key) throw new Error('Email is not set up yet');
    const r = await f('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${v.api_key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: v.from || 'Prime Printing <sales@primekw.net>', to: Array.isArray(to) ? to : [to], reply_to: mail.replyTo || 'sales@primekw.net', subject: mail.subject, html: mail.html, text: mail.text, ...(mail.headers ? { headers: mail.headers } : {}), attachments: [{ filename: 'prime-logo.png', content: LOGO_PNG_BASE64, content_id: LOGO_CID }, ...(mail.attachments ?? [])] }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`Email provider refused the message (HTTP ${r.status}${j?.message ? `: ${String(j.message).slice(0, 120)}` : ''})`);
    return String(j?.id ?? '');
  }
  /** The customer's design files for an order, as email attachments (small ones only; big files stay in the admin). */
  async function artwork(orderId: number): Promise<{ filename: string; content: string }[] & { skipped?: string[] }> {
    if (!o.orderFiles) return [];
    const rows = (await o.pool.query<{ storage_key: string; original_name: string; size: string | null }>(
      `SELECT f.storage_key, f.original_name, f.bytes::text AS size FROM order_files f JOIN order_items i ON i.id = f.order_item_id
        WHERE i.order_id = $1 AND f.purged_at IS NULL AND f.kind = 'artwork' ORDER BY f.id LIMIT 10`, [orderId]).catch(() => ({ rows: [] as { storage_key: string; original_name: string; size: string | null }[] }))).rows;
    const out: { filename: string; content: string }[] & { skipped?: string[] } = []; let total = 0; out.skipped = [];
    for (const r of rows) {
      try {
        if (r.size && Number(r.size) > 8 * 1024 * 1024) { out.skipped.push(r.original_name); continue; }
        const res = await o.orderFiles.serve(r.storage_key, r.original_name); if (!res) continue;
        const loc = res.headers.get('location'); const file = loc ? await fetch(loc, { signal: AbortSignal.timeout(20000) }) : res;
        const buf = Buffer.from(await file.arrayBuffer());
        if (buf.length > 8 * 1024 * 1024 || total + buf.length > 18 * 1024 * 1024) { out.skipped.push(r.original_name); continue; }
        total += buf.length; out.push({ filename: r.original_name, content: buf.toString('base64') });
      } catch { /* a file that cannot be read is simply left out of the email */ }
    }
    return out;
  }
  /** Copies of the digital products bought in an order, when small enough for a mailbox (15 MB in all). The link in the email always works, whatever the size. */
  async function digitalCopies(orderId: number): Promise<{ filename: string; content: string }[]> {
    if (!o.digitalFiles) return [];
    const out: { filename: string; content: string }[] = []; let left = 15 * 1024 * 1024;
    try {
      const rows = (await o.pool.query<{ key: string; name: string | null }>(
        "SELECT DISTINCT p.digital->>'storageKey' AS key, p.digital->>'fileName' AS name FROM downloads d JOIN order_items i ON i.id = d.order_item_id JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 AND p.digital->>'storageKey' IS NOT NULL", [orderId])).rows;
      for (const r of rows) { const b = await o.digitalFiles.read(r.key, left); if (b) { left -= b.length; out.push({ filename: r.name ?? r.key.split('/').pop()!, content: b.toString('base64') }); } }
    } catch (e) { console.error('digital copy failed', e instanceof Error ? e.message : e); }
    return out;
  }
  /** The invoice PDF for an order, or null if it cannot be made (the email still goes without it). */
  async function invoice(number: string) {
    try { const d = await loadInvoiceData(o.pool, number); return d ? { d, pdf: await buildInvoicePdf(d) } : null; }
    catch (e) { console.error('invoice pdf failed', e instanceof Error ? e.message : e); return null; }
  }
  /** One "new order" email to the owners, with the invoice and the customer's design files. Never throws. */
  async function tellOwners(inv: NonNullable<Awaited<ReturnType<typeof invoice>>>): Promise<{ ok: boolean; to: string[]; error?: string }> {
    try {
      const to = (await o.pool.query<{ email: string }>("SELECT email::text AS email FROM staff WHERE active AND role = 'owner'")).rows.map(r => r.email);
      if (!to.length) return { ok: false, to, error: 'No active owner account to send to' };
      const files = await artwork(inv.d.id);
      const mail = staffOrderMail(o.siteUrl, { ...inv.d, fileNames: files.map(f => f.filename), bigFiles: files.skipped ?? [] });
      mail.attachments = [...(mail.attachments ?? []), { filename: `invoice-${inv.d.number}.pdf`, content: inv.pdf.toString('base64') }, ...files];
      await send(to, mail);
      return { ok: true, to };
    } catch (e) { console.error('owner email failed', e instanceof Error ? e.message : e); return { ok: false, to: [], error: e instanceof Error ? e.message : 'failed' }; }
  }
  return {
    send,
    /** Sends an order's emails again, on a staff member's request (for checking the emails, or when one went missing). */
    async resendOrder(number: string, who: 'customer' | 'owners' | 'both') {
      if (!(await o.settings.get('resend', 'api_key'))) return { customer: null, owners: null, error: 'Email is not set up yet' };
      const row = (await o.pool.query<{ id: number; digital: boolean; token: string; name: string; email: string | null; language: Lang | null }>(
        `SELECT o.id, (o.delivery_method::text = 'digital' AND o.stage::text = 'delivered') AS digital, o.access_token AS token, o.contact_name AS name, coalesce(o.guest_email::text, c.email::text) AS email,
                (SELECT n.language FROM notifications n WHERE n.order_id = o.id ORDER BY n.id DESC LIMIT 1) AS language
           FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.number = $1`, [number])).rows[0];
      if (!row) return { customer: null, owners: null, error: 'Order not found' };
      const inv = await invoice(number);
      const out: { customer: { ok: boolean; to?: string; error?: string } | null; owners: { ok: boolean; to?: string[]; error?: string } | null } = { customer: null, owners: null };
      if (who !== 'owners') {
        const copies = row.digital ? await digitalCopies(row.id) : [];   // an order of downloads: its email is the one with the file
        const mail = row.email ? orderMail(row.digital ? 'download_ready' : 'payment_received', row.language ?? 'ar', o.siteUrl, { number, token: row.token, name: row.name, copies: copies.map(x => x.filename) }) : null;
        if (!mail || !row.email) out.customer = { ok: false, error: 'The order has no customer email' };
        else {
          mail.attachments = [...(inv ? [{ filename: `invoice-${number}.pdf`, content: inv.pdf.toString('base64') }] : []), ...copies];
          try { await send(row.email, mail); out.customer = { ok: true, to: row.email }; } catch (e) { out.customer = { ok: false, error: e instanceof Error ? e.message : 'failed' }; }
        }
      }
      if (who !== 'customer') out.owners = inv ? await tellOwners(inv) : { ok: false, error: 'Could not prepare the invoice' };
      return out;
    },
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
      const rows = (await o.pool.query<{ id: number; template: string; order_id: number; first: boolean; language: Lang; number: string; token: string; name: string; email: string | null }>(
        `SELECT n.id, n.template, n.order_id, n.language, o.number,
                (n.template = 'payment_received' OR (n.template = 'download_ready' AND NOT EXISTS (SELECT 1 FROM notifications x WHERE x.order_id = n.order_id AND x.template = 'payment_received'))) AS first, o.access_token AS token, o.contact_name AS name, coalesce(o.guest_email::text, c.email::text) AS email
           FROM notifications n JOIN orders o ON o.id = n.order_id LEFT JOIN customers c ON c.id = o.customer_id
          WHERE n.status = 'queued' AND n.channel IN ('email', 'whatsapp') AND (n.template <> 'order_completed' OR n.created_at < now() - $2::interval) ORDER BY n.id LIMIT $1`, [limit, REVIEW_DELAY])).rows;
      let sent = 0, failed = 0;
      for (const r of rows) {
        if (!(await claimNotification(o.pool, r.id))) continue;
        if (r.template === 'order_completed') {   // the thank-you is the review request, a day later; one per order
          let ref = '';
          try {
            const order = await completedOrder(o.pool, r.order_id, r.language);
            const x = order ? await requestReviewForOrder({ db: o.pool, siteUrl: o.siteUrl, logoUrl: `cid:${LOGO_CID}`, send: async (to, m) => { ref = await send(to, m); } }, order) : { sent: false, reason: 'no_email' };
            if (x.reason === 'no_email') throw new Error('no email address');
            await o.pool.query("UPDATE notifications SET status = 'sent', channel = 'email', provider_ref = nullif($2, ''), error = $3 WHERE id = $1", [r.id, ref, x.sent ? null : 'already asked']); if (x.sent) sent++;
          } catch (e) { await o.pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, (e instanceof Error ? e.message : 'failed').slice(0, 300)]); failed++; }
          continue;
        }
        const copies = r.template === 'download_ready' ? await digitalCopies(r.order_id) : [];
        const needsFile = r.template === 'payment_received' && !!(await o.pool.query(`SELECT 1 FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 AND (${ARTWORK_STATE}) = 'later' LIMIT 1`, [r.order_id])).rowCount;
        const mail = r.email ? orderMail(r.template, r.language, o.siteUrl, { number: r.number, token: r.token, name: r.name, copies: copies.map(x => x.filename), needsFile }) : null;
        const inv = r.first ? await invoice(r.number) : null;   // the invoice goes to the customer and to the owners
        if (mail) mail.attachments = [...(inv ? [{ filename: `invoice-${r.number}.pdf`, content: inv.pdf.toString('base64') }] : []), ...copies];
        if (!mail || !r.email) { await o.pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, r.email ? 'unknown template' : 'no email address']); failed++; continue; }
        try { const ref = await send(r.email, mail); await o.pool.query("UPDATE notifications SET status = 'sent', channel = 'email', provider_ref = $2, error = NULL WHERE id = $1", [r.id, ref]); sent++; if (inv) await tellOwners(inv); }
        catch (e) { await o.pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, (e instanceof Error ? e.message : 'failed').slice(0, 300)]); failed++; }
      }
      return { sent, failed };
    },
  };
}
export type AppMailer = ReturnType<typeof createMailer>;
