import { productionInfo } from './production.ts';
import { ARTWORK_STATE } from './artworkNeed.ts';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { specText } from './reports.ts';

/**
 * The job page: what the production team needs to print one order (the products, their choices, quantities, the customer's
 * design and the print files), opened from a WhatsApp link without signing in. The link is signed and expires; the page has no
 * customer name, phone, address or prices.
 */
export const JOB_LINK_DAYS = 30;
const sig = (secret: string, orderId: number, exp: number) => createHmac('sha256', secret).update(`job.${orderId}.${exp}`).digest('base64url');

export function jobLink(secret: string, orderId: number, now = Date.now()) {
  const exp = Math.floor(now / 1000) + JOB_LINK_DAYS * 86400;
  return `/job/${orderId}/${exp}/${sig(secret, orderId, exp)}`;
}
export function checkJobLink(secret: string, orderId: number, exp: number, given: string, now = Date.now()) {
  if (!secret || !Number.isInteger(orderId) || !Number.isInteger(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(sig(secret, orderId, exp)), got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const KIND: Record<string, string> = { artwork: 'Customer file · ملف العميل', uv_tiff: 'UV print file (TIFF) · ملف طباعة UV', pop_print: 'Print PDF · ملف الطباعة', pop_diecut: 'Die-cut (EPS) · ملف القص', pop_proof: 'Proof · البروفة', print_pdf: 'Print PDF · ملف الطباعة', cut_file: 'Cut file · ملف القص', proof: 'Proof with cut lines · البروفة مع خط القص' };
const DELIVERY: Record<string, string> = { delivery: 'Delivery · توصيل', pickup: 'Pickup · استلام من المحل', digital: 'Digital · رقمي' };
const size = (b: number | null) => (b == null ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** The page itself, in English and Arabic together (whoever picks it up can read it). base is the signed link. */
export async function jobPageHtml(pool: Pool, orderId: number, base: string): Promise<string | null> {
  const o = (await pool.query<{ number: string; stage: string; delivery_method: string; due_at: Date | null; eta: Date | null; customer_note: string | null; placed_at: Date }>(
    'SELECT number, stage::text, delivery_method::text, due_at, eta, customer_note, placed_at FROM orders WHERE id = $1', [orderId])).rows[0];
  if (!o) return null;
  const items = (await pool.query<{ id: number; product_name_en: string; product_name_ar: string | null; qty: number; spec: unknown; config: unknown; model: string | null; artwork_kind: string }>(
    `SELECT i.id, i.product_name_en, i.product_name_ar, i.qty, i.spec, i.config, p.pricing_model::text AS model, ${ARTWORK_STATE} AS artwork_kind FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY i.position`, [orderId])).rows;
  const files = (await pool.query<{ id: number; order_item_id: number; original_name: string; kind: string; bytes: number | null }>(
    'SELECT f.id, f.order_item_id, f.original_name, f.kind::text, f.bytes FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE i.order_id = $1 AND f.purged_at IS NULL ORDER BY f.id', [orderId])).rows;
  const day = (d: Date | null) => (d ? new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kuwait' }) : '—');
  const due = o.due_at ?? o.eta ?? o.placed_at;   // as the back office shows it
  const rows = items.map(it => {
    const own = files.filter(f => f.order_item_id === it.id);
    const art = own.find(f => f.kind === 'proof') ?? own.find(f => f.kind === 'artwork');   // tags and bookmarks show the finished proof
    const more = art?.kind === 'proof' ? own.filter(f => f.kind === 'proof' && f !== art) : [];   // cups with several designs: every design's picture
    const spec = specText(it.spec), made = productionInfo(it.model, it.config, it.qty);
    return `<section class="it${art ? '' : ' noart'}">
      ${art ? `<a class="art" href="${base}/file/${art.id}"><img src="${base}/thumb/${art.id}" alt="" loading="lazy" onerror="this.parentNode.classList.add('none')"></a>` : ''}
      <div class="b">
        <h2>${esc(it.product_name_en)}${it.product_name_ar && it.product_name_ar !== it.product_name_en ? ` <span dir="rtl">${esc(it.product_name_ar)}</span>` : ''}</h2>
        ${spec ? `<p class="spec">${esc(spec)}</p>` : ''}
        <p class="qty">Qty · الكمية <b>${it.qty.toLocaleString('en-US')}</b></p>
        ${made ? `<p class="make">${esc(made.text.en)}<br><span dir="rtl">${esc(made.text.ar)}</span></p>` : ''}
        ${more.length ? `<div class="more">${more.map(f => `<a href="${base}/file/${f.id}"><img src="${base}/thumb/${f.id}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
        ${own.length ? `<ul class="files">${own.map(f => `<li><a href="${base}/file/${f.id}" download>⬇ ${esc(f.original_name)}</a><small>${esc(KIND[f.kind] ?? f.kind)}${f.bytes ? ` · ${size(f.bytes)}` : ''}</small></li>`).join('')}</ul>`
          : it.artwork_kind === 'none' ? '<p class="spec">Ready-made: no customer file needed · منتج جاهز لا يحتاج ملفاً من العميل</p>' : `<p class="warn">${it.artwork_kind === 'later' ? 'File not received yet — the customer will send it · الملف لم يصل بعد' : 'No file · لا يوجد ملف'}</p>`}
      </div>
    </section>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${esc(o.number)} · Job</title>
<style>
:root{--navy:#0b1f3a;--ink:#3c4a60;--line:#dde3ec;--soft:#f3f6fa}
*{box-sizing:border-box}body{margin:0;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Tahoma,sans-serif;color:var(--navy);background:var(--soft)}
main{max-width:680px;margin:0 auto;padding:16px}
header{background:#fff;border:1px solid var(--line);border-radius:16px;padding:16px;margin-bottom:12px}
h1{margin:0;font-size:28px;letter-spacing:.5px}header p{margin:6px 0 0;color:var(--ink)}
.due{display:inline-block;margin-top:10px;padding:6px 12px;border-radius:999px;background:var(--navy);color:#fff;font-weight:600}
.note{margin-top:10px;padding:10px 12px;border-radius:10px;background:#fff7e6;border:1px solid #f1dcae;white-space:pre-wrap}
.it{display:grid;grid-template-columns:120px 1fr;gap:14px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:14px;margin-bottom:12px}
.art{display:block;width:120px;height:120px;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:repeating-conic-gradient(#eef1f6 0% 25%,#fff 0% 50%) 50%/14px 14px}
.art img{width:100%;height:100%;object-fit:contain;display:block}.art.none{background:var(--soft)}.it.noart{grid-template-columns:1fr}.art.none img{display:none}
h2{margin:0 0 4px;font-size:18px}h2 span{display:block;font-weight:500;color:var(--ink);font-size:15px}
.spec{margin:0 0 6px;color:var(--ink)}.qty{margin:0 0 8px}.qty b{font-size:20px}.make{margin:0 0 8px;padding:8px 10px;border-radius:8px;background:#EAF1F6;font-weight:600;font-size:14px}
.more{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.more img{width:96px;height:78px;object-fit:contain;border:1px solid var(--line);border-radius:10px;display:block}
.files{list-style:none;margin:0;padding:0;display:grid;gap:8px}.files a{display:block;padding:10px 12px;border-radius:10px;background:var(--navy);color:#fff;text-decoration:none;font-weight:600;overflow-wrap:anywhere}
.files small{display:block;color:var(--ink);margin-top:3px;font-size:12px}.warn{margin:0;padding:8px 10px;border-radius:10px;background:#fdecec;color:#8a1c1c}
footer{color:var(--ink);font-size:12px;text-align:center;padding:8px 0 24px}
@media (max-width:480px){.it{grid-template-columns:1fr}.art{width:100%;height:220px}}
</style></head><body><main>
<header><h1>${esc(o.number)}</h1><p>${esc(DELIVERY[o.delivery_method] ?? o.delivery_method)}</p>
<span class="due">Due · التسليم: ${esc(day(due))}</span>
${o.customer_note ? `<div class="note"><b>Customer note · ملاحظة العميل</b><br>${esc(o.customer_note)}</div>` : ''}</header>
${rows || '<p>No items.</p>'}
<footer>Prime Printing Co. · Job page for the production team · صفحة العمل لفريق الإنتاج</footer>
</main></body></html>`;
}
