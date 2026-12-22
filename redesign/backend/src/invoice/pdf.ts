import { ARTWORK_STATE } from '../artworkNeed.ts';
import type { Pool } from 'pg';
import { LOGO_PNG_BASE64 } from '../mail/logo.ts';
import { TAJAWAL_BOLD_BASE64, TAJAWAL_REGULAR_BASE64 } from './fonts.ts';

/**
 * The order invoice as a PDF, made on the server so it can be attached to emails.
 * White page, one ink colour (navy), hairlines instead of filled blocks: light to print. Arabic and English side by side.
 */
type L = { en: string; ar: string };
export type InvoiceData = {
  id: number; gatewayRef: string | null; number: string; date: Date; name: string; phone: string | null; email: string | null; company: string | null; taxNo: string | null;
  method: 'delivery' | 'pickup' | 'digital'; address: { en: string; ar: string; recipient?: string; phone?: string } | null;
  payment: { method: string; status: string; gateway?: string | null } | null; isTest?: boolean;
  items: { name: L; qty: number; unit: number; total: number; artwork?: string; thumb?: Buffer | null; spec: { group: L; value: L }[] }[];
  subtotal: number; discount: number; coupon: string | null; delivery: number; total: number; note: string | null;
};

const INK = '#0C1830', SOFT = '#5d6b80', LINE = '#c9d2de';
const PAY: Record<string, L> = { knet: { en: 'KNET', ar: 'كي نت' }, card: { en: 'Card', ar: 'بطاقة' }, deema: { en: 'Deema (4 instalments)', ar: 'ديما (4 دفعات)' }, cash: { en: 'Cash', ar: 'نقداً' }, bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' }, other: { en: 'Other', ar: 'أخرى' } };
const PAY_STATUS: Record<string, L> = { paid: { en: 'Paid', ar: 'مدفوع' }, pending: { en: 'Awaiting payment', ar: 'بانتظار الدفع' }, failed: { en: 'Failed', ar: 'فشل الدفع' }, refunded: { en: 'Refunded', ar: 'تم الاسترداد' }, partially_refunded: { en: 'Partly refunded', ar: 'مسترد جزئياً' } };
const kwd = (n: number) => n.toFixed(3);
const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s);

export const buildInvoicePdf = (d: InvoiceData): Promise<Buffer> => buildInvoicesPdf([d]);

/** Several invoices in one PDF, each starting on its own page. */
export async function buildInvoicesPdf(all: InvoiceData[]): Promise<Buffer> {
  if (!all.length) throw new Error('No invoices to make');
  // Loaded only when an invoice is made, with import(): the library is ES-module only, and a failure here must never stop the API from starting.
  const { default: PDFDocument } = await import('pdfkit');
  return new Promise((resolve, reject) => {
    const regular = Buffer.from(TAJAWAL_REGULAR_BASE64, 'base64');
    const doc = new PDFDocument({ font: regular as never, size: 'A4', margins: { top: 40, left: 40, right: 40, bottom: 0 }, info: { Title: all.length === 1 ? `Invoice ${all[0]!.number}` : `${all.length} invoices`, Author: 'Prime Printing Co.' }, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.registerFont('R', regular); doc.registerFont('B', Buffer.from(TAJAWAL_BOLD_BASE64, 'base64'));
    const L = 40, R = 555, W = R - L;

    /** Draws text and returns the y below it. Arabic is laid out word by word from the right edge (the PDF library cannot order Arabic words by itself). */
    const put = (text: string, x: number, y: number, o: { w: number; size?: number; bold?: boolean; color?: string; right?: boolean; left?: boolean }) => {
      const size = o.size ?? 10; doc.font(o.bold ? 'B' : 'R').fontSize(size).fillColor(o.color ?? INK);
      const lh = size * 1.32;
      if (!hasArabic(text)) {
        doc.text(text, x, y, { width: o.w, align: o.right ? 'right' : 'left', lineBreak: true });
        return Math.max(y + lh, doc.y - size * .25);
      }
      // chunks: Arabic words stay one by one, runs of other words (numbers, English) stay together in their own order
      const words = text.split(/\s+/).filter(Boolean); const chunks: string[] = [];
      for (const w of words) { const last = chunks[chunks.length - 1]; if (!hasArabic(w) && last !== undefined && !hasArabic(last)) chunks[chunks.length - 1] = `${last} ${w}`; else chunks.push(w); }
      const sp = doc.widthOfString(' ') + .6; const lines: string[][] = [[]]; let used = 0;
      for (const c of chunks) { const cw = doc.widthOfString(c); if (used && used + sp + cw > o.w) { lines.push([]); used = 0; } lines[lines.length - 1]!.push(c); used += (used ? sp : 0) + cw; }
      let yy = y;
      for (const ln of lines) {
        let xr = x + o.w;   // start at the right edge and move left
        const total = ln.reduce((n, c, i) => n + doc.widthOfString(c) + (i ? sp : 0), 0);
        if (o.left) xr = x + total;   // Arabic set against the left edge of its box (used beside a centre line)
        for (const c of ln) { const cw = doc.widthOfString(c); xr -= cw; doc.text(c, xr, yy, { lineBreak: false }); xr -= sp; }
        yy += lh;
      }
      return yy;
    };
    const rule = (y: number, color = LINE, wd = .6) => { doc.moveTo(L, y).lineTo(R, y).lineWidth(wd).strokeColor(color).stroke(); };

    const invoice = (d: InvoiceData) => {
    // header
    try { doc.image(Buffer.from(LOGO_PNG_BASE64, 'base64'), L, 38, { height: 40 }); } catch { /* logo is optional */ }
    put('INVOICE', 330, 34, { w: 225, size: 16, bold: true, right: true });
    put('فاتورة', 330, 54, { w: 225, size: 14, bold: true, right: true });
    put(d.number.replace('PP', 'INV'), 330, 73, { w: 225, size: 10, right: true });
    put(d.date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' }), 330, 86, { w: 225, size: 10, right: true, color: SOFT });
    if (d.isTest || d.payment?.gateway === 'test') { doc.roundedRect(L + 150, 46, 150, 22, 11).lineWidth(.8).strokeColor(INK).stroke(); put('TEST ORDER', L + 160, 52, { w: 62, size: 8.5, bold: true }); put('طلب تجريبي', L + 222, 52, { w: 70, size: 8.5, bold: true, right: true }); }
    rule(104, INK, 1.2);

    // three blocks: bill to, delivery, order
    const col = (x: number, title: string, lines: string[]) => {
      let y = 116; const [te, ta] = title.split(' · '); put(te!, x, y, { w: 160, size: 8, color: SOFT }); put(ta ?? '', x, y, { w: 160, size: 8, color: SOFT, right: true }); y += 13;
      for (const t of lines.filter(Boolean)) { y = put(t, x, y, { w: 160, size: 9.5 }) + 1.5; }
      return y;
    };
    const bill = [d.company ?? d.name, d.company ? d.name : '', d.taxNo ? `Tax no. ${d.taxNo}` : '', d.phone ?? '', d.email ?? ''];
    const mid = d.method === 'pickup' ? ['Prime Printing Co. - pick up', 'استلام من برايم']
      : d.method === 'digital' ? ['Download link by email', 'رابط التحميل بالإيميل']
        : [d.address?.recipient ?? '', d.address?.en ?? '', d.address?.ar ?? '', d.address?.phone ?? ''];
    const pm = d.payment ? (d.payment.gateway === 'test' ? { en: 'Test, no payment', ar: 'تجريبي بدون دفع' } : PAY[d.payment.method] ?? { en: d.payment.method, ar: d.payment.method }) : null, ps = d.payment ? (PAY_STATUS[d.payment.status] ?? PAY_STATUS.pending!) : null;
    const y1 = col(L, 'BILL TO · فاتورة إلى', bill);
    const y2 = col(L + 178, d.method === 'pickup' ? 'PICK UP · استلام' : d.method === 'digital' ? 'DELIVERY · التسليم' : 'DELIVER TO · التوصيل إلى', mid);
    const y3 = col(L + 356, 'ORDER · الطلب', [d.number, pm ? `${pm.en} · ${ps?.en ?? ''}` : '', pm ? `${pm.ar} · ${ps?.ar ?? ''}` : '']);
    let y = Math.max(y1, y2, y3) + 10; rule(y); y += 10;

    // items: English on the left, Arabic on the right of the same row, then quantity and total
    const TH = 34, TX = L + TH + 10, Q_X = R - 70 - 8 - 36, Q_W = 36, GAP = 9, MIDX = (TX + Q_X - 10) / 2, EN_W = MIDX - GAP - TX, AR_X = MIDX + GAP, AR_W = Q_X - 10 - AR_X;
    const EN = { right: true } as const, AR = { left: true } as const;   // the two languages meet at the centre line
    put('ITEM', TX, y, { w: EN_W, size: 8, color: SOFT, ...EN }); put('المنتج', AR_X, y, { w: AR_W, size: 8, color: SOFT, ...AR });
    put('QTY', Q_X, y, { w: Q_W, size: 8, color: SOFT, right: true }); put('الكمية', Q_X, y + 10, { w: Q_W, size: 8, color: SOFT, right: true });
    put('TOTAL (KWD)', R - 70, y, { w: 70, size: 8, color: SOFT, right: true }); put('المبلغ بالدينار', R - 70, y + 10, { w: 70, size: 8, color: SOFT, right: true }); y += 26;
    const ART: Record<string, L> = { later: { en: 'File: sent later by the customer', ar: 'الملف: يرسله العميل لاحقاً' }, designer: { en: 'Designed online', ar: 'صُمّم أونلاين' } };
    for (const it of d.items) {
      if (y > 700) { doc.addPage(); y = 50; }
      const top = y;
      if (it.thumb) { try { doc.image(it.thumb, L, top, { fit: [TH, TH], align: 'center', valign: 'center' }); doc.roundedRect(L, top, TH, TH, 4).lineWidth(.5).strokeColor(LINE).stroke(); } catch { /* a picture that cannot be drawn is left out */ } }
      let ye = put(it.name.en, TX, y, { w: EN_W, size: 10.5, bold: true, ...EN }) + 2;
      let ya = put(it.name.ar || it.name.en, AR_X, y, { w: AR_W, size: 10.5, bold: true, ...AR }) + 2;
      for (const s of it.spec) {
        ye = put(`${s.group.en || 'Option'}: ${s.value.en}`, TX, ye, { w: EN_W, size: 8.5, color: SOFT, ...EN }) + 1;
        ya = put(`${s.group.ar || s.group.en || 'الخيار'}: ${s.value.ar || s.value.en}`, AR_X, ya, { w: AR_W, size: 8.5, color: SOFT, ...AR }) + 1;
      }
      const art = it.artwork ? ART[it.artwork] : undefined;
      if (art) { ye = put(art.en, TX, ye, { w: EN_W, size: 8.5, color: SOFT, ...EN }) + 1; ya = put(art.ar, AR_X, ya, { w: AR_W, size: 8.5, color: SOFT, ...AR }) + 1; }
      doc.moveTo(MIDX, top + 1).lineTo(MIDX, Math.max(ye, ya) - 3).lineWidth(.5).strokeColor(LINE).stroke();
      put(String(it.qty), Q_X, top, { w: Q_W, size: 10.5, right: true });
      put(kwd(it.total), R - 70, top, { w: 70, size: 10.5, bold: true, right: true });
      put(`${kwd(it.unit)} × ${it.qty}`, R - 70, top + 14, { w: 70, size: 7.5, color: SOFT, right: true });
      y = Math.max(ye, ya, top + (it.thumb ? TH + 2 : 26)) + 6; rule(y); y += 8;
    }
    if (d.note) { put('Customer note', L, y, { w: 120, size: 8, color: SOFT }); put('ملاحظة العميل', R - 120, y, { w: 120, size: 8, color: SOFT, right: true }); y = put(d.note, L, y + 12, { w: W, size: 9 }) + 8; }

    // totals
    if (y > 690) { doc.addPage(); y = 50; }
    const row = (en: string, ar: string, v: string, bold = false) => {
      put(en, 300, y, { w: 110, size: bold ? 11 : 9.5, bold }); put(ar, 405, y, { w: 70, size: bold ? 11 : 9.5, bold, right: true }); put(v, R - 70, y, { w: 70, size: bold ? 12 : 9.5, bold, right: true }); y += bold ? 18 : 15;
    };
    row('Subtotal', 'المجموع', kwd(d.subtotal));
    if (d.discount > 0) row(d.coupon ? `Discount (${d.coupon})` : 'Discount', d.coupon ? `الخصم (${d.coupon})` : 'الخصم', `-${kwd(d.discount)}`);
    row('Delivery', 'التوصيل', kwd(d.delivery));
    rule(y, INK, 1); y += 6; row('Total (KWD)', 'الإجمالي', kwd(d.total), true);

    put('Prime Printing Co. · Kuwait · +965 6506 8000 · sales@primekw.net · primekw.net', L, 806, { w: 330, size: 8, color: SOFT });
    put('برايم للطباعة · الكويت', R - 170, 806, { w: 170, size: 8, color: SOFT, right: true });
    };
    all.forEach((d, i) => { if (i) doc.addPage(); invoice(d); });
    doc.end();
  });
}

/** Reads one order and everything the invoice shows. Returns null when the order does not exist. */
export async function loadInvoiceData(pool: Pool, number: string): Promise<InvoiceData | null> {
  const o = (await pool.query<{
    id: number; number: string; placed_at: Date; contact_name: string; contact_phone: string | null; email: string | null; company_name: string | null; tax_number: string | null; delivery_method: 'delivery' | 'pickup' | 'digital';
    address_snapshot: any; subtotal: string; discount: string; delivery_fee: string; total: string; customer_note: string | null; coupon_code: string | null; is_test: boolean;   // eslint-disable-line @typescript-eslint/no-explicit-any
  }>(`SELECT o.id, o.number, o.placed_at, o.contact_name, o.contact_phone, coalesce(o.guest_email::text, c.email::text) AS email, o.company_name, o.tax_number, o.delivery_method, o.address_snapshot,
             o.subtotal, o.discount, o.delivery_fee, o.total, o.customer_note, (SELECT code::text FROM coupons WHERE id = o.coupon_id) AS coupon_code, o.is_test
        FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.number = $1`, [number])).rows[0];
  if (!o) return null;
  const items = (await pool.query<{ product_name_en: string; product_name_ar: string | null; qty: number; unit_price: string; line_total: string; spec: unknown; artwork: string; image: string | null }>(
    `SELECT i.product_name_en, i.product_name_ar, i.qty, i.unit_price, i.line_total, i.spec, ${ARTWORK_STATE} AS artwork,
            (SELECT CASE WHEN m.storage_key LIKE 'woo/%' AND m.source_url IS NOT NULL THEN m.source_url ELSE m.storage_key END FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = i.product_id ORDER BY pi.position LIMIT 1) AS image
       FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY i.position, i.id`, [o.id])).rows;
  const payRow = (await pool.query<{ method: string; status: string; gateway: string | null; gateway_ref: string | null }>('SELECT method::text, status::text, gateway, gateway_ref FROM payments WHERE order_id = $1 ORDER BY id DESC LIMIT 1', [o.id])).rows[0] ?? null;
  const pay = payRow ? { method: payRow.method, status: payRow.status, gateway: payRow.gateway } : null;
  const thumbs = await Promise.all(items.map(i => productThumb(i.image)));
  const a = o.address_snapshot;
  const line = (x: any, lang: 'en' | 'ar') => [x.governorate?.[lang], x.area?.[lang], x.block && (lang === 'en' ? `Block ${x.block}` : `قطعة ${x.block}`), x.street && (lang === 'en' ? `St ${x.street}` : `شارع ${x.street}`), x.avenue && (lang === 'en' ? `Ave ${x.avenue}` : `جادة ${x.avenue}`), x.house && (lang === 'en' ? `House ${x.house}` : `منزل ${x.house}`), x.floor && (lang === 'en' ? `Floor ${x.floor}` : `دور ${x.floor}`), x.apartment && (lang === 'en' ? `Apt ${x.apartment}` : `شقة ${x.apartment}`)].filter(Boolean).join(', ');   // eslint-disable-line @typescript-eslint/no-explicit-any
  const toL = (v: unknown): L => (typeof v === 'string' ? { en: v, ar: v } : v && typeof v === 'object' ? { en: String((v as L).en ?? ''), ar: String((v as L).ar ?? (v as L).en ?? '') } : { en: '', ar: '' });
  return {
    id: o.id, gatewayRef: payRow?.gateway_ref ?? null, number: o.number, date: new Date(o.placed_at), name: o.contact_name, phone: o.contact_phone, email: o.email, company: o.company_name, taxNo: o.tax_number, method: o.delivery_method,
    address: a && o.delivery_method === 'delivery' ? { en: line(a, 'en'), ar: line(a, 'ar'), recipient: a.recipient, phone: a.phone } : null,
    payment: pay, isTest: o.is_test,
    items: items.map((i, n) => ({ name: { en: i.product_name_en, ar: i.product_name_ar ?? i.product_name_en }, qty: i.qty, unit: Number(i.unit_price), total: Number(i.line_total), artwork: i.artwork, thumb: thumbs[n] ?? null,
      spec: (Array.isArray(i.spec) ? i.spec : []).map((s: { group?: unknown; value?: unknown }) => ({ group: toL(s.group), value: toL(s.value) })).filter(s => s.value.en || s.value.ar) })),
    subtotal: Number(o.subtotal), discount: Number(o.discount), coupon: o.coupon_code, delivery: Number(o.delivery_fee), total: Number(o.total), note: o.customer_note,
  };
}

/** Only our own product pictures are fetched (file storage and the old shop's media), over https. */
const THUMB_HOSTS = [/\.supabase\.co$/, /(^|\.)primekw\.net$/, /(^|\.)wp\.com$/, /(^|\.)wordpress\.com$/];
const thumbCache = new Map<string, Buffer | null>();
/** A small square JPEG of a product picture, for emails and the invoice (WebP shows in neither). null when there is none or it cannot be read. */
export async function productThumb(url: string | null): Promise<Buffer | null> {
  if (!url) return null;
  if (thumbCache.has(url)) return thumbCache.get(url)!;
  let out: Buffer | null = null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !THUMB_HOSTS.some(r => r.test(u.hostname))) return null;
    const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    const len = Number(r.headers.get('content-length') ?? 0);
    if (r.ok && len <= 15 * 1048576) {
      const sharp = (await import('sharp')).default;   // loaded on demand only
      out = await sharp(Buffer.from(await r.arrayBuffer()), { limitInputPixels: 60_000_000 }).rotate().resize(160, 160, { fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer();
    }
  } catch { out = null; }
  if (thumbCache.size > 300) thumbCache.clear();
  thumbCache.set(url, out);
  return out;
}
