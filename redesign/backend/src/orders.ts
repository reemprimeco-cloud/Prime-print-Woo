import { cupSpec } from './print/cupMock.ts';
import { setSize } from './pricing/geometry.ts';
import { standLine, standSize } from './print/stand.ts';
import { calSpec } from './print/photoCal.ts';
import type { Db } from './db/types.ts';
import { loadCatalog } from './catalog.ts';
import { applyQuotes } from './quotes.ts';
import { PricingError, kwd, priceCart, type CouponRow, type OrderLineInput } from './pricing/index.ts';

export type OrderErrorCode = 'BAD_CONTACT' | 'BAD_ADDRESS' | 'BAD_DELIVERY' | 'BAD_PAYMENT' | 'NO_DELIVERY_RATE';
export class OrderError extends Error {
  code: OrderErrorCode;
  field?: string;
  constructor(code: OrderErrorCode, message: string, field?: string) { super(message); this.code = code; this.field = field; }
}

export type KuwaitAddress = { governorateId: number; areaId: number; block: string; street: string; avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string; recipient: string; phone: string; lat?: number; lng?: number };
export type CreateOrderInput = {
  idempotencyKey?: string;
  customerId?: number | null;                    // from the session; null for a guest
  contact: { email: string; name: string; phone: string };
  lines: OrderLineInput[];
  delivery: { method: 'delivery'; address: KuwaitAddress } | { method: 'pickup' } | { method: 'digital' };
  couponCode?: string;
  paymentMethod: 'knet' | 'card' | 'deema';
  proofRequested?: boolean;
  whatsappOptin?: boolean;
  customerNote?: string;
  company?: { name: string; taxNumber?: string };
  gift?: { name: string; phone?: string; note?: string };
};
export type CreatedOrder = { orderId: number; number: string; accessToken: string; subtotal: number; discount: number; delivery: number; total: number; proofRequired: boolean; duplicate: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const KW_PHONE = /^\+965[0-9]{8}$/;
const clean = (s: string | undefined) => (s ?? '').trim();

/**
 * Creates an order from a cart. Everything that matters is decided here, on the server:
 * the prices (recomputed from the catalogue), the coupon, the delivery fee and the totals.
 * The browser contributes only choices and contact details. Run it inside one transaction (see db/pool.ts withTx).
 */
export async function createOrder(db: Db, input: CreateOrderInput, now = new Date()): Promise<CreatedOrder> {
  // Double click or retry: the same key returns the same order.
  if (input.idempotencyKey) {
    const hit = (await db.query<{ id: number; number: string; access_token: string; subtotal: number; discount: number; delivery_fee: number; total: number; proof_required: boolean }>(
      'SELECT id, number, access_token, subtotal, discount, delivery_fee, total, proof_required FROM orders WHERE idempotency_key = $1', [input.idempotencyKey])).rows[0];
    if (hit) return { orderId: hit.id, number: hit.number, accessToken: hit.access_token, subtotal: hit.subtotal, discount: hit.discount, delivery: hit.delivery_fee, total: hit.total, proofRequired: hit.proof_required, duplicate: true };
  }

  // 1. contact and destination
  const email = clean(input.contact.email?.replace(/\p{Cf}/gu, '')).toLowerCase(), name = clean(input.contact.name), phone = clean(input.contact.phone).replace(/[\s-]/g, '');
  if (!EMAIL.test(email)) throw new OrderError('BAD_CONTACT', 'Enter a valid email address', 'email');
  if (!name) throw new OrderError('BAD_CONTACT', 'Enter your name', 'name');
  if (!KW_PHONE.test(phone)) throw new OrderError('BAD_CONTACT', 'Enter a Kuwait mobile number starting with +965', 'phone');
  if (!['knet', 'card', 'deema'].includes(input.paymentMethod)) throw new OrderError('BAD_PAYMENT', 'Choose a payment method', 'pay');

  // Downloads need no address and no delivery. A cart of only downloads is a "digital" order whatever the browser sent; a mixed cart still needs a real delivery choice.
  const kinds = (await db.query<{ id: number; kind: string }>('SELECT id, kind FROM products WHERE id = ANY($1)', [[...new Set(input.lines.map(l => l.productId))]])).rows;
  const allDigital = input.lines.length > 0 && input.lines.every(l => kinds.find(k => k.id === l.productId)?.kind === 'digital');
  if (allDigital) input = { ...input, delivery: { method: 'digital' } };
  else if (input.delivery.method === 'digital') throw new OrderError('BAD_DELIVERY', 'Choose delivery or pickup for the printed items', 'delivery');

  let addressSnapshot: Record<string, unknown> | null = null;
  if (input.delivery.method === 'delivery') {
    const a = input.delivery.address;
    for (const k of ['block', 'street', 'recipient'] as const) if (!clean(a?.[k])) throw new OrderError('BAD_ADDRESS', `Enter the ${k}`, k);
    if (!KW_PHONE.test(clean(a.phone).replace(/[\s-]/g, ''))) throw new OrderError('BAD_ADDRESS', 'Enter the recipient’s Kuwait mobile number', 'recipientPhone');
    const area = (await db.query<{ gov_en: string; gov_ar: string; area_en: string; area_ar: string }>(
      'SELECT g.name_en AS gov_en, g.name_ar AS gov_ar, a.name_en AS area_en, a.name_ar AS area_ar FROM areas a JOIN governorates g ON g.id = a.governorate_id WHERE a.id = $1 AND g.id = $2', [a.areaId, a.governorateId])).rows[0];
    if (!area) throw new OrderError('BAD_ADDRESS', 'Choose the governorate and area', 'area');
    addressSnapshot = { country: 'KW', governorate: { en: area.gov_en, ar: area.gov_ar }, area: { en: area.area_en, ar: area.area_ar },
      block: clean(a.block), street: clean(a.street), avenue: clean(a.avenue), house: clean(a.house), building: clean(a.building), floor: clean(a.floor), apartment: clean(a.apartment), notes: clean(a.notes), recipient: clean(a.recipient), phone: clean(a.phone).replace(/[\s-]/g, ''),
      ...(Number.isFinite(a.lat) && Number.isFinite(a.lng) ? { location: { lat: Math.round(a.lat! * 1e6) / 1e6, lng: Math.round(a.lng! * 1e6) / 1e6 } } : {}) };
  } else if (input.delivery.method !== 'pickup' && input.delivery.method !== 'digital') throw new OrderError('BAD_DELIVERY', 'Choose delivery or pickup', 'delivery');

  // 2. catalogue and price, from the database, never from the browser
  const quoted = await applyQuotes(db, input.lines);   // accepted quotes: product, choices and price come from the quote
  input = { ...input, lines: quoted.lines };
  const catalog = await loadCatalog(db, [...new Set(input.lines.map(l => l.productId))]);
  const rate = input.delivery.method === 'pickup' || input.delivery.method === 'digital' ? 'pickup' as const : await deliveryRate(db, input.delivery.method === 'delivery' ? input.delivery.address.governorateId : undefined);
  const coupon = await loadCoupon(db, clean(input.couponCode), input.customerId ?? null, email);
  const priced = priceCart(catalog, input.lines, { coupon, delivery: rate, now, fixed: quoted.fixed });

  // 3. proof is optional: required by the product, by the customer's request, or by a store-wide setting
  const setting = (await db.query<{ value: { proof_on_every_order?: boolean } }>("SELECT value FROM settings WHERE key = 'orders'")).rows[0]?.value;
  const proofRequired = !allDigital && (!!input.proofRequested || !!setting?.proof_on_every_order || input.lines.some(l => catalog.get(l.productId)?.requiresProof));

  // 4. write the order as a snapshot
  const o = (await db.query<{ id: number; number: string; access_token: string }>(
    `INSERT INTO orders (customer_id, guest_email, contact_name, contact_phone, ship_country, delivery_method, address_snapshot,
       subtotal, discount, delivery_fee, total, coupon_id, company_name, tax_number, gift_name, gift_phone, gift_note,
       customer_note, whatsapp_optin, proof_required, idempotency_key, placed_at)
     VALUES ($1,$2,$3,$4,'KW',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     RETURNING id, number, access_token`,
    [input.customerId ?? null, input.customerId ? null : email, name, phone, input.delivery.method, addressSnapshot ? JSON.stringify(addressSnapshot) : null,
      priced.subtotal, priced.discount, priced.delivery, priced.total, coupon ? await couponId(db, coupon.code) : null,
      input.company?.name ? clean(input.company.name) : null, input.company?.taxNumber ? clean(input.company.taxNumber) : null,
      input.gift?.name ? clean(input.gift.name) : null, input.gift?.phone ? clean(input.gift.phone) : null, input.gift?.note ? clean(input.gift.note) : null,
      clean(input.customerNote) || null, !!input.whatsappOptin, proofRequired, input.idempotencyKey ?? null, now])).rows[0];

  for (let i = 0; i < input.lines.length; i++) {
    const sent = input.lines[i], p = catalog.get(sent.productId)!, pl = priced.lines[i], sheet = sent.sticker?.set;
    const l = sheet ? { ...sent, sticker: { ...sent.sticker!, ...setSize(p.pricingModel, sheet) } } : sent;   // the size a ready sheet prints at depends on the product
    const spec: Awaited<ReturnType<typeof specOf>> = quoted.specs[i] ?? await specOf(db, l);
    for (const x of pl.lines.filter(x => (p.extras ?? []).some(f => (f.label.en || f.label.ar) === x.group))) {   // what the customer filled in for the extra fields
      const f = (p.extras ?? []).find(f => (f.label.en || f.label.ar) === x.group)!; const opt = f.options?.find(o => (o.label.en || o.label.ar) === x.value);
      spec.push({ group: { en: f.label.en || f.label.ar, ar: f.label.ar || f.label.en }, value: opt ? { en: opt.label.en || opt.label.ar, ar: opt.label.ar || opt.label.en } : { en: x.value, ar: x.value } });
    }
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name_en, product_name_ar, qty, unit_price, line_total, spec, config, artwork_kind, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [o.id, l.productId, p.nameEn, p.nameAr, pl.qty, kwd(pl.unit), pl.total, JSON.stringify(spec), JSON.stringify(stripArtwork(l)), l.artwork ?? 'later', i]);
  }
  await db.query(`INSERT INTO payments (order_id, method, gateway, status, amount, amount_kwd) VALUES ($1,$2,$3,'pending',$4,$4)`,
    [o.id, input.paymentMethod, input.paymentMethod === 'deema' ? 'deema' : 'upayments', priced.total]);
  for (const l of input.lines) if (l.quote) await db.query("UPDATE quote_requests SET converted_order_id = $2, status = 'quoted' WHERE token = $1", [l.quote, o.id]);
  await db.query(`INSERT INTO order_events (order_id, actor_customer, kind, to_stage, note) VALUES ($1,$2,'created','new',NULL)`, [o.id, input.customerId ?? null]);

  return { orderId: o.id, number: o.number, accessToken: o.access_token, subtotal: priced.subtotal, discount: priced.discount, delivery: priced.delivery, total: priced.total, proofRequired, duplicate: false };
}

const stripArtwork = ({ artwork: _a, ...rest }: OrderLineInput) => rest;

/** Delivery in Kuwait: one fee, and the governorates that cost something else (settings 'delivery_by_governorate': {"5": 3}). */
export async function deliveryFees(db: Db) {
  const r = (await db.query<{ flat_price: number | null; free_over: number | null }>(
    `SELECT r.flat_price, r.free_over FROM shipping_rates r
       JOIN carriers c ON c.id = r.carrier_id JOIN shipping_zone_countries zc ON zc.zone_id = r.zone_id
      WHERE zc.country_code = 'KW' AND c.key = 'own_drivers' AND c.enabled AND r.enabled AND r.mode = 'flat' LIMIT 1`)).rows[0];
  if (!r || r.flat_price == null) return null;
  const set = (await db.query<{ value: Record<string, unknown> }>("SELECT value FROM settings WHERE key = 'delivery_by_governorate'")).rows[0]?.value ?? {};
  return { base: Number(r.flat_price), freeOver: r.free_over == null ? null : Number(r.free_over), by: Object.fromEntries(Object.entries(set).filter((x): x is [string, number] => typeof x[1] === 'number' && x[1] >= 0)) };
}
export const feeFor = (f: NonNullable<Awaited<ReturnType<typeof deliveryFees>>>, governorateId?: number) => ({ flat: f.by[String(governorateId ?? '')] ?? f.base, freeOver: f.freeOver });
async function deliveryRate(db: Db, governorateId?: number) {
  const f = await deliveryFees(db);
  if (!f) throw new OrderError('NO_DELIVERY_RATE', 'Delivery is not available right now', 'delivery');
  return feeFor(f, governorateId);
}

/** Only paid orders use up a code: a customer who left the payment page can order again with the same one. */
const PAID = " AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.status <> 'pending')";
async function loadCoupon(db: Db, code: string, customerId: number | null, email: string): Promise<CouponRow | undefined> {
  if (!code) return undefined;
  const c = (await db.query<{ id: number; code: string; kind: 'percent' | 'fixed'; amount: number; min_subtotal: number | null; max_uses: number | null; per_customer: number | null; starts_at: Date | null; ends_at: Date | null; active: boolean; scope: 'all' | 'include' | 'exclude'; product_ids: string[]; category_ids: string[] }>(
    'SELECT id, code, kind, amount, min_subtotal, max_uses, per_customer, starts_at, ends_at, active, scope, product_ids, category_ids FROM coupons WHERE code = $1', [code])).rows[0];
  if (!c) throw new PricingError('COUPON_INVALID', 'This code is not valid');
  const used = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM orders WHERE coupon_id = $1 AND stage <> 'cancelled'" + PAID, [c.id])).rows[0].n;
  const mine = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM orders WHERE coupon_id = $1 AND stage <> 'cancelled' AND (customer_id = $2 OR guest_email = $3)" + PAID, [c.id, customerId, email])).rows[0].n;
  // percent is stored as a whole number (10 = 10%); the engine takes a fraction
  return { code: c.code, kind: c.kind, amount: c.kind === 'percent' ? c.amount / 100 : c.amount, minSubtotal: c.min_subtotal, startsAt: c.starts_at, endsAt: c.ends_at, active: c.active, maxUses: c.max_uses, used, perCustomer: c.per_customer, usedByCustomer: mine, scope: c.scope, productIds: c.product_ids.map(Number), categoryIds: c.category_ids.map(Number) };
}
const couponId = async (db: Db, code: string) => (await db.query<{ id: number }>('SELECT id FROM coupons WHERE code = $1', [code])).rows[0]?.id ?? null;

type Two = { en: string; ar: string };
const SHAPE_L: Record<string, Two> = { rectangle: { en: 'Rectangle', ar: 'مستطيل' }, square: { en: 'Square', ar: 'مربع' }, round: { en: 'Round', ar: 'دائري' }, circle: { en: 'Circle', ar: 'دائرة' }, star: { en: 'Star', ar: 'نجمة' }, tag: { en: 'Tag', ar: 'تاق' }, bookmark: { en: 'Bookmark', ar: 'بوك مارك' }, heart: { en: 'Heart', ar: 'قلب' }, hexagon: { en: 'Hexagon', ar: 'سداسي' }, triangle: { en: 'Triangle', ar: 'مثلث' }, custom: { en: 'Custom shape', ar: 'شكل خاص' } };
const PAPER_L: Record<string, Two> = { p230: { en: '230gsm', ar: '230 غم' }, p250: { en: '250gsm', ar: '250 غم' } };
const HANDLE_L: Record<string, Two> = { twisted: { en: 'Twisted paper', ar: 'حبل ورقي ملفوف' }, flat: { en: 'Flat paper', ar: 'مقبض ورقي مسطح' }, ribbon: { en: 'Ribbon', ar: 'شريطة' } };
const said = (m: Record<string, Two>, k: string): Two => m[k] ?? { en: k, ar: k };

/** What the customer chose, in both languages, frozen on the order line. Everything they pay for is here: the order page, the job ticket, the emails and Prime Flow all read it. */
export async function specOf(db: Db, l: OrderLineInput) {
  const spec: { group: { en: string; ar: string }; value: { en: string; ar: string } }[] = [];
  if (l.options && Object.keys(l.options).length) {
    const rows = (await db.query<{ gkey: string; vkey: string; gen: string; gar: string; ven: string; var: string }>(
      `SELECT g.key AS gkey, v.key AS vkey, g.label_en AS gen, g.label_ar AS gar, v.label_en AS ven, v.label_ar AS var
         FROM option_groups g JOIN option_values v ON v.group_id = g.id WHERE g.product_id = $1`, [l.productId])).rows;
    for (const [gk, vk] of Object.entries(l.options)) {
      const r = rows.find(x => x.gkey === gk && x.vkey === vk);
      if (r) spec.push({ group: { en: r.gen, ar: r.gar }, value: { en: r.ven, ar: r.var } });
    }
  }
  const s = l.sticker ?? l.diecut;
  if (s) {
    const set = l.sticker?.set;
    const uvLine = !!set && (await db.query<{ m: string }>('SELECT pricing_model::text AS m FROM products WHERE id = $1', [l.productId])).rows[0]?.m === 'uv_dtf';   // UV DTF sheets are not cut: the customer cuts and applies each sticker
    if (set) spec.push({ group: { en: 'Type', ar: 'النوع' }, value: uvLine ? { en: 'Sticker sheet, not cut', ar: 'شيت ملصقات، بدون قص' } : { en: 'Sticker sheet, kiss-cut', ar: 'شيت ملصقات، قص نصفي' } }, { group: { en: 'Sheet size', ar: 'مقاس الشيت' }, value: { en: `${set} (${s.w} × ${s.h} cm)`, ar: `${set} (${s.w} × ${s.h} سم)` } });
    else spec.push({ group: { en: 'Size', ar: 'المقاس' }, value: { en: `${s.w} × ${s.h} cm`, ar: `${s.w} × ${s.h} سم` } });
    if (s.shape) spec.push({ group: { en: 'Shape', ar: 'الشكل' }, value: said(SHAPE_L, s.shape) });
  }
  if (typeof l.sticker?.background === 'boolean') spec.push({ group: { en: 'Background', ar: 'الخلفية' }, value: l.sticker.background ? { en: 'Print with the background', ar: 'طباعة التصميم مع الخلفية' } : { en: 'Print without the background', ar: 'طباعة التصميم بدون الخلفية' } });
  if (l.sticker?.cutting) spec.push({ group: { en: 'Cutting', ar: 'القص' }, value: { en: 'Cut each piece', ar: 'قص كل قطعة' } });
  if (l.sticker?.lamination) spec.push({ group: { en: 'Lamination', ar: 'اللامنيشن' }, value: { en: 'With lamination', ar: 'مع لامنيشن (حماية)' } });
  if (l.stand) {
    const s = standSize(standLine(l.stand)), c = (v: number) => Math.round(v) / 10;
    spec.push({ group: { en: 'Finished size', ar: 'المقاس النهائي' }, value: { en: `${c(s.w)} × ${c(s.h)} cm`, ar: `${c(s.w)} × ${c(s.h)} سم` } }, { group: { en: 'Cut', ar: 'القص' }, value: l.stand.cut ? { en: 'Around the design', ar: 'على شكل التصميم' } : { en: 'Straight rectangle', ar: 'مستطيل' } });
  }
  if (l.months) spec.push(...calSpec());
  if (l.cup) {
    const pieces = l.cup.more?.length ? Number((await db.query<{ n: string | null }>("SELECT pricing_config->'cup'->>'pieces' AS n FROM products WHERE id = $1", [l.productId])).rows[0]?.n) || 1 : 1;
    spec.push(...cupSpec(l.cup, l.qty * pieces));
  }
  if (l.diecut) {
    spec.push({ group: { en: 'Sides', ar: 'الأوجه' }, value: l.diecut.sides === 'double' ? { en: 'Both sides', ar: 'وجهان' } : { en: 'One side', ar: 'وجه واحد' } });
    if (l.diecut.shape === 'bookmark') spec.push({ group: { en: 'Hole', ar: 'الثقب' }, value: l.diecut.hole ? { en: 'With a hole', ar: 'مع ثقب' } : { en: 'No hole', ar: 'بدون ثقب' } });
    if (l.diecut.lamination) spec.push({ group: { en: 'Lamination', ar: 'التغليف' }, value: l.diecut.lamination === 'matt' ? { en: 'Matt lamination', ar: 'سلوفان مطفي' } : { en: 'Gloss lamination', ar: 'سلوفان لامع' } });
  }
  if (l.bag) spec.push(
    { group: { en: 'Size', ar: 'المقاس' }, value: { en: `${l.bag.w} × ${l.bag.h} × ${l.bag.d} cm`, ar: `${l.bag.w} × ${l.bag.h} × ${l.bag.d} سم` } },
    { group: { en: 'Paper', ar: 'الورق' }, value: said(PAPER_L, l.bag.paper) },
    { group: { en: 'Handle', ar: 'المقبض' }, value: said(HANDLE_L, l.bag.handle) });
  return spec;
}
