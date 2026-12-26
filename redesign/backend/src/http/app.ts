import { leftMessage, stockShort, takeStock } from '../stock.ts';
import { claudeAsk, translateProduct, TranslateError } from '../translate.ts';
import { APP_BUNDLE_ID } from '../apns.ts';
import { appleConsentUrl, appleKeys, appleRevoke, appleToken, readAppleToken, testApple } from '../auth/apple.ts';
import { createSealer } from '../secrets.ts';
import { isPhotoSize, photoCopy, safePhotoKey } from '../photo.ts';
import { consentUrl, newTrip, openTrip, redeemCode, sealTrip, tripBack, type GoogleKeys } from '../auth/google.ts';
import { answerQuote, applyQuotes, createQuote, customerQuotes, declineQuote, quoteByToken, staffQuotes } from '../quotes.ts';
import { nearestStreet, reverseGeocode } from '../geo.ts';
import { quoteMail, staffQuoteMail, type Mail } from '../mail/templates.ts';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z, ZodError } from 'zod';
import type { Pool } from 'pg';
import { withTx } from '../db/pool.ts';
import { AuthError, invalidCode, requestLoginCode, verifyLoginCode } from '../auth/codes.ts';
import { hashPassword, verifyPassword } from '../auth/password.ts';
import { createSession, destroySession, findSession, tokenHash } from '../auth/sessions.ts';
import { can, type Role } from '../auth/permissions.ts';
import { loadCatalog } from '../catalog.ts';
import { createOrder, OrderError } from '../orders.ts';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ALLOWED_EXT, MAX_BYTES, localStore, safeName, type FileStore } from '../storage.ts';
import { advance, assignDriver, cancelOrder, completeFromPrimeFlow, decideProof, FlowError, markPaid, releaseDownloads, sendProof, simulatePaid, type Actor } from '../orderFlow.ts';
import { PricingError, priceCart, priceLine, type OrderLineInput } from '../pricing/index.ts';
import { PAID_ORDER, staffBoard, staffProducts } from '../staffViews.ts';
import { productSales, salesOrders, salesReport, validRange, validUnit } from '../reports.ts';
import { buildInvoicesPdf, loadInvoiceData, type InvoiceData } from '../invoice/pdf.ts';
import { checkJobLink, JOB_LINK_DAYS, jobLink, jobPageHtml } from '../jobPage.ts';
import { purgeOldViews, recordView, trafficReport } from '../traffic.ts';
import { announcementStatus, sendAnnouncementBatch, unsubOk } from '../announce.ts';
import { newSiteMail } from '../mail/templates.ts';
import { wlcm27Mail } from '../mail/wlcm27.ts';
import { checkReusePass, reorderLines } from '../reorder.ts';
import { BROWSER_EVENTS, browserEvent, metaFeedXml, notifyPurchase, sendMetaEvents, type MarketingConfig } from '../marketing/meta.ts';
import { customerOrderView, mediaRef, ORDER_COLUMNS, publicProducts, type OrderRow } from '../serialize.ts';
import { ALL_STAGES } from '../flow.ts';
import { providerDef, type Settings } from '../settings.ts';
import { checkPending, confirmPayment, rememberTrack, startPayment, type PaymentsConfig } from '../payments/service.ts';
import { GatewayError, testDeema, testUpayments } from '../payments/gateways.ts';
import { ARTWORK_EXT, INCOMING, MAX_FILES_PER_ITEM, purgeAbandonedUploads, purgeExpiredFiles, purgeOrphanOrderFiles, UPLOAD_STAGES } from '../orderFiles.ts';
import { deleteOrder, deleteProducts, DeleteError, eraseCustomer } from '../deletion.ts';
import { legacyTarget } from '../legacyUrls.ts';
import { metaCatalogRows, toCsv } from '../marketing/metaCsv.ts';
import { categoryLanding, productLanding, renderLanding, ROBOTS, SITE, sitemapXml, type Landing } from '../seo.ts';
import { importProductTexts } from '../importTexts.ts';
import { prepareUvFile } from '../uvPrep.ts';
import { designerHealth, registerDesigner } from '../designer.ts';
import { apnsConfig, deadToken, flushPush, sendPush, TOKEN_RE } from '../apns.ts';
import { AddressError, addAddress, listAddresses, removeAddress, setDefaultAddress, updateAddress } from '../addresses.ts';
import { checkStaffFileLink, staffFileLink } from '../staffFileLink.ts';
import { preparePopFiles } from '../popPrep.ts';
import { cardPreview, prepareCardFiles } from '../cardPrep.ts';
import { cupPreview, prepareCupFiles } from '../cupPrep.ts';
import { prepareStickerFiles, stickerPreview } from '../stickerPrep.ts';
import { CUP_MAX_DESIGNS } from '../print/cupMock.ts';
import { STAND, STAND_MAX_POINTS } from '../print/stand.ts';
import { prepareStandFiles } from '../standPrep.ts';
import { prepareCalFiles } from '../calPrep.ts';
import { prepareNameFiles } from '../namePrep.ts';
import { CAL_MONTHS } from '../print/photoCal.ts';
import { preparePaperCupFiles } from '../paperCupPrep.ts';
import { prepareBoxFiles } from '../boxPrep.ts';
import { UvTiffError } from '../uvTiff.ts';
import { SET_SIZES } from '../pricing/geometry.ts';
import { editOrderContact } from '../orderContact.ts';
import { adminReviews, moderateReview, publicReviews, reviewForm, ReviewError, submitReview } from '../reviews.ts';
import { PdfError } from '../pdfRaster.ts';
import { CardError } from '../print/cardSheet.ts';
import { alertNewOrder, pushToStaff, validPushEndpoint, vapidKeys } from '../webPush.ts';
import { checkFileLink, primeFlowStatus, queuePrimeFlow, readStatusNotice, runPrimeFlow } from '../primeFlow.ts';
import { authUrl, disconnect as qbDisconnect, finishConnect, makeState, qbStatus, readState, runSync as qbRun } from '../quickbooks.ts';
import { copyPhotos, imageType, photoStatus, removePhotoObject, uploadPhoto, type PhotoStore } from '../mediaCopy.ts';

export type Mailer = { sendLoginCode(email: string, code: string, lang: 'ar' | 'en'): Promise<void> };
export type AppleVerifier = { verify(identityToken: string): Promise<{ sub: string; email?: string }> };
export type AppConfig = {
  cookieSecure: boolean;          // true in production (HTTPS)
  allowedOrigins: string[];       // the storefront and admin origins that may call this API from a browser
  codePepper: string;             // secret used to hash sign-in codes
  sessionDays: number;
  rateLimit: boolean;
  trustProxy: boolean;            // read the client IP from X-Forwarded-For (only behind your own proxy)
  fileStore?: FileStore;          // where digital product files live (private Supabase bucket in production)
  digitalDir?: string;            // development: a folder on disk, used when no fileStore is given
  marketing?: MarketingConfig;    // Meta pixel / server events / catalogue feed; all optional
  orderFileStore?: FileStore;     // private bucket for customer artwork
  fileRetentionDays?: number;     // how long artwork is kept after upload (default 90)
  /** Keeps work going after the answer is sent (Vercel's waitUntil). False: not possible here, so the work is waited for. */
  background?: (work: Promise<unknown>) => boolean;
  cronSecret?: string;            // lets the scheduler call /internal/purge-files
  photoStore?: PhotoStore;        // public bucket for product photos (copied from the old site)
  /** tests only: answers instead of Claude */ translateAsk?: import('../translate.ts').Ask;
  mail?: { flush(): Promise<unknown>; resendOrder?(number: string, who: 'customer' | 'owners' | 'both'): Promise<unknown>; send?(to: string, mail: import('../mail/templates.ts').Mail): Promise<string> };   // sends queued order emails (Resend)
  appleFetch?: Parameters<typeof appleToken>[4];
  googleFetch?: Parameters<typeof redeemCode>[4];   // tests stand in for Google
  settings?: Settings;            // keys entered in the admin page (encrypted in the database)
  payments?: PaymentsConfig;      // real payment gateways; absent = only the test button / staff-recorded payments
  testMode?: boolean;             // TEST SITE: enables the fake payment button. Must be off in production.
};
export type AppDeps = { pool: Pool; mailer: Mailer; apple: AppleVerifier; config: AppConfig };

const CUSTOMER_COOKIE = 'ps', STAFF_COOKIE = 'ps_staff', CART_COOKIE = 'ps_cart';

// ───────────── request shapes ─────────────
/** Invisible characters (text-direction marks, zero-width spaces) come along with copied or auto-filled addresses; they are dropped, never refused. */
const visible = (v: string) => v.replace(/\p{Cf}/gu, '');
const email = z.string().max(400).transform(visible).pipe(z.string().trim().toLowerCase().email().max(200));
/** Arabic-Indic and Persian digits are accepted anywhere a number is typed and stored as 0-9. */
const latinDigits = (v: string) => v.replace(/[\u0660-\u0669]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[\u06f0-\u06f9]/g, c => String(c.charCodeAt(0) - 0x6f0));
const phone = z.string().trim().max(30).transform(latinDigits);
const mm = z.number().finite().min(-2000).max(4000), hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const cupFace = z.object({ w: z.number().min(0.2).max(5), h: z.number().min(0.1).max(5), x: z.number().min(-3).max(3), y: z.number().min(-3).max(3), rot: z.number().finite().min(-360).max(360).optional(), same: z.boolean().optional() }).strict();
const facePlan = z.object({ x: mm, y: mm, w: z.number().positive().max(4000), h: z.number().positive().max(4000), bg: hex, strip: hex.optional(), page: z.number().int().min(1).max(50).optional(), tile: z.boolean().optional(), rot: z.number().finite().min(-360).max(360).optional(), flat: z.boolean().optional(),
  crop: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0.01).max(1), z.number().min(0.01).max(1)]).refine(c => c[0] + c[2] <= 1.001 && c[1] + c[3] <= 1.001, 'Outside the file').optional() }).strict();
const line = z.object({
  productId: z.number().int().positive(), qty: z.number().int().positive().max(1_000_000),
  options: z.record(z.string(), z.string()).optional(),
  extras: z.record(z.string().max(60), z.union([z.string().max(600), z.array(z.string().max(80)).max(30)])).optional(),
  bag: z.object({ w: z.number(), h: z.number(), d: z.number(), paper: z.string(), handle: z.string() }).optional(),
  sticker: z.object({ w: z.number(), h: z.number(), lamination: z.boolean().optional(), cutting: z.boolean().optional(), shape: z.string().max(30).optional(), background: z.boolean().optional(), set: z.enum(['A4', 'A5', 'A6']).optional(), lay: z.enum(['up', 'side']).optional(), approved: z.literal(true).optional() })
    .transform(s => (s.set ? { ...SET_SIZES[s.set], set: s.set, lamination: s.lamination, background: s.background, ...(s.lay ? { lay: s.lay } : {}), ...(s.approved ? { approved: s.approved } : {}) } : s)).optional(),   // a ready sheet: its size is ours, whatever the browser sent
  diecut: z.object({ w: z.number(), h: z.number(), lamination: z.enum(['', 'matt', 'gloss']).optional(), sides: z.enum(['single', 'double']).optional(), shape: z.string().max(30).optional(), hole: z.boolean().optional() }).optional(),
  cup: z.object({ outside: cupFace.optional(), inside: cupFace.optional(), approved: z.literal(true), count: z.number().int().min(1).max(10_000).optional(),
    more: z.array(z.object({ outside: cupFace.optional(), inside: cupFace.optional(), count: z.number().int().min(1).max(10_000) }).strict().refine(c => c.outside || c.inside, 'No design')).max(CUP_MAX_DESIGNS - 1).optional() }).strict().refine(c => c.outside || c.inside, 'No design').optional(),
  stand: z.object({ x: mm, y: mm, w: z.number().positive().max(6000), h: z.number().positive().max(6000), rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), page: z.number().int().min(1).max(50).optional(), approved: z.literal(true),
    cut: z.array(z.tuple([z.number().finite().min(-1).max(STAND.w + 1), z.number().finite().min(-1).max(STAND.h + 1)])).min(3).max(STAND_MAX_POINTS).optional() }).strict().optional(),
  /** Photo calendar: which picture each month shows, and the part of it. */
  months: z.object({ approved: z.literal(true), list: z.array(z.object({ d: z.number().int().min(1).max(CAL_MONTHS), p: z.number().int().min(1).max(50).optional(), r: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
    c: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0.02).max(1), z.number().min(0.02).max(1)]).refine(c => c[0] + c[2] <= 1.001 && c[1] + c[3] <= 1.001, 'Outside the picture') }).strict()).length(CAL_MONTHS) }).strict().optional(),
  design: z.object({ front: facePlan, back: facePlan.extend({ same: z.boolean().optional() }).strict().optional(), approved: z.literal(true), cut: z.array(z.tuple([z.number().finite().min(-1).max(1200), z.number().finite().min(-1).max(1200)])).min(8).max(1500).optional(), sides: facePlan.extend({ same: z.boolean().optional() }).strict().optional(), base: facePlan.extend({ same: z.boolean().optional() }).strict().optional(), top: facePlan.extend({ same: z.boolean().optional() }).strict().optional(), tray: hex.optional(), turn: z.union([z.literal(0), z.literal(1)]).optional() }).strict().optional(),
  artwork: z.enum(['uploaded', 'designer', 'later']).optional(),
  /** The secret of an answered quote: the server takes the product, choices and price from it. */
  quote: z.string().max(60).optional(),
}).strict();
const address = z.object({
  governorateId: z.number().int(), areaId: z.number().int(), block: z.string().trim().min(1).max(20), street: z.string().trim().min(1).max(100), avenue: z.string().max(50).optional(), house: z.string().max(30).optional(),
  building: z.string().max(30).optional(), floor: z.string().max(20).optional(), apartment: z.string().max(20).optional(), notes: z.string().max(300).optional(), recipient: z.string().max(100), phone,
  // the pin the customer dropped on the map (inside Kuwait)
  lat: z.number().min(28.4).max(30.2).optional(), lng: z.number().min(46.4).max(48.8).optional(),
});
/** What the browser knows about the ad the customer came from. It must never stop an order: long links are cut (Instagram adds hundreds of characters), and anything else that is not as expected is left out. */
const cut = (n: number) => z.string().transform(v => v.slice(0, n)).optional().catch(undefined), whole = (n: number) => z.string().max(n).optional().catch(undefined);   // a click id is only good whole
const orderTracking = z.object({ consent: z.literal(true), fbp: whole(200), fbc: whole(1000), url: cut(1000), utm: z.record(z.string(), z.unknown()).transform(o => Object.fromEntries(Object.entries(o).filter(([k, v]) => k.length <= 40 && typeof v === 'string').slice(0, 10).map(([k, v]) => [k, (v as string).slice(0, 120)]))).optional().catch(undefined) }).optional().catch(undefined);
const orderBody = z.object({
  contact: z.object({ email, name: z.string().trim().max(100), phone }),
  lines: z.array(line).min(1).max(50),
  delivery: z.discriminatedUnion('method', [z.object({ method: z.literal('delivery'), address }), z.object({ method: z.literal('pickup') }), z.object({ method: z.literal('digital') })]),
  couponCode: z.string().max(40).optional(), paymentMethod: z.enum(['knet', 'card', 'deema']), proofRequested: z.boolean().optional(), whatsappOptin: z.boolean().optional(),
  customerNote: z.string().max(1000).optional(),
  /** The owner's test code (admin › Integrations › Test orders): the order is placed without the payment gateway. */
  testCode: z.string().trim().max(60).optional(),
  /** Only sent by the browser when the visitor accepted tracking. */
  tracking: orderTracking,
  company: z.object({ name: z.string().max(150), taxNumber: z.string().max(50).optional() }).optional(),
  gift: z.object({ name: z.string().max(100), phone: phone.optional(), note: z.string().max(300).optional() }).optional(),
}).strict();

/** A small preview of a stored file: a picture, or page 1 of a PDF / PDF-compatible .ai, as a JPEG at most 480 px. Made on request, never kept. */
async function fileThumb(st: FileStore, key: string, max = 480) {
  const data = await st.read(key, 60 * 1024 * 1024);
  if (!data) throw new FlowError('NOT_FOUND', 'The file is missing or too large to preview');
  try {
    const { default: sharp } = await import('sharp');
    const src = data.subarray(0, 1024).indexOf('%PDF') >= 0 ? await (await import('../pdfRaster.ts')).pdfFirstPagePng(data, Math.max(640, max)) : data;
    const out = await sharp(src, { limitInputPixels: 200_000_000 }).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 78 }).toBuffer();
    return new Response(new Uint8Array(out), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
  } catch { throw new FlowError('NOT_FOUND', 'No preview for this file type'); }
}

const STAFF_REMEMBER_DAYS = 60;
const INVOICES_AT_ONCE = 100;   // keeps the PDF under the host's response size limit

/** A gateway's notice: JSON, or UPayments' plain `key=value&key=value` text (its values are not URL-encoded). */
function readNotice(raw: string): Record<string, unknown> | null {
  if (!raw || raw.length > 20_000) return null;
  try { const j = JSON.parse(raw); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { /* not JSON */ }
  const out: Record<string, unknown> = Object.create(null);
  for (const part of raw.split('&')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
  return Object.keys(out).length ? out : null;
}

export function buildApp({ pool, mailer, apple, config }: AppDeps) {
  const app = new Hono();

  // ───────────── cross-cutting: headers, CSRF, JSON only, rate limit, errors ─────────────
  app.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');   // public pages (robots, sitemap, product pages) set their own
    c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'no-referrer');
  });
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const origin = c.req.header('origin');
      const sameOrigin = (() => { try { return !!origin && new URL(origin).host === c.req.header('host'); } catch { return false; } })();   // site and API served together
      const fromApple = c.req.method === 'POST' && c.req.path === '/auth/apple/callback' && (!origin || origin === 'https://appleid.apple.com' || origin === 'null');   // Apple's form; the signed trip cookie and state decide
      if (origin && !sameOrigin && !fromApple && !config.allowedOrigins.includes(origin)) return c.json({ error: 'BAD_ORIGIN', message: 'Request not allowed from this origin' }, 403);
      const ct = c.req.header('content-type') ?? '';
      const rawUpload = c.req.method === 'PUT' && (/^\/staff\/products\/\d+\/digital-file\/content$/.test(c.req.path) || /^\/staff\/orders\/\d+\/proof\/content$/.test(c.req.path) || /^\/orders\/[\w-]+\/items\/\d+\/files\/content$/.test(c.req.path) || c.req.path === '/uploads/content') && c.req.header('x-prime-upload') === '1';   // a custom header cannot be sent cross-site without a CORS preflight, so this is as safe as JSON-only
      const unsubPost = c.req.method === 'POST' && c.req.path === '/unsubscribe';   // signed link, no cookies: mail apps post it as a form
      const fromUpayments = c.req.method === 'POST' && c.req.path === '/payments/upayments/webhook';   // plain key=value text, no cookies; UPayments itself is asked before anything is believed
      if (!rawUpload && !unsubPost && !fromApple && !fromUpayments && !ct.startsWith('application/json')) return c.json({ error: 'UNSUPPORTED_MEDIA_TYPE', message: 'Send JSON' }, 415);
    }
    await next();
  });
  const hits = new Map<string, number[]>();
  const limited = (c: Context, group: string, max: number) => {
    if (!config.rateLimit) return false;
    const ip = (config.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0].trim() : undefined) ?? 'unknown';
    const key = `${group}:${ip}`, now = Date.now();
    const list = (hits.get(key) ?? []).filter(t => now - t < 60_000);
    list.push(now); hits.set(key, list);
    return list.length > max;
  };
  const tooMany = (c: Context) => c.json({ error: 'RATE_LIMIT', message: 'Too many requests. Try again in a minute.' }, 429);

  app.onError((e, c) => {
    if (e instanceof ZodError && c.req.method === 'POST' && ['/orders', '/price', '/quotes'].includes(c.req.path)) console.error('refused', c.req.path, e.issues.slice(0, 8).map(i => `${i.path.join('.')}:${i.code}`).join(' '));   // which field, never what was in it
    if (e instanceof ZodError) return c.json({ error: 'BAD_REQUEST', message: 'Check the fields and try again', issues: e.issues.map(i => ({ path: i.path.join('.'), message: i.message })) }, 400);
    if (e instanceof SyntaxError) return c.json({ error: 'BAD_REQUEST', message: 'Invalid JSON' }, 400);
    if (e instanceof PricingError || e instanceof OrderError) return c.json({ error: e.code, message: e.message, field: e.field }, 422);
    if (e instanceof FlowError) {
      const status = e.code === 'NOT_FOUND' ? 404 : e.code === 'FORBIDDEN' ? 403 : ['STALE_STAGE', 'ALREADY_FINAL', 'BAD_TRANSITION'].includes(e.code) ? 409 : 422;
      return c.json({ error: e.code, message: e.message }, status);
    }
    if (e instanceof ReviewError) return c.json({ error: e.code, message: 'This review could not be processed' }, e.status);
    if (e instanceof AddressError) return c.json({ error: e.code, message: e.message }, e.code === 'NOT_FOUND' ? 404 : 400);
    if (e instanceof DeleteError) return c.json({ error: e.code, message: e.message }, e.code === 'NOT_FOUND' ? 404 : 409);
    if (e instanceof AuthError) return c.json({ error: e.code, message: e.message }, e.code === 'RATE_LIMIT' ? 429 : 401);
    console.error(e);   // never leak internals to the client
    return c.json({ error: 'INTERNAL', message: 'Something went wrong' }, 500);
  });

  // ───────────── sessions ─────────────
  const cookieOpts = { httpOnly: true, secure: config.cookieSecure, sameSite: 'Lax' as const, path: '/', maxAge: config.sessionDays * 86400 };
  const customerId = async (c: Context) => (await findSession(pool, getCookie(c, CUSTOMER_COOKIE), 'customer'))?.customerId ?? null;
  const requireCustomer = async (c: Context) => { const id = await customerId(c); if (!id) throw new AuthError('UNAUTHENTICATED', 'Sign in first'); return id; };
  const requireStaff = async (c: Context) => {
    const s = await findSession(pool, getCookie(c, STAFF_COOKIE), 'staff');
    const st = s ? (await pool.query<{ id: number; name: string; role: Role; active: boolean }>('SELECT id, name, role, active FROM staff WHERE id = $1', [s.staffId])).rows[0] : null;
    if (!st || !st.active) throw new AuthError('UNAUTHENTICATED', 'Sign in first');
    return { actor: { kind: 'staff', id: st.id, role: st.role } as Actor & { kind: 'staff' }, name: st.name };
  };
  /** Customers stay signed in, on the site and in the app: 400 days (the longest a browser keeps a cookie), counted again from every visit. Only signing out ends it. */
  const CUSTOMER_DAYS = 400, customerCookie = { ...cookieOpts, maxAge: CUSTOMER_DAYS * 86400 };
  const startCustomerSession = async (c: Context, id: number) => {
    const token = await withTx(pool, db => createSession(db, { customerId: id }, CUSTOMER_DAYS, c.req.header('user-agent')));
    setCookie(c, CUSTOMER_COOKIE, token, customerCookie);
  };
  const keepSignedIn = async (c: Context) => {
    const token = getCookie(c, CUSTOMER_COOKIE); if (!token) return;
    await pool.query('UPDATE sessions SET expires_at = now() + make_interval(days => $2) WHERE token_hash = $1 AND customer_id IS NOT NULL AND expires_at > now()', [tokenHash(token), CUSTOMER_DAYS]);
    setCookie(c, CUSTOMER_COOKIE, token, customerCookie);
  };
  /** Name and phone come from the profile, or from the latest order while the profile has none, so a customer is greeted by name and not by email. */
  const me = async (id: number) => (await pool.query<{ id: number; email: string; name: string | null; phone: string | null; language: string }>(
    `SELECT c.id, c.email, c.language,
            coalesce(nullif(trim(c.name), ''), (SELECT trim(o.contact_name) FROM orders o WHERE o.customer_id = c.id AND trim(coalesce(o.contact_name, '')) <> '' ORDER BY o.id DESC LIMIT 1)) AS name,
            coalesce(nullif(trim(c.phone), ''), (SELECT o.contact_phone FROM orders o WHERE o.customer_id = c.id AND trim(coalesce(o.contact_phone, '')) <> '' ORDER BY o.id DESC LIMIT 1)) AS phone
       FROM customers c WHERE c.id = $1`, [id])).rows[0];
  /** A verified email owns the guest orders that were placed with it. */
  const attachGuestOrders = (db: { query: Pool['query'] }, id: number, mail: string) => db.query('UPDATE orders SET customer_id = $1, guest_email = NULL WHERE guest_email = $2 AND customer_id IS NULL', [id, mail]);

  app.get('/health', c => c.json({ ok: true, background: config.background?.(Promise.resolve()) ?? false }));   // background: work can go on after an answer

  // ───────────── old WordPress addresses: permanent redirects so search results and saved links keep working ─────────────
  const legacyDb = {
    productSlugByWooId: async (id: number) => (await pool.query<{ slug_en: string }>("SELECT slug_en FROM products WHERE woo_id = $1 AND status = 'published'", [id])).rows[0]?.slug_en ?? null,
    categoryExists: async (slug: string) => (await pool.query('SELECT 1 FROM categories WHERE slug = $1', [slug])).rowCount! > 0,
  };
  // The store page, fetched from the site itself and kept for five minutes: product and category pages are this page with their own head tags.
  const shellCache = { html: '', at: 0 };
  const storeShell = async () => {
    if (shellCache.html && Date.now() - shellCache.at < 300_000) return shellCache.html;
    const r = await fetch(`${SITE}/`, { signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'PrimeStore/landing' } });
    if (!r.ok) throw new Error(`store page answered ${r.status}`);
    shellCache.html = await r.text(); shellCache.at = Date.now();
    return shellCache.html;
  };
  const landingPage = async (c: Context, l: Landing) => {
    try {
      const html = renderLanding(await storeShell(), l);
      c.header('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
      return c.html(html);
    } catch { return c.redirect(`/${l.hash}`, 302); }   // the store page could not be read: send the visitor straight to the app
  };
  const legacy = async (c: Context) => {
    const path = new URL(c.req.url).pathname;
    const parts = path.split('/').filter(Boolean); if (parts[0] === 'ar') parts.shift();
    const name = (() => { try { return decodeURIComponent(parts[parts.length - 1] ?? '').toLowerCase(); } catch { return ''; } })();
    // Real, readable pages for search engines and link previews.
    if (parts[0] === 'product' && parts.length === 2 && name) { const l = await productLanding(pool, name); if (l) return l.path === `/product/${encodeURIComponent(name)}/` ? landingPage(c, l) : c.redirect(l.path, 301); }   // an earlier link of a renamed product moves to the new one
    if (parts[0] === 'product-category' && name) { const l = await categoryLanding(pool, name); if (l) return landingPage(c, l); }
    const to = await legacyTarget(path, legacyDb);
    if (!to) return c.notFound();
    // An old WordPress address that maps to a product or category goes to its new readable address, not to the app's hash route.
    const prod = /^\/#\/product\/(.+)$/.exec(to), cat = /^\/#\/shop\/(.+)$/.exec(to);
    return c.redirect(prod ? `/product/${prod[1]}/` : cat ? `/product-category/${cat[1]}/` : to, 301);
  };
  /** The store's address with a product or category in it (/?p=<slug>#/product/<slug>, what the address bar shows): the same page with that product's title and picture for link previews. */
  app.get('/', async (c, next) => {
    const p = c.req.query('p'), cat = c.req.query('c');
    const l = p ? await productLanding(pool, p.toLowerCase()) : cat ? await categoryLanding(pool, cat.toLowerCase()) : null;
    return l ? landingPage(c, l) : p || cat ? c.redirect('/', 302) : next();
  });
  app.get('/robots.txt', c => { c.header('Content-Type', 'text/plain; charset=utf-8'); c.header('Cache-Control', 'public, max-age=3600'); return c.body(ROBOTS); });
  app.get('/sitemap.xml', async c => { c.header('Content-Type', 'application/xml; charset=utf-8'); c.header('Cache-Control', 'public, max-age=3600'); return c.body(await sitemapXml(pool)); });
  for (const route of ['/product/*', '/product-category/*', '/ar', '/ar/*', '/shop', '/shop/', '/cart', '/cart/', '/checkout', '/checkout/', '/my-account', '/my-account/', '/my-account-2/', '/privacy-policy/', '/terms-conditions/', '/terms-conditions-2/', '/contact-us/', '/about-us-2/', '/our-profile/', '/logo-design/', '/design-editor/', '/image-lab/', '/home/', '/home-2/', '/enquiry-cart/'])
    app.get(route, legacy);
  /** Public, non-secret settings the storefront needs. The pixel id is public by design; the access token never leaves the server. */
  /** Marketing settings: keys saved in the admin page win over environment variables. */
  const marketingNow = async () => {
    if (!config.marketing && !config.settings) return undefined;
    const v = config.settings ? await config.settings.values('meta') : {};
    return { ...(config.marketing ?? { siteUrl: '' }), metaPixelId: v.pixel_id || config.marketing?.metaPixelId, metaCapiToken: v.capi_token || config.marketing?.metaCapiToken, metaTestEventCode: v.test_event_code || config.marketing?.metaTestEventCode };
  };
  /** Public, harmless facts the storefront needs: the pixel id, whether the test button exists, and which gateways have keys (never the keys). */
  /** Countries whose law wants a yes before any measuring: the EU, the EEA, the UK and Switzerland. Elsewhere visitors are told, and can switch it off. */
  const ASK_FIRST = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH'.split(' '));
  app.get('/config/public', async c => {
    const ready = async (id: string) => !!(config.payments && config.settings && (await config.settings.get(id, 'api_key')));
    const mapsKey = ((await config.settings?.get('googlemaps', 'browser_key')) ?? '').trim();   // a browser key is public by design (restricted to our domain in Google Cloud)
    const land = (c.req.header('x-vercel-ip-country') ?? '').toUpperCase();   // set by the host; when it is missing we ask first
    return c.json({ metaPixelId: (await marketingNow())?.metaPixelId ?? null, askConsent: !/^[A-Z]{2}$/.test(land) || ASK_FIRST.has(land), googleLogin: !!(await googleKeys()), appleLogin: !!(await appleKeys(config.settings))?.servicesId, googleMapsKey: /^AIza[\w-]{30,60}$/.test(mapsKey) ? mapsKey : null, testMode: !!config.testMode, maxUploadMb: Math.floor(MAX_BYTES / 1048576), payments: { upayments: await ready('upayments'), deema: await ready('deema') } });
  });
  /** The browser reports each pixel event here too (only after the visitor accepted tracking), and we pass it to Meta's Conversions API with the same id. */
  app.post('/marketing/event', async c => {
    if (limited(c, 'mkt', 120)) return tooMany(c);
    const b = z.object({
      name: z.enum(BROWSER_EVENTS), id: z.string().regex(/^[\w.-]{8,80}$/), url: z.string().max(600).optional(),
      fbp: z.string().regex(/^fb\.[\w.-]{5,120}$/).optional(), fbc: z.string().regex(/^fb\.[\w.-]{5,1000}$/).optional(),
      data: z.object({ value: z.number().min(0).max(100000).optional(), content_ids: z.array(z.string().max(20)).max(50).optional(), content_name: z.string().max(200).optional(), num_items: z.number().int().min(0).max(10000).optional() }).strict().optional(),
    }).strict().parse(await c.req.json());
    const m = await marketingNow();
    if (!m?.metaPixelId || !m.metaCapiToken) return c.body(null, 204);
    const site = (() => { try { return new URL(m.siteUrl || `https://${c.req.header('host')}`).host; } catch { return ''; } })();
    const url = (() => { try { return b.url && new URL(b.url).host === site ? b.url : undefined; } catch { return undefined; } })();   // only our own pages
    const ip = config.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0].trim() : undefined;
    await sendMetaEvents(m, [browserEvent({ ...b, url, ip, ua: c.req.header('user-agent')?.slice(0, 400) })]);
    return c.body(null, 204);
  });
  /** Meta product catalogue as CSV (public, cached for an hour). Commerce Manager fetches it on a schedule. */
  app.get('/feeds/meta-catalog.csv', async c => {
    const { rows } = await metaCatalogRows(pool);
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'inline; filename="prime-meta-catalog.csv"');
    c.header('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    return c.body(toCsv(rows));
  });
  app.get('/marketing/meta-feed.xml', async c => {
    const m = await marketingNow();
    if (!m) return c.text('Not configured', 404);
    c.header('content-type', 'application/xml; charset=utf-8'); c.header('cache-control', 'public, max-age=900');
    return c.body(await metaFeedXml(pool, m, c.req.query('lang') === 'ar' ? 'ar' : 'en'));
  });
  const qbDeps = () => (config.settings ? { pool, settings: config.settings } : null);
  /** Sends paid orders to QuickBooks. Never lets a slow or failing QuickBooks hold up (or break) the payment; failures stay queued and the scheduler retries. */
  const toQuickBooks = async () => { const d = qbDeps(); if (!d) return; try { await Promise.race([qbRun(d, { limit: 3 }), new Promise(r => setTimeout(r, 12_000))]); } catch (e) { console.error('quickbooks hook failed', e instanceof Error ? e.message : e); } };
  const pfDeps = () => (config.settings ? { pool, settings: config.settings, siteUrl: config.payments?.publicUrl ?? config.marketing?.siteUrl ?? '', linkSecret: config.codePepper } : null);
  /** Pushes paid orders to the Prime Flow production board. Same rule as QuickBooks: never in the way of the payment; failures stay queued. */
  const toPrimeFlow = async () => { const d = pfDeps(); if (!d || !d.siteUrl) return; try { await Promise.race([runPrimeFlow(d, { limit: 3 }), new Promise(r => setTimeout(r, 12_000))]); } catch (e) { console.error('primeflow hook failed', e instanceof Error ? e.message : e); } };
  /** True when `code` is the owner's test-order code. Case-insensitive, compared in constant time; no code saved means no test orders. */
  const isTestCode = async (code: string | undefined) => {
    const saved = code ? await config.settings?.get('testorders', 'code') : undefined;
    if (!saved || !code) return false;
    const h = (s: string) => createHash('sha256').update(s.trim().toUpperCase()).digest();
    return timingSafeEqual(h(saved), h(code));
  };
  const ofStore: FileStore | null = config.orderFileStore ?? (config.digitalDir ? localStore(config.digitalDir) : null);
  const pushDeps = () => (config.settings ? { pool, settings: config.settings, subject: config.payments?.publicUrl ?? config.marketing?.siteUrl ?? 'https://primekw.net' } : null);
  /** Any other alert to staff phones. Never in the way of the request. */
  const tellStaff = async (build: Parameters<typeof pushToStaff>[1]) => { const d = pushDeps(); if (!d) return; try { await Promise.race([pushToStaff(d, build), new Promise(r => setTimeout(r, 6_000))]); } catch (e) { console.error('staff alert failed', e instanceof Error ? e.message : e); } };
  /** Tells staff phones about a new paid order (once per order). Never in the way of the payment. */
  const alertStaff = async (orderId: number) => { const d = pushDeps(); if (!d) return; try { await Promise.race([alertNewOrder(d, orderId), new Promise(r => setTimeout(r, 9_000))]); } catch (e) { console.error('order alert failed', e instanceof Error ? e.message : e); } };
  const purchased = async (orderId: number) => { const m = await marketingNow(); if (m) await notifyPurchase(pool, m, orderId); await flushMail(); await flushPhones(); await Promise.all([toQuickBooks(), toPrimeFlow(), alertStaff(orderId), missingPrints(orderId)]); };
  /** Sends whatever the order flow queued. Never lets an email problem break the request that triggered it. */
  /** Work the customer does not have to wait for: print files, emails, alerts. */
  const later = async (work: () => Promise<unknown>) => { const p = work().catch(e => { console.error('background work failed', e instanceof Error ? e.message : e); }); if (!config.background?.(p)) await p; };
  const flushMail = async () => { try { await config.mail?.flush(); } catch (e) { console.error('email flush failed', e instanceof Error ? e.message : e); } };
  const flushPhones = async () => { if (!config.settings) return; try { await flushPush(pool, config.settings); } catch (e) { console.error('push flush failed', e instanceof Error ? e.message : e); } };

  // ───────────── customer sign-in: email code, password, Apple ─────────────
  app.post('/auth/code/request', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const { email: mail, language } = z.object({ email, language: z.enum(['ar', 'en']).default('ar') }).parse(await c.req.json());
    const ip = config.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? null : null;
    const code = await withTx(pool, db => requestLoginCode(db, config.codePepper, mail, ip));
    await mailer.sendLoginCode(mail, code, language);
    return c.json({ sent: true });                      // same answer whether or not the email has an account
  });
  app.post('/auth/code/verify', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const { email: mail, code } = z.object({ email, code: z.string().max(12).transform(latinDigits).pipe(z.string().regex(/^\d{6}$/)) }).parse(await c.req.json());
    // A wrong guess must be committed (so the attempt counts), then refused: hence the id is null, not an exception, inside the transaction.
    const id = await withTx(pool, async db => {
      if (!(await verifyLoginCode(db, config.codePepper, mail, code))) return null;
      const row = (await db.query<{ id: number }>(
        'INSERT INTO customers (email, email_verified) VALUES ($1, true) ON CONFLICT (email) DO UPDATE SET email_verified = true, last_seen_at = now() RETURNING id', [mail])).rows[0];
      await attachGuestOrders(db as never, row.id, mail);
      return row.id;
    });
    if (id === null) throw invalidCode();
    await startCustomerSession(c, id);
    return c.json({ customer: await me(id) });
  });
  app.post('/auth/login', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const { email: mail, password } = z.object({ email, password: z.string().max(200) }).parse(await c.req.json());
    const row = (await pool.query<{ id: number; password_hash: string | null }>('SELECT id, password_hash FROM customers WHERE email = $1', [mail])).rows[0];
    if (!(await verifyPassword(password, row?.password_hash))) throw new AuthError('INVALID_LOGIN', 'Email or password is not right');
    await startCustomerSession(c, row.id);
    return c.json({ customer: await me(row.id) });
  });
  /** Continue with Google: off until both values are saved in the admin. */
  const googleKeys = async (): Promise<GoogleKeys | null> => { const v = await config.settings?.values('googlelogin'); const id = v?.client_id?.trim() ?? '', secret = v?.client_secret?.trim() ?? ''; return /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) && secret ? { clientId: id, clientSecret: secret } : null; };
  const googleSite = () => (config.payments?.publicUrl || config.marketing?.siteUrl || 'https://primekw.net').replace(/\/+$/, '');
  const googleBack = () => `${googleSite()}/auth/google/callback`;
  const TRIP_COOKIE = 'ps_google', tripCookie = { httpOnly: true, secure: config.cookieSecure, sameSite: 'Lax' as const, path: '/auth/google' };
  app.get('/auth/google/start', async c => {
    if (limited(c, 'auth', 20)) return tooMany(c);
    const site = googleSite(), host = c.req.header('host');
    if (host && site.startsWith('https://') && host === `www.${new URL(site).host}`) return c.redirect(`${site}/auth/google/start?${new URL(c.req.url).searchParams}`, 302);   // the answer comes back to the main address, so the trip starts there
    const k = await googleKeys(); if (!k) return c.redirect(`${site}/#/account`, 302);
    const t = newTrip(tripBack(c.req.query('back')));
    setCookie(c, TRIP_COOKIE, sealTrip(t, config.codePepper), { ...tripCookie, maxAge: 600 });
    c.header('cache-control', 'no-store');
    return c.redirect(consentUrl(k, googleBack(), t, c.req.query('lang') === 'en' ? 'en' : 'ar'), 302);
  });
  app.get('/auth/google/callback', async c => {
    if (limited(c, 'auth', 20)) return tooMany(c);
    const site = googleSite(), t = openTrip(getCookie(c, TRIP_COOKIE), config.codePepper), k = await googleKeys();
    deleteCookie(c, TRIP_COOKIE, tripCookie);
    c.header('cache-control', 'no-store');
    const code = c.req.query('code');
    if (c.req.query('error') === 'access_denied') return c.redirect(`${site}/#/account`, 302);   // the customer changed their mind
    if (!t || !k || !code || c.req.query('state') !== t.state) return c.redirect(`${site}/#/account?google=failed`, 302);
    try {
      const who = await redeemCode(k, googleBack(), code, t, config.googleFetch);
      const id = await withTx(pool, async db => {
        const bySub = (await db.query<{ id: number }>('UPDATE customers SET last_seen_at = now() WHERE google_sub = $1 RETURNING id', [who.sub])).rows[0];
        if (bySub) return bySub.id;
        const row = (await db.query<{ id: number }>(
          "INSERT INTO customers (email, email_verified, google_sub, name) VALUES ($1, true, $2, $3) ON CONFLICT (email) DO UPDATE SET google_sub = $2, email_verified = true, name = coalesce(nullif(trim(customers.name), ''), $3), last_seen_at = now() RETURNING id", [who.email, who.sub, who.name])).rows[0];
        await attachGuestOrders(db as never, row.id, who.email);
        return row.id;
      });
      await startCustomerSession(c, id);
      return c.redirect(`${site}/#/${t.back}`, 302);
    } catch (e) { console.error('google sign-in failed', e instanceof Error ? e.message : e); return c.redirect(`${site}/#/account?google=failed`, 302); }
  });
  /** One customer per Apple account; an email that already has an account is linked to it. */
  const appleCustomer = (who: { sub: string; email?: string }, name: string | null) => withTx(pool, async db => {
    const bySub = (await db.query<{ id: number }>('UPDATE customers SET last_seen_at = now() WHERE apple_sub = $1 RETURNING id', [who.sub])).rows[0];
    if (bySub) return bySub.id;
    const mail = who.email?.toLowerCase();
    if (!mail) throw new OrderError('BAD_CONTACT', 'Apple did not share an email address', 'email');
    const row = (await db.query<{ id: number }>(
      "INSERT INTO customers (email, email_verified, apple_sub, name) VALUES ($1, true, $2, $3) ON CONFLICT (email) DO UPDATE SET apple_sub = $2, email_verified = true, name = coalesce(nullif(trim(customers.name), ''), $3), last_seen_at = now() RETURNING id", [mail, who.sub, name])).rows[0];
    await attachGuestOrders(db as never, row.id, mail);
    return row.id;
  });
  const appleFetch = config.appleFetch ?? (fetch as never);
  const refreshSeal = createSealer(`prime-store-apple-refresh:${config.codePepper}`);
  const keepRefresh = async (id: number, clientId: string, token?: string) => { if (token) await pool.query('UPDATE customers SET apple_refresh = $2 WHERE id = $1', [id, refreshSeal.seal(JSON.stringify([clientId, token]))]); };
  /** Before an account is erased: Apple is told to forget the sign-in. */
  const forgetApple = async (mail: string) => {
    try {
      const r = (await pool.query<{ apple_refresh: string | null }>('SELECT apple_refresh FROM customers WHERE email = $1', [mail])).rows[0]?.apple_refresh, k = r ? await appleKeys(config.settings) : null;
      if (r && k) { const [clientId, token] = JSON.parse(refreshSeal.open(r)) as [string, string]; await appleRevoke(k, clientId, token, appleFetch); }
    } catch (e) { console.error('Apple was not told about a deleted account', e instanceof Error ? e.message : e); }
  };
  const appleName = (v: unknown) => { const n = (v ?? {}) as { firstName?: unknown; lastName?: unknown }; return [n.firstName, n.lastName].filter(x => typeof x === 'string').join(' ').trim().slice(0, 100) || null; };
  /** The iPhone app: the phone's own Apple sheet gives an identity token. */
  app.post('/auth/apple', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const b = z.object({ identityToken: z.string().max(5000), authorizationCode: z.string().max(500).optional(), firstName: z.string().max(60).nullish(), lastName: z.string().max(60).nullish() }).parse(await c.req.json());
    let who: { sub: string; email?: string };
    try { who = await apple.verify(b.identityToken); } catch { throw new AuthError('INVALID_TOKEN', 'Apple sign-in could not be verified'); }
    const id = await appleCustomer(who, appleName(b));
    if (b.authorizationCode) try { const k = await appleKeys(config.settings); if (k) await keepRefresh(id, APP_BUNDLE_ID, (await appleToken(k, APP_BUNDLE_ID, b.authorizationCode, null, appleFetch)).refresh_token); } catch (e) { console.error('Apple refresh token not kept', e instanceof Error ? e.message : e); }
    await startCustomerSession(c, id);
    return c.json({ customer: await me(id) });
  });
  /** The website: Apple's page, which then posts the answer back here from its own site (hence the SameSite=None trip cookie and the state check). */
  const appleTrip = { httpOnly: true, secure: true, sameSite: 'None' as const, path: '/auth/apple' }, appleBack = () => `${googleSite()}/auth/apple/callback`;
  app.get('/auth/apple/start', async c => {
    if (limited(c, 'auth', 20)) return tooMany(c);
    const site = googleSite(), host = c.req.header('host');
    if (host && site.startsWith('https://') && host === `www.${new URL(site).host}`) return c.redirect(`${site}/auth/apple/start?${new URL(c.req.url).searchParams}`, 302);
    const k = await appleKeys(config.settings); if (!k?.servicesId) return c.redirect(`${site}/#/account`, 302);
    const t = newTrip(tripBack(c.req.query('back')));
    setCookie(c, 'ps_apple', sealTrip(t, config.codePepper), { ...appleTrip, maxAge: 600 });
    c.header('cache-control', 'no-store');
    return c.redirect(appleConsentUrl(k.servicesId, appleBack(), t), 302);
  });
  app.post('/auth/apple/callback', async c => {
    if (limited(c, 'auth', 20)) return tooMany(c);
    const site = googleSite(), t = openTrip(getCookie(c, 'ps_apple'), config.codePepper), k = await appleKeys(config.settings);
    const b = await c.req.parseBody().catch(() => ({} as Record<string, unknown>)), text = (x: unknown) => (typeof x === 'string' ? x.slice(0, 2000) : '');
    deleteCookie(c, 'ps_apple', appleTrip);
    c.header('cache-control', 'no-store');
    if (text(b.error) === 'user_cancelled_authorize') return c.redirect(`${site}/#/account`, 303);
    if (!t || !k?.servicesId || !text(b.code) || text(b.state) !== t.state) return c.redirect(`${site}/#/account?apple=failed`, 303);
    try {
      const tok = await appleToken(k, k.servicesId, text(b.code), appleBack(), appleFetch), who = readAppleToken(tok.id_token, k.servicesId, t.nonce);
      let name: string | null = null; try { name = appleName((JSON.parse(text(b.user) || '{}') as { name?: unknown }).name); } catch { /* Apple sends the name only the first time */ }
      const id = await appleCustomer(who, name);
      await keepRefresh(id, k.servicesId, tok.refresh_token);
      await startCustomerSession(c, id);
      return c.redirect(`${site}/#/${t.back}`, 303);
    } catch (e) { console.error('Apple sign-in failed', e instanceof Error ? e.message : e); return c.redirect(`${site}/#/account?apple=failed`, 303); }
  });
  app.post('/auth/logout', async c => {
    const t = getCookie(c, CUSTOMER_COOKIE); if (t) await destroySession(pool, t);
    deleteCookie(c, CUSTOMER_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
  app.get('/me', async c => { const id = await requireCustomer(c); await keepSignedIn(c); return c.json({ customer: await me(id) }); });
  app.patch('/me', async c => {
    const id = await requireCustomer(c);
    const b = z.object({ name: z.string().trim().max(100).optional(), phone: phone.optional(), language: z.enum(['ar', 'en']).optional() }).strict().parse(await c.req.json());
    await pool.query('UPDATE customers SET name = coalesce($2, name), phone = coalesce($3, phone), language = coalesce($4, language) WHERE id = $1', [id, b.name ?? null, b.phone ?? null, b.language ?? null]);
    return c.json({ customer: await me(id) });
  });
  // ───────────── the customer's saved delivery addresses ─────────────
  const savedAddress = address.extend({ label: z.string().trim().max(40).optional(), isDefault: z.boolean().optional() }).strict();
  const addrId = (c: Context) => { const n = Number(c.req.param('id')); if (!Number.isInteger(n) || n < 1) throw new AddressError('NOT_FOUND', 'Address not found'); return n; };
  app.get('/me/addresses', async c => c.json({ addresses: await listAddresses(pool, await requireCustomer(c)) }));
  app.post('/me/addresses', async c => {
    const id = await requireCustomer(c);
    if (limited(c, 'address', 30)) return tooMany(c);
    return c.json({ addresses: await addAddress(pool, id, savedAddress.parse(await c.req.json())) });
  });
  app.post('/me/addresses/:id', async c => {
    const id = await requireCustomer(c);
    if (limited(c, 'address', 30)) return tooMany(c);
    return c.json({ addresses: await updateAddress(pool, id, addrId(c), savedAddress.parse(await c.req.json())) });
  });
  app.post('/me/addresses/:id/default', async c => c.json({ addresses: await setDefaultAddress(pool, await requireCustomer(c), addrId(c)) }));
  app.delete('/me/addresses/:id', async c => c.json({ addresses: await removeAddress(pool, await requireCustomer(c), addrId(c)) }));
  // ───────────── a server copy of the shopping cart (survives when the device storage is lost, e.g. the iPhone app) ─────────────
  const CART_MAX_BYTES = 200_000;   // a door stand's cut line is a few hundred points
  const cartBody = z.object({ data: z.object({ at: z.number().int().positive(), lines: z.array(z.record(z.string(), z.unknown())).max(50), uploads: z.array(z.record(z.string(), z.unknown())).max(50).default([]), pending: z.record(z.string(), z.unknown()).nullish() }).strict() }).strict();
  app.get('/saved-cart', async c => {
    const id = getCookie(c, CART_COOKIE), who = await customerId(c);
    let row = id && /^[a-f0-9]{48}$/.test(id) ? (await pool.query<{ data: unknown }>('SELECT data FROM carts WHERE id = $1', [id])).rows[0] : undefined;
    if (!row && who) row = (await pool.query<{ data: unknown }>('SELECT data FROM carts WHERE customer_id = $1 ORDER BY updated_at DESC LIMIT 1', [who])).rows[0];
    return c.json({ data: row?.data ?? null });
  });
  app.post('/saved-cart', async c => {
    if (limited(c, 'cart', 60)) return tooMany(c);
    const b = cartBody.parse(await c.req.json());
    const json = JSON.stringify(b.data);
    if (json.length > CART_MAX_BYTES) return c.json({ error: 'TOO_LARGE', message: 'The cart is too large to save' }, 413);
    let id = getCookie(c, CART_COOKIE);
    if (!id || !/^[a-f0-9]{48}$/.test(id)) id = randomBytes(24).toString('hex');
    setCookie(c, CART_COOKIE, id, { ...cookieOpts, maxAge: 30 * 86400 });
    const who = await customerId(c);
    if (!b.data.lines.length) await pool.query('DELETE FROM carts WHERE id = $1 OR ($2::bigint IS NOT NULL AND customer_id = $2)', [id, who]);
    else await pool.query(`INSERT INTO carts (id, customer_id, data, updated_at) VALUES ($1, $2, $3, now())
      ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, customer_id = coalesce(EXCLUDED.customer_id, carts.customer_id), updated_at = now()`, [id, who, json]);
    return c.json({ ok: true });
  });
  // ───────────── the Prime iPhone app: its push token, linked to the signed-in customer and to orders placed on the phone ─────────────
  const devToken = z.string().trim().toLowerCase().regex(TOKEN_RE, 'Not a valid device token');
  app.post('/app/push-token', async c => {
    if (limited(c, 'push-token', 20)) return tooMany(c);
    const b = z.object({ token: devToken, language: z.enum(['ar', 'en']).default('ar') }).strict().parse(await c.req.json());
    const who = await customerId(c);
    await pool.query(`INSERT INTO push_devices (apns_token, customer_id, language) VALUES ($1, $2, $3)
      ON CONFLICT (apns_token) DO UPDATE SET customer_id = coalesce(EXCLUDED.customer_id, push_devices.customer_id), language = EXCLUDED.language, last_seen = now()`, [b.token, who, b.language]);
    return c.json({ ok: true });
  });
  /** On sign-out the phone stops getting that account's notifications (orders it placed itself keep theirs). */
  app.post('/app/push-token/forget', async c => {
    const b = z.object({ token: devToken }).strict().parse(await c.req.json());
    await pool.query('UPDATE push_devices SET customer_id = NULL WHERE apns_token = $1', [b.token]);
    return c.json({ ok: true });
  });
  app.post('/orders/:number/push', async c => {
    if (limited(c, 'push-token', 20)) return tooMany(c);
    const { o } = await orderFor(c, c.req.param('number'), false);
    const b = z.object({ token: devToken }).strict().parse(await c.req.json());
    const d = (await pool.query<{ id: number }>("INSERT INTO push_devices (apns_token) VALUES ($1) ON CONFLICT (apns_token) DO UPDATE SET last_seen = now() RETURNING id", [b.token])).rows[0];
    await pool.query('INSERT INTO order_push_devices (order_id, device_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [o.id, d.id]);
    return c.json({ ok: true });
  });
  /** The customer deletes their own account (required for apps on the App Store). Orders stay for accounting, without their personal data. */
  app.post('/me/delete', async c => {
    const id = await requireCustomer(c);
    if (limited(c, 'delete', 5)) return tooMany(c);
    z.object({ confirm: z.literal('DELETE') }).strict().parse(await c.req.json());
    const row = (await pool.query<{ email: string }>('SELECT email FROM customers WHERE id = $1', [id])).rows[0];
    if (!row) throw new FlowError('NOT_FOUND', 'Account not found');
    await forgetApple(row.email);
    await eraseCustomer(pool, row.email, { orderFiles: ofStore });
    await pool.query("INSERT INTO audit_log (action, entity, entity_id, after) VALUES ('customer.delete', 'customer', 'self-erased', $1)", [JSON.stringify({ customer: id })]);
    deleteCookie(c, CUSTOMER_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
  app.post('/me/password', async c => {
    const id = await requireCustomer(c);
    const { password } = z.object({ password: z.string().min(8).max(200) }).parse(await c.req.json());
    await pool.query('UPDATE customers SET password_hash = $2 WHERE id = $1', [id, await hashPassword(password)]);
    return c.json({ ok: true });
  });
  app.get('/me/orders', async c => {
    const id = await requireCustomer(c);
    const rows = (await pool.query<OrderRow>(`SELECT ${ORDER_COLUMNS} FROM orders WHERE customer_id = $1 ORDER BY placed_at DESC LIMIT 100`, [id])).rows;
    const items = rows.length ? (await pool.query<{ order_id: number; name_en: string; name_ar: string | null; qty: number; image: string | null; source_url: string | null }>(
      `SELECT i.order_id, i.product_name_en AS name_en, i.product_name_ar AS name_ar, i.qty,
              (SELECT m.storage_key FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = i.product_id ORDER BY pi.position LIMIT 1) AS image,
              (SELECT m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = i.product_id ORDER BY pi.position LIMIT 1) AS source_url
         FROM order_items i WHERE i.order_id = ANY($1) ORDER BY i.order_id, i.position`, [rows.map(r => r.id)])).rows : [];
    return c.json({ orders: rows.map(o => ({ number: o.number, stage: o.stage, total: o.total, placedAt: o.placed_at, deliveryMethod: o.delivery_method,
      items: items.filter(i => i.order_id === o.id).map(i => ({ name: { en: i.name_en, ar: i.name_ar ?? i.name_en }, qty: i.qty, image: i.image ? (i.image.startsWith('woo/') && i.source_url ? i.source_url : i.image) : null })) })) });
  });

  app.get('/me/quotes', async c => c.json({ quotes: await customerQuotes(pool, await requireCustomer(c)) }));

  // ───────────── catalogue and live price (public) ─────────────
  app.get('/categories', async c => {
    c.header('Cache-Control', c.req.query('fresh') ? 'no-store' : SHARED);   // the back office asks with ?fresh=1
    type Row = { slug: string; parent: string | null; name_en: string; name_ar: string; image: string | null; image_src: string | null; first: { storage_key: string; source_url: string | null } | null; n: number };
    // A category without its own picture shows the first photo of one of its own products, so the picture always matches the name.
    const rows = (await pool.query<Row>(
      `SELECT c.slug, (SELECT pc.slug FROM categories pc WHERE pc.id = c.parent_id) AS parent, c.name_en, c.name_ar, m.storage_key AS image, m.source_url AS image_src,
              (SELECT row_to_json(x) FROM (SELECT mm.storage_key, mm.source_url FROM products p JOIN product_images pi ON pi.product_id = p.id JOIN media mm ON mm.id = pi.media_id
                 WHERE (p.category_id = c.id OR p.category_id IN (SELECT id FROM categories WHERE parent_id = c.id)) AND p.status = 'published' ORDER BY p.position, p.id, pi.position LIMIT 1) x) AS first,
              (SELECT count(*)::int FROM products p WHERE (p.category_id = c.id OR p.category_id IN (SELECT id FROM categories WHERE parent_id = c.id)) AND p.status = 'published') AS n
         FROM categories c LEFT JOIN media m ON m.id = c.image_id ORDER BY c.position, c.id`)).rows;
    return c.json({ categories: rows.map(r => ({ id: r.slug, parent: r.parent ?? undefined, name: { en: r.name_en, ar: r.name_ar }, img: r.image ? mediaRef({ storage_key: r.image, source_url: r.image_src }) : r.first ? mediaRef(r.first) : null, count: r.n })) });
  });
  /** A product photo at screen size. The address never changes its content, so browsers and the CDN keep it for good. */
  app.get('/photo/:size/*', async c => {
    const size = c.req.param('size'); let key = '';
    try { key = decodeURIComponent(c.req.path.slice(`/photo/${size}/`.length)); } catch { /* refused below */ }
    if (!config.photoStore || !isPhotoSize(size) || !safePhotoKey(key)) return c.json({ error: 'NOT_FOUND', message: 'Photo not found' }, 404);
    try {
      const r = await photoCopy(config.photoStore, key, size);
      if (!r) return c.json({ error: 'NOT_FOUND', message: 'Photo not found' }, 404);
      return new Response(new Uint8Array(r.body), { headers: { 'content-type': r.type, 'cache-control': 'public, max-age=31536000, s-maxage=31536000, immutable' } });
    } catch (e) {   // a photo that cannot be resized is still shown, as uploaded
      console.error('photo copy failed', key, e instanceof Error ? e.message : e);
      return c.redirect(`${config.photoStore.url.replace(/\/$/, '')}/storage/v1/object/public/product-images/${key.split('/').map(encodeURIComponent).join('/')}`, 302);
    }
  });
  /** The catalogue is the same for everyone: the CDN answers from close to the customer and refreshes it in the background. Orders are always priced from the database. */
  const SHARED = 'public, max-age=0, s-maxage=20, stale-while-revalidate=120';
  app.use('/products', async (c, next) => { if (c.req.method === 'GET') c.header('Cache-Control', SHARED); await next(); });
  app.get('/products', async c => c.json({ products: await publicProducts(pool, { category: c.req.query('category') }) }));
  app.get('/products/:slug', async c => {
    const p = (await publicProducts(pool, { slug: c.req.param('slug') }))[0];
    return p ? c.json({ product: p }) : c.json({ error: 'NOT_FOUND', message: 'Product not found' }, 404);
  });
  app.post('/price', async c => {
    if (limited(c, 'price', 120)) return tooMany(c);
    const b = z.object({ lines: z.array(line).min(1).max(50), couponCode: z.string().max(40).optional(), delivery: z.enum(['delivery', 'pickup', 'digital']).default('delivery') }).parse(await c.req.json());
    const quoted = await applyQuotes(pool, b.lines as OrderLineInput[]), qLines = quoted.lines, fixed = quoted.fixed;
    const catalog = await loadCatalog(pool, [...new Set(qLines.map(l => l.productId))]);
    const lines = qLines.map((l, k) => { try { const { productId: _p, ...r } = fixed[k] ?? priceLine(catalog.get(l.productId), l); return { ok: true as const, ...r }; } catch (e) { if (e instanceof PricingError) return { ok: false as const, error: { code: e.code, message: e.message, field: e.field } }; throw e; } });
    if (lines.some(l => !l.ok || l.quote)) return c.json({ lines, totals: null });
    const rate = b.delivery === 'pickup' || b.delivery === 'digital' ? ('pickup' as const) : await pool.query<{ flat_price: number; free_over: number | null }>(
      `SELECT r.flat_price, r.free_over FROM shipping_rates r JOIN carriers c ON c.id = r.carrier_id JOIN shipping_zone_countries z ON z.zone_id = r.zone_id
        WHERE z.country_code = 'KW' AND c.key = 'own_drivers' AND c.enabled AND r.enabled AND r.mode = 'flat' LIMIT 1`).then(r => r.rows[0] ? { flat: r.rows[0].flat_price, freeOver: r.rows[0].free_over } : undefined);
    let coupon;
    if (b.couponCode && limited(c, 'code', 20)) return tooMany(c);   // codes are short: guessing is capped per visitor
    if (b.couponCode && await isTestCode(b.couponCode)) return c.json({ lines, totals: priceCart(catalog, qLines, { delivery: rate, fixed }), testOrder: true });
    if (b.couponCode) {
      const k = (await pool.query<{ code: string; kind: 'percent' | 'fixed'; amount: number; min_subtotal: number | null; starts_at: Date | null; ends_at: Date | null; active: boolean; scope: 'all' | 'include' | 'exclude'; product_ids: string[] | null; category_ids: string[] | null }>(
        'SELECT code, kind, amount, min_subtotal, starts_at, ends_at, active, scope, product_ids, category_ids FROM coupons WHERE code = $1', [b.couponCode])).rows[0];
      if (!k) throw new PricingError('COUPON_INVALID', 'This code is not valid');
      coupon = { code: k.code, kind: k.kind, amount: k.kind === 'percent' ? k.amount / 100 : k.amount, minSubtotal: k.min_subtotal, startsAt: k.starts_at, endsAt: k.ends_at, active: k.active, scope: k.scope, productIds: (k.product_ids ?? []).map(Number), categoryIds: (k.category_ids ?? []).map(Number) };
    }
    return c.json({ lines, totals: priceCart(catalog, qLines, { coupon, delivery: rate, fixed }) });
  });

  // ───────────── placing and following an order ─────────────
  app.post('/orders', async c => {
    if (limited(c, 'orders', 10)) return tooMany(c);
    const body = orderBody.parse(await c.req.json());
    const key = c.req.header('idempotency-key')?.slice(0, 100);
    const uid = await customerId(c);
    const { tracking: tracked, testCode, ...orderInput } = body;
    const test = testCode != null;
    if (test && (limited(c, 'testcode', 10) || !(await isTestCode(testCode)))) throw new FlowError('FORBIDDEN', 'This test code is not valid');
    const tracking = test ? undefined : tracked;                  // a test order is never reported to Meta
    if (test) orderInput.couponCode = undefined;
    const ip = config.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0].trim() : undefined;
    const out = await withTx(pool, async db => {
      const made = await createOrder(db, { ...orderInput, lines: orderInput.lines as OrderLineInput[], customerId: uid, idempotencyKey: key });
      if (tracking && !made.duplicate) await db.query('UPDATE orders SET tracking = $2 WHERE number = $1', [made.number, JSON.stringify({ ...tracking, ip, ua: c.req.header('user-agent')?.slice(0, 300) })]);
      if (test && !made.duplicate) {                              // no gateway: the browser uploads the design files, then calls /test-complete
        await db.query('UPDATE orders SET is_test = true WHERE id = $1', [made.orderId]);
        await db.query("UPDATE payments SET method = 'other', gateway = 'test' WHERE order_id = $1 AND status = 'pending'", [made.orderId]);
      }
      if (!test && !made.duplicate && made.total <= 0) await takeStock(db, made.orderId);   // nothing to pay: it is sold as soon as it is placed
      return made;
    });
    const items = (await pool.query<{ id: number }>('SELECT id FROM order_items WHERE order_id = $1 ORDER BY position, id', [out.orderId])).rows.map(r => ({ id: Number(r.id) }));   // the browser attaches the design files to these
    return c.json({ order: { ...out, test, items } }, out.duplicate ? 200 : 201);
  });
  const store: FileStore | null = config.fileStore ?? (config.digitalDir ? localStore(config.digitalDir) : null);
  /** Download of a paid digital product. The long random token in the link is the credential; it expires and has a download limit. */
  app.get('/downloads/:token', async c => {
    if (limited(c, 'downloads', 60)) return tooMany(c);
    const token = c.req.param('token');
    if (!/^[0-9a-f]{48}$/.test(token)) return c.json({ error: 'NOT_FOUND', message: 'This download link is not valid' }, 404);
    const d = (await pool.query<{ id: number; used: number; max_downloads: number; expires_at: Date; key: string | null; name: string | null; stage: string }>(
      `SELECT d.id, d.used, d.max_downloads, d.expires_at, p.digital->>'storageKey' AS key, p.digital->>'fileName' AS name, o.stage
         FROM downloads d JOIN order_items i ON i.id = d.order_item_id JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id WHERE d.token = $1`, [token])).rows[0];
    if (!d || d.stage === 'cancelled') return c.json({ error: 'NOT_FOUND', message: 'This download link is not valid' }, 404);
    if (d.expires_at.getTime() < Date.now()) return c.json({ error: 'EXPIRED', message: 'This download link has expired. Contact us and we will send a new one.' }, 410);
    if (d.used >= d.max_downloads) return c.json({ error: 'LIMIT_REACHED', message: 'The download limit for this link is used up. Contact us and we will reset it.' }, 410);
    if (!d.key || !store) return c.json({ error: 'FILE_UNAVAILABLE', message: 'The file is not available yet. Contact us on WhatsApp.' }, 503);
    const out = await store.serve(d.key, d.name ?? d.key.split('/').pop() ?? 'download');
    if (!out) return c.json({ error: 'FILE_UNAVAILABLE', message: 'The file is not available yet. Contact us on WhatsApp.' }, 503);
    const took = await pool.query('UPDATE downloads SET used = used + 1 WHERE id = $1 AND used < max_downloads AND expires_at > now() RETURNING id', [d.id]);
    if (!took.rows[0]) { await out.body?.cancel().catch(() => undefined); return c.json({ error: 'LIMIT_REACHED', message: 'The download limit for this link is used up.' }, 410); }
    return out;
  });
  /** A customer sees an order with the tracking token from their link, or when signed in as its owner. Anything else is "not found". */
  const orderFor = async (c: Context, number: string, forWrite = false) => {
    const token = c.req.query('token') ?? c.req.header('x-order-token');
    const uid = await customerId(c);
    const o = (await pool.query<OrderRow & { access_token: string }>(`SELECT ${ORDER_COLUMNS}, access_token FROM orders WHERE number = $1`, [number])).rows[0];
    const ok = o && ((token && token === o.access_token) || (uid && uid === o.customer_id));
    if (!ok) throw new FlowError('NOT_FOUND', 'Order not found');
    void forWrite;
    return { o, actor: { kind: 'customer', id: uid, accessToken: token } as Actor };
  };
  app.get('/orders/:number', async c => c.json({ order: await customerOrderView(pool, (await orderFor(c, c.req.param('number'))).o) }));
  /** Order again: the old order's lines, priced today. Works from the buyer's tracking link or from their signed-in account. */
  app.post('/orders/:number/reorder', async c => {
    const { o } = await orderFor(c, c.req.param('number'));
    return c.json(await reorderLines(pool, o.id, config.codePepper));
  });
  /** A test order (placed with the owner's test code) is marked paid here, after its design files are uploaded, so the emails carry them. */
  app.post('/orders/:number/test-complete', async c => {
    const { o } = await orderFor(c, c.req.param('number'), true);
    const t = (await pool.query<{ is_test: boolean }>('SELECT is_test FROM orders WHERE id = $1', [o.id])).rows[0];
    if (!t?.is_test) throw new FlowError('FORBIDDEN', 'Only test orders can be completed this way');
    const settled = await withTx(pool, async db => {
      const pending = await db.query("SELECT 1 FROM payments WHERE order_id = $1 AND status = 'pending'", [o.id]);
      if (!pending.rowCount) return false;                        // already done (a second tap): nothing to repeat
      await simulatePaid(db, o.id);
      return true;
    });
    if (settled) { await flushMail(); await flushPhones(); await alertStaff(o.id); }
    return c.json({ ok: true });
  });
  app.post('/orders/:number/cancel', async c => {
    const { o, actor } = await orderFor(c, c.req.param('number'), true);
    const { reason } = z.object({ reason: z.string().max(300).optional() }).parse(await c.req.json().catch(() => ({})));
    const r = await withTx(pool, db => cancelOrder(db, actor, o.id, reason));
    return c.json({ cancelled: true, refundDue: r.refundDue });
  });
  app.post('/orders/:number/proof', async c => {
    const { o, actor } = await orderFor(c, c.req.param('number'), true);
    const b = z.object({ decision: z.enum(['approved', 'changes']), comment: z.string().max(1000).optional() }).parse(await c.req.json());
    await withTx(pool, db => decideProof(db, actor, o.id, b.decision, b.comment));
    await tellStaff(() => ({ title: b.decision === 'approved' ? `Proof approved · ${o.number}` : `Proof changes · ${o.number}`, body: b.comment?.trim().slice(0, 140) || o.contact_name, url: `./#/orders/${o.id}`, tag: `proof-${o.number}` }));
    return c.json({ ok: true });
  });
  /** The newest proof, on the customer's order page: a picture to look at, and the file itself. */
  const proofKey = async (orderId: number) => (await pool.query<{ storage_key: string }>('SELECT storage_key FROM proofs WHERE order_id = $1 ORDER BY version DESC LIMIT 1', [orderId])).rows[0]?.storage_key ?? null;
  app.get('/orders/:number/proof/image', async c => { const { o } = await orderFor(c, c.req.param('number')); const k = await proofKey(o.id); if (!k || !ofStore) throw new FlowError('NOT_FOUND', 'No proof yet'); return fileThumb(ofStore, k, 1600); });
  app.get('/orders/:number/proof/file', async c => { const { o } = await orderFor(c, c.req.param('number')); const k = await proofKey(o.id); const r = k && ofStore ? await ofStore.serve(k, `proof-${o.number}.${k.split('.').pop()}`) : null; if (!r) throw new FlowError('NOT_FOUND', 'No proof yet'); return r; });

  // ───────────── quotes: asked for on the site, answered in the back office, paid through the normal checkout ─────────────
  const quoteMailTo = async (to: string | string[], mail: Mail) => { try { await config.mail?.send?.(to as string, mail); return !!config.mail?.send; } catch (e) { console.error('quote mail failed', e instanceof Error ? e.message : e); return false; } };
  app.post('/quotes', async c => {
    if (limited(c, 'quote', 5)) return tooMany(c);
    const who = await requireCustomer(c);   // signed-in customers only; the price goes to the address their sign-in proved is theirs
    const b = z.object({ name: z.string().trim().min(2).max(100), email: email.optional(), phone, language: z.enum(['ar', 'en']).default('ar'), message: z.string().trim().max(2000).optional(), line, website: z.string().max(200).optional(), elapsedMs: z.number().int().min(0).optional() }).strict().parse(await c.req.json());
    if (b.website || (b.elapsedMs !== undefined && b.elapsedMs < 1500)) return c.json({ quote: { number: 'Q', token: '' } });   // a bot: filled the hidden field or submitted instantly
    if (!/^\+965[2569]\d{7}$/.test(b.phone.replace(/[\s-]/g, ''))) return c.json({ error: 'BAD_CONTACT', message: 'Enter a Kuwait mobile number', field: 'phone' }, 400);
    const mine = (await pool.query<{ email: string }>('SELECT email::text AS email FROM customers WHERE id = $1', [who])).rows[0].email;
    const q = await withTx(pool, async db => createQuote(db, { ...b, email: mine, line: b.line as OrderLineInput, customerId: who }));
    const view = (await quoteByToken(pool, q.token))!;
    const owners = (await pool.query<{ email: string }>("SELECT email::text AS email FROM staff WHERE active AND role = 'owner'")).rows.map(r => r.email);
    const site = config.marketing?.siteUrl ?? 'https://primekw.net';
    await Promise.all([
      quoteMailTo(mine, quoteMail('received', b.language, site, { ...view, token: q.token })),
      owners.length ? quoteMailTo(owners, staffQuoteMail(site, { ...view, token: q.token, email: mine, phone: b.phone })) : null,
      tellStaff(role => (can(role, 'offers') ? { title: `Quote request ${q.number}`, body: `${view.product.en} × ${view.qty} · ${b.name}`, url: './#/quotes', tag: q.number } : null)),
    ]);
    return c.json({ quote: { number: q.number, token: q.token } }, 201);
  });
  app.get('/quotes/:token', async c => {
    const q = await quoteByToken(pool, c.req.param('token'));
    return q ? c.json({ quote: q }) : c.json({ error: 'NOT_FOUND', message: 'Quote not found' }, 404);
  });
  const needQuotes = async (c: Context) => { const { actor } = await requireStaff(c); if (!can(actor.role, 'offers')) throw new FlowError('FORBIDDEN', 'Only the owner answers quotes'); return actor; };
  app.get('/staff/quotes', async c => { await needQuotes(c); return c.json({ quotes: await staffQuotes(pool) }); });
  app.post('/staff/quotes/:id/answer', async c => {
    const who = await needQuotes(c);
    const b = z.object({ total: z.number().positive().max(100_000), note: z.string().max(1000).optional(), days: z.number().int().min(1).max(90).default(14) }).parse(await c.req.json());
    const r = await answerQuote(pool, Number(c.req.param('id')), who.id, b);
    if (!r) return c.json({ error: 'NOT_FOUND', message: 'Quote not found' }, 404);
    const mailed = await quoteMailTo(r.email, quoteMail('ready', r.language, config.marketing?.siteUrl ?? 'https://primekw.net', { ...(await quoteByToken(pool, r.token))!, token: r.token }));
    return c.json({ ok: true, mailed });
  });
  app.post('/staff/quotes/:id/decline', async c => { await needQuotes(c); return c.json({ ok: await declineQuote(pool, Number(c.req.param('id'))) }); });

  // ───────────── reviews: asked for by email after the order, approved by the owner, then public ─────────────
  const reviewBody = async (c: Context) => { const s = await c.req.text(); if (s.length > 10_000) throw new ReviewError(400, 'too_long'); const b = JSON.parse(s) as unknown; if (!b || typeof b !== 'object') throw new ReviewError(400, 'bad_request'); return b as Record<string, unknown>; };
  const needReviews = async (c: Context) => { const s = await requireStaff(c); if (!can(s.actor.role, 'offers')) throw new FlowError('FORBIDDEN', 'Only the owner approves reviews'); return s; };
  app.get('/api/reviews/form', async c => limited(c, 'review-form', 30) ? tooMany(c) : c.json(await reviewForm(pool, c.req.header('x-review-token') ?? '')));
  app.post('/api/reviews/submit', async c => limited(c, 'review', 8) ? tooMany(c) : c.json(await submitReview(pool, await reviewBody(c))));
  app.get('/api/reviews/public', async c => { if (limited(c, 'reviews', 120)) return tooMany(c); const r = await publicReviews(pool, c.req.query()); c.header('Cache-Control', 'public, max-age=300'); return c.json(r); });
  app.get('/api/admin/reviews', async c => { await needReviews(c); return c.json(await adminReviews(pool, c.req.query('status'))); });
  app.patch('/api/admin/reviews/:id', async c => { const s = await needReviews(c); return c.json(await moderateReview(pool, c.req.param('id'), await reviewBody(c), s.name)); });

  /** The delivery pin as address fields. Nothing about the customer is sent to the map service, only the point. */
  app.get('/geo/reverse', async c => {
    if (limited(c, 'geo', 20)) return tooMany(c);
    const b = z.object({ lat: z.coerce.number().min(28.4).max(30.2), lng: z.coerce.number().min(46.4).max(48.8), lang: z.enum(['ar', 'en']).default('ar'), near: z.literal('street').optional() }).parse(c.req.query());
    try { return c.json({ address: b.near ? await nearestStreet(b.lat, b.lng, b.lang) : await reverseGeocode(pool, b.lat, b.lng, b.lang) }); } catch (e) { console.error('map lookup failed', e instanceof Error ? e.message : e); return c.json({ address: {} }); }
  });

  // ───────────── staff ─────────────
  app.post('/staff/login', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const { email: mail, password, remember } = z.object({ email, password: z.string().max(200), remember: z.boolean().optional() }).parse(await c.req.json());
    const row = (await pool.query<{ id: number; password_hash: string | null; active: boolean; name: string; role: Role }>('SELECT id, password_hash, active, name, role FROM staff WHERE email = $1', [mail])).rows[0];
    // lockout kept in the database (the in-memory limiter is per serverless instance): 8 misses in 15 minutes per email
    const misses = Number((await pool.query<{ n: string }>("SELECT count(*) AS n FROM staff_login_failures WHERE email = $1 AND at > now() - interval '15 minutes'", [mail])).rows[0]?.n ?? 0);
    if (misses >= 8) throw new AuthError('RATE_LIMIT', 'Too many wrong attempts. Try again in 15 minutes.');
    const ok = await verifyPassword(password, row?.password_hash);
    if (!ok || !row.active) {
      await pool.query('INSERT INTO staff_login_failures(email) VALUES ($1)', [mail]);
      await pool.query("DELETE FROM staff_login_failures WHERE at < now() - interval '1 day'");
      throw new AuthError('INVALID_LOGIN', 'Email or password is not right');
    }
    await pool.query('DELETE FROM staff_login_failures WHERE email = $1', [mail]);
    // "Keep me signed in" (the owner's own phone): 60 days. Otherwise one day. Sign out, a password change or a role change ends it.
    const days = remember ? STAFF_REMEMBER_DAYS : 1;
    const token = await withTx(pool, db => createSession(db, { staffId: row.id }, days, c.req.header('user-agent')));
    setCookie(c, STAFF_COOKIE, token, { ...cookieOpts, maxAge: days * 86400 });
    return c.json({ staff: { name: row.name, role: row.role } });
  });
  app.post('/staff/logout', async c => { const t = getCookie(c, STAFF_COOKIE); if (t) await destroySession(pool, t); deleteCookie(c, STAFF_COOKIE, { path: '/' }); return c.json({ ok: true }); });
  app.get('/staff/me', async c => { const s = await requireStaff(c); return c.json({ staff: { name: s.name, role: s.actor.role } }); });
  // ───────────── staff accounts: own password (everyone) and the team (owner) ─────────────
  const strongPassword = z.string().min(12, 'Use at least 12 characters').max(200);
  const audit = (staffId: number, action: string, entityId: string, after: unknown) => pool.query('INSERT INTO audit_log (staff_id, action, entity, entity_id, after) VALUES ($1,$2,$3,$4,$5)', [staffId, action, 'staff', entityId, JSON.stringify(after)]);
  app.post('/staff/password', async c => {
    if (limited(c, 'auth', 10)) return tooMany(c);
    const { actor } = await requireStaff(c);
    const b = z.object({ current: z.string().max(200), next: strongPassword }).strict().parse(await c.req.json());
    const row = (await pool.query<{ password_hash: string | null }>('SELECT password_hash FROM staff WHERE id = $1', [actor.id])).rows[0];
    if (!(await verifyPassword(b.current, row?.password_hash))) return c.json({ error: 'INVALID_LOGIN', message: 'The current password is not right' }, 422);
    await pool.query('UPDATE staff SET password_hash = $2 WHERE id = $1', [actor.id, await hashPassword(b.next)]);
    const t = getCookie(c, STAFF_COOKIE);
    await pool.query('DELETE FROM sessions WHERE staff_id = $1 AND token_hash <> $2', [actor.id, t ? tokenHash(t) : '']);   // every other device is signed out
    await audit(actor.id, 'staff.password', String(actor.id), { self: true });
    return c.json({ ok: true });
  });
  const needTeam = async (c: Context) => { const { actor } = await requireStaff(c); if (!can(actor.role, 'settings')) throw new FlowError('FORBIDDEN', 'Only the owner manages the team'); return actor; };
  app.get('/staff/team', async c => {
    const me = await needTeam(c);
    return c.json({ team: (await pool.query<{ id: number }>('SELECT id, email, name, role, active, created_at AS "createdAt" FROM staff ORDER BY id')).rows.map(r => ({ ...r, self: r.id === me.id })) });
  });
  app.post('/staff/team', async c => {
    const actor = await needTeam(c);
    if (limited(c, 'team', 20)) return tooMany(c);
    const b = z.object({ email, name: z.string().trim().min(1).max(100), role: z.enum(['owner', 'employee']), password: strongPassword }).strict().parse(await c.req.json());
    if ((await pool.query('SELECT 1 FROM staff WHERE email = $1', [b.email])).rowCount) return c.json({ error: 'EXISTS', message: 'This email already has an account' }, 409);
    const id = (await pool.query<{ id: number }>('INSERT INTO staff (email, name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id', [b.email, b.name, b.role, await hashPassword(b.password)])).rows[0].id;
    await audit(actor.id, 'staff.create', String(id), { email: b.email, role: b.role });
    return c.json({ ok: true, id }, 201);
  });
  /** Deleting removes the account and its sessions. Their past actions stay in the order history and audit log, without a name link. */
  app.delete('/staff/team/:id', async c => {
    const actor = await needTeam(c);
    const id = Number(c.req.param('id'));
    if (id === actor.id) return c.json({ error: 'BAD_REQUEST', message: 'You cannot delete your own account' }, 422);
    const target = (await pool.query<{ email: string; role: Role; active: boolean }>('SELECT email, role, active FROM staff WHERE id = $1', [id])).rows[0];
    if (!target) throw new FlowError('NOT_FOUND', 'Account not found');
    if (target.role === 'owner' && target.active) {
      const others = (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM staff WHERE role = 'owner' AND active AND id <> $1", [id])).rows[0].n;
      if (!others) return c.json({ error: 'BAD_REQUEST', message: 'There must be at least one active owner' }, 422);
    }
    await pool.query('DELETE FROM staff WHERE id = $1', [id]);
    await audit(actor.id, 'staff.delete', String(id), { email: target.email });
    return c.json({ ok: true });
  });
  app.post('/staff/team/:id', async c => {
    const actor = await needTeam(c);
    const id = Number(c.req.param('id'));
    const b = z.object({ name: z.string().trim().min(1).max(100).optional(), role: z.enum(['owner', 'employee']).optional(), active: z.boolean().optional(), password: strongPassword.optional() }).strict().parse(await c.req.json());
    const target = (await pool.query<{ id: number; role: Role; active: boolean }>('SELECT id, role, active FROM staff WHERE id = $1', [id])).rows[0];
    if (!target) throw new FlowError('NOT_FOUND', 'Account not found');
    if (id === actor.id && (b.role !== undefined || b.active !== undefined)) return c.json({ error: 'BAD_REQUEST', message: 'You cannot change your own role or deactivate yourself' }, 422);
    const nextRole = b.role ?? target.role, nextActive = b.active ?? target.active;
    if (target.role === 'owner' && target.active && (nextRole !== 'owner' || !nextActive)) {
      const others = (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM staff WHERE role = 'owner' AND active AND id <> $1", [id])).rows[0].n;
      if (!others) return c.json({ error: 'BAD_REQUEST', message: 'There must be at least one active owner' }, 422);
    }
    await pool.query('UPDATE staff SET name = coalesce($2, name), role = $3, active = $4, password_hash = coalesce($5, password_hash) WHERE id = $1', [id, b.name ?? null, nextRole, nextActive, b.password ? await hashPassword(b.password) : null]);
    if (b.password || !nextActive || nextRole !== target.role) await pool.query('DELETE FROM sessions WHERE staff_id = $1', [id]);   // new password, deactivation or a role change ends their sessions
    await audit(actor.id, 'staff.update', String(id), { fields: Object.keys(b).map(k => (k === 'password' ? 'password' : k)) });
    return c.json({ ok: true });
  });

  /** Sales report for the owner: real paid orders in a date range (Kuwait days), with the previous period for comparison. */
  app.get('/staff/reports/sales', async c => {
    await needOwner(c, 'reports');
    const r = validRange(c.req.query('from'), c.req.query('to'));
    if (!r) return c.json({ error: 'BAD_REQUEST', message: 'Give from and to as YYYY-MM-DD (to on or after from, at most three years)' }, 400);
    return c.json(await salesReport(pool, r, validUnit(c.req.query('unit'))));
  });
  /** One product's sales in a date range (owner only). */
  app.get('/staff/reports/product/:id', async c => {
    await needOwner(c, 'reports');
    const r = validRange(c.req.query('from'), c.req.query('to'));
    if (!r) return c.json({ error: 'BAD_REQUEST', message: 'Give from and to as YYYY-MM-DD (to on or after from, at most three years)' }, 400);
    const out = await productSales(pool, Number(c.req.param('id')) || 0, r, validUnit(c.req.query('unit')));
    if (!out) throw new FlowError('NOT_FOUND', 'Product not found');
    return c.json(out);
  });
  /** Every paid order in a date range, for the full sales report file. */
  app.get('/staff/reports/orders', async c => {
    await needOwner(c, 'reports');
    const r = validRange(c.req.query('from'), c.req.query('to'));
    if (!r) return c.json({ error: 'BAD_REQUEST', message: 'Give from and to as YYYY-MM-DD (to on or after from, at most three years)' }, 400);
    return c.json({ range: r, orders: await salesOrders(pool, r) });
  });
  /** Visits to the storefront in a date range: visitors per day, page views, top pages, most-viewed products, where visitors came from. */
  app.get('/staff/reports/traffic', async c => {
    await needOwner(c, 'reports');
    const r = validRange(c.req.query('from'), c.req.query('to'));
    if (!r) return c.json({ error: 'BAD_REQUEST', message: 'Give from and to as YYYY-MM-DD (to on or after from, at most three years)' }, 400);
    return c.json(await trafficReport(pool, r));
  });
  /** The About page contact form: the message goes by email to the shop, with the customer as the reply address. Nothing is stored. */
  const CONTACT_TOPICS = { quote: 'Custom quote', order: 'An order', artwork: 'Artwork question', other: 'Question' } as const;
  app.post('/contact', async c => {
    if (limited(c, 'contact', 3)) return tooMany(c);
    const b = z.object({
      name: z.string().trim().min(1).max(100), email, topic: z.enum(['quote', 'order', 'artwork', 'other']),
      message: z.string().trim().min(5).max(3000), website: z.string().max(200).optional(), elapsedMs: z.number().int().min(0).optional(),
    }).parse(await c.req.json());
    if (b.website || (b.elapsedMs !== undefined && b.elapsedMs < 2500)) return c.json({ ok: true });   // a bot: filled the hidden field or submitted instantly
    if (!config.mail?.send) return c.json({ error: 'UNAVAILABLE', message: 'Messages cannot be sent right now. Please WhatsApp us on +965 6506 8000.' }, 503);
    const esc = (v: string) => v.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
    const oneLine = (v: string) => v.replace(/[\r\n]+/g, ' ');
    const topic = CONTACT_TOPICS[b.topic];
    try { await config.mail.send('sales@primekw.net', {
      subject: `Website message: ${topic} from ${oneLine(b.name)}`.slice(0, 180),
      text: `${topic}\nFrom: ${b.name} <${b.email}>\n\n${b.message}\n\nSent from the contact form on primekw.net. Reply to this email to answer the customer.`,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0B1F3A"><p style="margin:0 0 6px"><b>${esc(topic)}</b></p><p style="margin:0 0 14px">From: ${esc(b.name)} &lt;<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>&gt;</p><div dir="auto" style="white-space:pre-wrap;padding:12px 14px;border:1px solid #e3e8ef;border-radius:10px">${esc(b.message)}</div><p style="margin:14px 0 0;color:#6b7280;font-size:13px">Sent from the contact form on primekw.net. Reply to this email to answer the customer.</p></div>`,
      replyTo: oneLine(b.email),
    }); } catch (e) {
      console.error('contact form mail failed', e instanceof Error ? e.message : e);
      return c.json({ error: 'UNAVAILABLE', message: 'Messages cannot be sent right now. Please WhatsApp us on +965 6506 8000.' }, 503);
    }
    return c.json({ ok: true });
  });
  /** One storefront page view. No cookies and nothing that identifies the visitor is stored (see traffic.ts). */
  app.post('/visit', async c => {
    if (limited(c, 'visit', 120)) return c.body(null, 204);
    const b = z.object({ page: z.string().max(40), slug: z.string().max(120).nullish(), ref: z.string().max(500).nullish() }).safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.body(null, 204);
    const ip = (c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0] ?? '').trim();
    await recordView(pool, { page: b.data.page, slug: b.data.slug, ref: b.data.ref, ua: c.req.header('user-agent') ?? '', ip, host: c.req.header('host') ?? '', secret: config.codePepper }).catch(() => false);
    return c.body(null, 204);
  });
  // ───────────── announcement emails to past customers ─────────────
  const siteBase = () => config.payments?.publicUrl ?? config.marketing?.siteUrl ?? 'https://primekw.net';
  type AnnMeta = { template?: 'wlcm27'; code: string; percent: number; until: string; imageUrl?: string | null };
  const announceDeps = (slug: string) => ({
    pool, siteUrl: siteBase(), secret: config.codePepper,
    send: (to: string, m: import('../mail/templates.ts').Mail) => { if (!config.mail?.send) throw new Error('Email is not set up'); return config.mail.send(to, m); },
    build: (r: { email: string; name: string | null; unsubscribe: string }) => { const m = annMeta.get(slug)!; if (m.template === 'wlcm27') return wlcm27Mail({ unsubscribe: r.unsubscribe, siteUrl: siteBase() }); return newSiteMail({ name: r.name, code: m.code, percent: m.percent, until: m.until, siteUrl: siteBase(), unsubscribe: r.unsubscribe, imageUrl: m.imageUrl }); },
  });
  const annMeta = new Map<string, AnnMeta>();
  const loadAnn = async (slug: string) => {
    const a = (await pool.query<{ id: number; released: boolean; meta: AnnMeta }>('SELECT id, released, meta FROM announcements WHERE slug = $1', [slug])).rows[0];
    if (!a) throw new FlowError('NOT_FOUND', 'No such announcement');
    annMeta.set(slug, a.meta);
    return a;
  };
  app.get('/staff/announcements', async c => { await needOwner(c, 'settings'); return c.json({ announcements: await announcementStatus(pool) }); });
  /** Sends the announcement to the signed-in owner only, to check how it looks. */
  app.post('/staff/announcements/:slug/test', async c => {
    const actor = await needOwner(c, 'settings');
    const slug = c.req.param('slug'); await loadAnn(slug);
    const me = (await pool.query<{ email: string; name: string }>('SELECT email::text AS email, name FROM staff WHERE id = $1', [actor.id])).rows[0];
    const d = announceDeps(slug);
    const { unsubUrl } = await import('../announce.ts');
    const id = await d.send(me.email, d.build({ email: me.email, name: me.name, unsubscribe: unsubUrl(d.siteUrl, d.secret, me.email) }));
    return c.json({ sentTo: me.email, id });
  });
  /** Starts (or resumes) sending: today's batch goes now, the rest one batch a day. */
  app.post('/staff/announcements/:slug/release', async c => {
    await needOwner(c, 'settings');
    const slug = c.req.param('slug'); await loadAnn(slug);
    await pool.query('UPDATE announcements SET released = true WHERE slug = $1', [slug]);
    return c.json(await sendAnnouncementBatch(announceDeps(slug), slug));
  });
  app.post('/staff/announcements/:slug/pause', async c => {
    await needOwner(c, 'settings');
    await pool.query('UPDATE announcements SET released = false WHERE slug = $1', [c.req.param('slug')]);
    return c.json({ ok: true });
  });
  // Unsubscribe from offers: the link in every announcement, and the one-click POST that mail apps send.
  const unsubscribe = async (c: Context) => {
    const e = (c.req.query('e') ?? '').trim().toLowerCase(), t = c.req.query('t') ?? '';
    if (!e || !t || e.length > 320 || !unsubOk(config.codePepper, e, t)) return null;
    await pool.query('INSERT INTO email_suppressions (email) VALUES ($1) ON CONFLICT (email) DO NOTHING', [e]);
    return e;
  };
  const unsubPage = (inner: string, status: 200 | 400, c: Context) => c.html(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Prime Printing</title><style>body{margin:0;background:#F4F1EA;color:#0C1830;font:16px/1.7 -apple-system,'Segoe UI',Tahoma,Arial,sans-serif}main{max-width:520px;margin:48px auto;padding:28px;background:#fff;border-radius:20px;border:1px solid #e6e1d6}h1{font-size:22px;margin:0 0 8px}hr{border:0;border-top:1px solid #e6e1d6;margin:22px 0}a{color:#0C1830}button{font:inherit;font-weight:600;background:#0C1830;color:#fff;border:0;border-radius:999px;padding:13px 26px;min-height:44px;cursor:pointer}</style></head><body><main>${inner}<p style="margin-top:22px"><a href="/">primekw.net</a></p></main></body></html>`, status);
  const BAD_LINK = '<h1>الرابط غير صالح</h1><p>راسلنا على sales@primekw.net وسنلغي اشتراكك.</p><hr><h1 dir="ltr">This link is not valid</h1><p dir="ltr">Email sales@primekw.net and we will unsubscribe you.</p>';
  app.post('/unsubscribe', async c => ((await unsubscribe(c))
    ? unsubPage('<h1>تم إلغاء اشتراكك</h1><p>لن تصلك رسائل العروض من برايم بعد الآن. ستصلك رسائل طلباتك فقط.</p><hr><h1 dir="ltr">You are unsubscribed</h1><p dir="ltr">You will not get offer emails from Prime any more. Emails about your orders still arrive.</p>', 200, c)
    : unsubPage(BAD_LINK, 400, c)));
  // Opening the link only asks: some mail systems open every link in a message, and that must not unsubscribe anyone.
  app.get('/unsubscribe', async c => {
    const e = (c.req.query('e') ?? '').trim().toLowerCase(), t = c.req.query('t') ?? '';
    if (!e || !t || e.length > 320 || !unsubOk(config.codePepper, e, t)) return unsubPage(BAD_LINK, 400, c);
    const action = `/unsubscribe?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}`;
    return unsubPage(`<h1>إلغاء الاشتراك في رسائل العروض؟</h1><p>لن تصلك عروض برايم بعد ذلك. ستبقى رسائل طلباتك كما هي.</p><form method="post" action="${action}"><button type="submit">نعم، ألغِ اشتراكي · Yes, unsubscribe me</button></form><hr><p dir="ltr">Unsubscribe from Prime offer emails? Emails about your orders still arrive.</p>`, 200, c);
  });
  app.get('/staff/board', async c => { const { actor } = await requireStaff(c); return c.json(await staffBoard(pool, 300, actor.id)); });
  /** The signed-in staff member opened this order: it no longer counts as new for them. */
  /** The invoices of the ticked orders as one PDF, in the order they were ticked. */
  app.post('/staff/orders/invoices', async c => {
    await requireStaff(c);
    if (limited(c, 'invoices', 20)) return tooMany(c);
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1).max(INVOICES_AT_ONCE) }).strict().parse(await c.req.json());
    const want = [...new Set(ids)];
    const numbers = new Map((await pool.query<{ id: number; number: string }>('SELECT id, number FROM orders WHERE id = ANY($1)', [want])).rows.map(r => [Number(r.id), r.number]));
    if (want.some(id => !numbers.has(id))) throw new FlowError('NOT_FOUND', 'One of these orders no longer exists. Refresh the page and try again.');
    const all: InvoiceData[] = [];
    for (let i = 0; i < want.length; i += 5) all.push(...(await Promise.all(want.slice(i, i + 5).map(id => loadInvoiceData(pool, numbers.get(id)!)))).filter((d): d is InvoiceData => !!d));
    const pdf = await buildInvoicesPdf(all);
    return new Response(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="invoices.pdf"', 'cache-control': 'private, no-store' } });
  });
  app.post('/staff/orders/:id/seen', async c => {
    const { actor } = await requireStaff(c);
    const id = Number(c.req.param('id'));
    if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'BAD_REQUEST', message: 'Bad order id' }, 400);
    const r = await pool.query('INSERT INTO staff_order_views (staff_id, order_id) SELECT $1, id FROM orders WHERE id = $2 ON CONFLICT (staff_id, order_id) DO UPDATE SET seen_at = now()', [actor.id, id]);
    if (!r.rowCount) return c.json({ error: 'NOT_FOUND', message: 'Order not found' }, 404);
    return c.json({ ok: true });
  });
  app.get('/staff/orders', async c => {
    await requireStaff(c);
    const stage = c.req.query('stage');
    if (stage && !([...ALL_STAGES, 'cancelled', 'quote'] as string[]).includes(stage)) return c.json({ error: 'BAD_REQUEST', message: 'Unknown stage' }, 400);
    const rows = (await pool.query<OrderRow>(`SELECT ${ORDER_COLUMNS} FROM orders o WHERE ${PAID_ORDER} ${stage ? 'AND stage = $1' : ''} ORDER BY placed_at DESC LIMIT 200`, stage ? [stage] : [])).rows;
    return c.json({ orders: rows.map(o => ({ id: o.id, number: o.number, stage: o.stage, customer: o.contact_name, total: o.total, deliveryMethod: o.delivery_method, proofRequired: o.proof_required, placedAt: o.placed_at })) });
  });
  app.get('/staff/orders/:id', async c => {
    await requireStaff(c);
    const o = (await pool.query<OrderRow & { contact_phone: string | null; customer_note: string | null }>(`SELECT ${ORDER_COLUMNS}, contact_phone, customer_note FROM orders WHERE id = $1`, [Number(c.req.param('id'))])).rows[0];
    if (!o) throw new FlowError('NOT_FOUND', 'Order not found');
    if (ofStore) await prepareNameFiles(pool, ofStore, o.id, retention);   // made when paid; an order from before that gets them here
    const files = (await pool.query('SELECT f.id, f.original_name, f.check_status, f.check_note, f.expires_at, (f.purged_at IS NOT NULL) AS expired, i.id AS item_id, f.kind, f.source_id, f.meta, f.bytes, (p.pricing_model::text = \'uv_dtf\') AS uv_item, (i.config->\'sticker\'->>\'background\')::boolean AS uv_background, (p.print_prep = \'pop_box\') AS pop_item, (p.pricing_model::text = \'diecut_cards\' OR coalesce(p.pricing_config ? \'faces\', false)) AS card_item, coalesce(p.pricing_config ? \'cup\', false) AS cup_item, coalesce(p.pricing_config ? \'wrap\', false) AS wrap_item, coalesce(p.pricing_config ? \'box\', false) AS box_item, coalesce(p.pricing_config ? \'stand\', false) AS stand_item, (p.pricing_model::text IN (\'paper_sticker\', \'pp_sticker\') AND i.config ? \'sticker\') AS sheet_item, coalesce(p.pricing_config ? \'photoCal\', false) AS cal_item FROM order_files f JOIN order_items i ON i.id = f.order_item_id LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 ORDER BY f.id', [o.id])).rows
      .map((f: { id: number; original_name: string; expired: boolean }) => ({ ...f, url: f.expired ? null : staffFileLink(config.codePepper, f.id, f.original_name) }));
    const events = (await pool.query('SELECT e.at, e.kind, e.from_stage, e.to_stage, e.note, e.data, s.name AS staff FROM order_events e LEFT JOIN staff s ON s.id = e.actor_staff WHERE e.order_id = $1 ORDER BY e.at, e.id', [o.id])).rows;
    const shipment = (await pool.query('SELECT s.status, d.name AS driver, d.phone AS driver_phone FROM shipments s LEFT JOIN drivers d ON d.id = s.driver_id WHERE s.order_id = $1 ORDER BY s.id LIMIT 1', [o.id])).rows[0] ?? null;
    return c.json({ order: { ...(await customerOrderView(pool, o)), id: o.id, contact: { name: o.contact_name, phone: o.contact_phone, email: o.guest_email }, customerNote: o.customer_note, files, events, shipment } });
  });
  const moveBody = z.object({ expectedStage: z.enum([...ALL_STAGES, 'quote'] as [string, ...string[]]), to: z.enum(ALL_STAGES as unknown as [string, ...string[]]).optional(), note: z.string().max(500).optional(), override: z.boolean().optional() }).strict();
  app.post('/staff/orders/:id/advance', async c => {
    const { actor } = await requireStaff(c);
    const b = moveBody.parse(await c.req.json());
    const id = Number(c.req.param('id'));
    const moved = await withTx(pool, db => advance(db, actor, id, b as never));
    await flushMail(); await flushPhones();
    // "Send to production": the order goes to Prime Flow now (once)
    if ((await pool.query("SELECT 1 FROM orders WHERE id = $1 AND stage = 'production'", [id])).rowCount && await queuePrimeFlow(pool, id)) await toPrimeFlow();
    return c.json(moved);
  });
  /** Sends the order's emails again (customer, owners, or both): for checking how they look, or when one went missing. */
  app.post('/staff/orders/:id/resend-emails', async c => {
    await requireStaff(c);
    const b = z.object({ who: z.enum(['customer', 'owners', 'both']) }).parse(await c.req.json());
    const row = (await pool.query<{ number: string }>('SELECT number FROM orders WHERE id = $1', [Number(c.req.param('id'))])).rows[0];
    if (!row) return c.json({ error: 'NOT_FOUND', message: 'Order not found' }, 404);
    if (!config.mail?.resendOrder) return c.json({ error: 'UNAVAILABLE', message: 'Email is not set up' }, 503);
    return c.json(await config.mail.resendOrder(row.number, b.who));
  });
  /** Name, phone or delivery address typed wrong by the customer: the owner corrects it on this order. */
  app.post('/staff/orders/:id/contact', async c => {
    const { actor } = await requireStaff(c);
    const line = (max: number) => z.string().max(max).transform(visible).transform(latinDigits);
    const b = z.object({ name: z.string().trim().min(1).max(100).transform(visible), phone: line(30), address: z.object({ governorateId: z.number().int(), areaId: z.number().int(), block: line(80), street: line(80), avenue: line(80).optional(), house: line(80).optional(), building: line(80).optional(), floor: line(80).optional(), apartment: line(80).optional(), notes: line(300).optional(), keepPin: z.boolean() }).strict().optional() }).strict().parse(await c.req.json());
    return c.json(await withTx(pool, db => editOrderContact(db, actor, Number(c.req.param('id')), b)));
  });
  app.post('/staff/orders/:id/driver', async c => {
    const { actor } = await requireStaff(c);
    const { driverId } = z.object({ driverId: z.number().int() }).parse(await c.req.json());
    await withTx(pool, db => assignDriver(db, actor, Number(c.req.param('id')), driverId));
    return c.json({ ok: true });
  });
  const PROOF_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'webp'], PROOF_MAX = 50 * 1024 * 1024;
  app.post('/staff/orders/:id/proof/prepare', async c => {
    const { actor } = await requireStaff(c);
    if (!can(actor.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot change orders');
    if (!ofStore) throw new FlowError('BAD_TRANSITION', 'File upload is not set up on this server');
    const id = Number(c.req.param('id'));
    const b = z.object({ fileName: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('application/octet-stream') }).parse(await c.req.json());
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (!PROOF_EXT.includes(ext)) throw new FlowError('BAD_TRANSITION', `A proof is a PDF or a picture (${PROOF_EXT.join(', ')})`);
    if (b.size > PROOF_MAX) throw new FlowError('BAD_TRANSITION', 'The proof is larger than 50 MB');
    if (!(await pool.query('SELECT 1 FROM orders WHERE id = $1', [id])).rowCount) throw new FlowError('NOT_FOUND', 'Order not found');
    const key = `orders/${id}/proof/${randomBytes(6).toString('hex')}-${safeName(b.fileName)}`;
    return c.json({ key, upload: await ofStore.prepareUpload(key, { contentType: b.contentType, size: b.size, localUrl: `/staff/orders/${id}/proof/content?key=${encodeURIComponent(key)}` }) });
  });
  app.put('/staff/orders/:id/proof/content', async c => {   // local driver only (development and tests)
    await requireStaff(c);
    const key = c.req.query('key') ?? '';
    if (!ofStore?.save || !key.startsWith(`orders/${Number(c.req.param('id'))}/proof/`) || key.includes('..')) throw new FlowError('BAD_TRANSITION', 'Upload not allowed here');
    if (Number(c.req.header('content-length') ?? 0) > PROOF_MAX) throw new FlowError('BAD_TRANSITION', 'The proof is larger than 50 MB');
    return c.json({ ok: true, size: await ofStore.save(key, c.req.raw.body) });
  });
  app.get('/staff/orders/:id/proofs', async c => {
    await requireStaff(c);
    const rows = (await pool.query<{ version: number; status: string; customer_comment: string | null; sent_at: Date; decided_at: Date | null; storage_key: string }>('SELECT version, status, customer_comment, sent_at, decided_at, storage_key FROM proofs WHERE order_id = $1 ORDER BY version DESC', [Number(c.req.param('id'))])).rows;
    return c.json({ proofs: rows.map(r => ({ version: r.version, status: r.status, comment: r.customer_comment, sentAt: r.sent_at, decidedAt: r.decided_at, name: r.storage_key.split('/').pop()!.replace(/^[0-9a-f]{12}-/, '') })) });
  });
  app.get('/staff/orders/:id/proof/image', async c => { await requireStaff(c); const k = await proofKey(Number(c.req.param('id'))); if (!k || !ofStore) throw new FlowError('NOT_FOUND', 'No proof yet'); return fileThumb(ofStore, k, 900); });
  app.post('/staff/orders/:id/proof', async c => {
    const { actor } = await requireStaff(c);
    const { storageKey } = z.object({ storageKey: z.string().min(1).max(300) }).parse(await c.req.json());
    const pid = Number(c.req.param('id'));
    if (!storageKey.startsWith(`orders/${pid}/proof/`) || storageKey.includes('..') || !ofStore || !(await ofStore.info(storageKey))?.size) throw new FlowError('NOT_FOUND', 'The proof did not arrive. Try again.');
    const sent = await withTx(pool, db => sendProof(db, actor, Number(c.req.param('id')), storageKey));
    await flushMail(); await flushPhones();
    return c.json(sent);
  });
  app.post('/staff/orders/:id/proof/decision', async c => {
    const { actor } = await requireStaff(c);
    const b = z.object({ decision: z.enum(['approved', 'changes']), comment: z.string().max(1000).optional() }).parse(await c.req.json());
    await withTx(pool, db => decideProof(db, actor, Number(c.req.param('id')), b.decision, b.comment));
    return c.json({ ok: true });
  });
  app.post('/staff/orders/:id/cancel', async c => {
    const { actor } = await requireStaff(c);
    const { reason } = z.object({ reason: z.string().max(300) }).parse(await c.req.json());
    return c.json(await withTx(pool, db => cancelOrder(db, actor, Number(c.req.param('id')), reason)));
  });
  app.post('/staff/orders/:id/payment', async c => {
    const { actor } = await requireStaff(c);
    const { note } = z.object({ note: z.string().max(300) }).parse(await c.req.json());
    await withTx(pool, db => markPaid(db, actor, Number(c.req.param('id')), note));
    await purchased(Number(c.req.param('id')));
    return c.json({ ok: true });
  });
  app.post('/staff/orders/:id/notes', async c => {
    const { actor } = await requireStaff(c);
    if (!can(actor.role, 'orders.update')) throw new FlowError('FORBIDDEN', 'You cannot change orders');
    const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(await c.req.json());
    await pool.query("INSERT INTO order_events (order_id, actor_staff, kind, note) VALUES ($1,$2,'note',$3)", [Number(c.req.param('id')), actor.id, text]);
    return c.json({ ok: true }, 201);
  });

  // ───────────── digital product files (owner only) ─────────────
  const needProducts = async (c: Context) => { const { actor } = await requireStaff(c); if (!can(actor.role, 'products.edit')) throw new FlowError('FORBIDDEN', 'Only the owner manages products'); return actor; };
  const digitalProduct = async (id: number) => {
    const p = (await pool.query<{ id: number; name_en: string; kind: string; digital: { storageKey?: string; fileName?: string; size?: number; downloadLimit?: number; expiryDays?: number } | null }>('SELECT id, name_en, kind, digital FROM products WHERE id = $1', [id])).rows[0];
    if (!p) throw new FlowError('NOT_FOUND', 'Product not found');
    if (p.kind !== 'digital') throw new FlowError('BAD_TRANSITION', 'This product is not a digital product');
    return p;
  };
  app.get('/staff/products', async c => { await needProducts(c); return c.json({ products: await staffProducts(pool) }); });
  /** Show or hide a product without deleting it: published (in the store), draft (being prepared), private (finished, hidden, e.g. seasonal). */
  app.post('/staff/products/:id/status', async c => {
    await needProducts(c);
    const { status } = z.object({ status: z.enum(['published', 'draft', 'private']) }).parse(await c.req.json());
    const id = Number(c.req.param('id'));
    const r = await pool.query<{ status: string }>("UPDATE products SET status = $2::product_status WHERE id = $1 AND status <> 'archived' RETURNING status", [id, status]);
    if (!r.rows[0]) throw new FlowError('NOT_FOUND', 'Product not found');
    return c.json({ ok: true, status: r.rows[0].status });
  });
  /** A new product, created as a draft with one price. Texts, details and photos are then saved with the calls below. */
  app.post('/staff/products', async c => {
    const actor = await needProducts(c);
    if (limited(c, 'product-new', 30)) return tooMany(c);
    const b = z.object({ name: z.string().trim().min(1).max(200), kind: z.enum(['simple', 'variable', 'digital']).default('simple') }).strict().parse(await c.req.json());
    const base = b.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'product';
    const out = await withTx(pool, async db => {
      let slug = base;
      for (let n = 2; (await db.query('SELECT 1 FROM products WHERE slug_en = $1', [slug])).rowCount; n++) slug = `${base}-${n}`;
      const row = (await db.query<{ id: number }>("INSERT INTO products (slug_en, name_en, kind, status, pricing_model) VALUES ($1,$2,$3::product_kind,'draft','tiered') RETURNING id", [slug, b.name, b.kind])).rows[0];
      await db.query('INSERT INTO price_tiers (product_id, qty, base_price) VALUES ($1, 1, 0)', [row.id]);
      return { id: row.id, slug };
    });
    await audit(actor.id, 'product.create', String(out.id), { name: b.name });
    return c.json({ ok: true, ...out }, 201);
  });
  // ───────────── coupons (Offers & coupons page) ─────────────
  const couponList = async () => (await pool.query<{ id: number; code: string; kind: 'percent' | 'fixed'; amount: string; min_subtotal: string | null; max_uses: number | null; per_customer: number | null; ends_at: Date | null; active: boolean; used: number; scope: 'all' | 'include' | 'exclude'; product_ids: string[]; category_ids: string[] }>(
    `SELECT c.id, c.code::text AS code, c.kind, c.amount, c.min_subtotal, c.max_uses, c.per_customer, c.ends_at, c.active, c.scope, c.product_ids, c.category_ids,
            (SELECT count(*)::int FROM orders o WHERE o.coupon_id = c.id AND o.stage <> 'cancelled' AND NOT o.is_test) AS used
       FROM coupons c ORDER BY c.active DESC, c.id DESC`)).rows.map(c => ({
      id: c.id, code: c.code, kind: c.kind, amount: Number(c.amount), minSubtotal: c.min_subtotal == null ? null : Number(c.min_subtotal),
      maxUses: c.max_uses, perCustomer: c.per_customer, endsAt: c.ends_at ? new Date(c.ends_at.getTime() + 3 * 3600_000).toISOString().slice(0, 10) : null, active: c.active, used: c.used,
      scope: c.scope, productIds: c.product_ids.map(Number), categoryIds: c.category_ids.map(Number) }));
  const couponBody = z.object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,40}$/, 'Use 3 to 40 letters, numbers or dashes'),
    kind: z.enum(['percent', 'fixed']), amount: z.number().positive().max(100_000),
    minSubtotal: z.number().min(0).max(100_000).nullable().optional(), maxUses: z.number().int().positive().max(1_000_000).nullable().optional(),
    perCustomer: z.number().int().positive().max(1000).nullable().optional(), endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), active: z.boolean().optional(),
    scope: z.enum(['all', 'include', 'exclude']).default('all'),
    productIds: z.array(z.number().int().positive()).max(500).default([]), categoryIds: z.array(z.number().int().positive()).max(100).default([]),
  }).strict().refine(b => b.kind !== 'percent' || b.amount <= 100, { message: 'A percentage cannot be more than 100' })
    .refine(b => b.scope === 'all' || b.productIds.length + b.categoryIds.length > 0, { message: 'Pick at least one product or category, or apply the code to all products' });
  /** Only products and categories that exist are kept on a code. */
  const couponTargets = async (b: { scope: string; productIds: number[]; categoryIds: number[] }) => {
    if (b.scope === 'all') return { productIds: [] as number[], categoryIds: [] as number[] };
    const p = (await pool.query<{ id: string }>('SELECT id FROM products WHERE id = ANY($1)', [b.productIds])).rows.map(r => Number(r.id));
    const k = (await pool.query<{ id: string }>('SELECT id FROM categories WHERE id = ANY($1)', [b.categoryIds])).rows.map(r => Number(r.id));
    return { productIds: p, categoryIds: k };
  };
  const endOfKuwaitDay = (d: string | null | undefined) => (d ? `${d}T23:59:59+03:00` : null);
  app.get('/staff/coupons', async c => {
    await needOwner(c, 'offers');
    // what the "applies to" picker can choose from
    const categories = (await pool.query<{ id: string; name_en: string; name_ar: string; n: number }>(
      "SELECT c.id, c.name_en, coalesce(c.name_ar, c.name_en) AS name_ar, (SELECT count(*)::int FROM products p WHERE p.category_id = c.id AND p.status <> 'archived') AS n FROM categories c ORDER BY c.position, c.id")).rows
      .map(r => ({ id: Number(r.id), name: { en: r.name_en, ar: r.name_ar }, products: r.n }));
    const products = (await pool.query<{ id: string; name_en: string; name_ar: string | null; category_id: string | null; status: string }>(
      "SELECT id, name_en, name_ar, category_id, status::text FROM products WHERE status <> 'archived' ORDER BY position, id")).rows
      .map(r => ({ id: Number(r.id), name: { en: r.name_en, ar: r.name_ar ?? r.name_en }, categoryId: r.category_id == null ? null : Number(r.category_id), status: r.status }));
    return c.json({ coupons: await couponList(), targets: { categories, products } });
  });
  app.post('/staff/coupons', async c => {
    const actor = await needOwner(c, 'offers');
    const b = couponBody.parse(await c.req.json());
    if (await isTestCode(b.code)) return c.json({ error: 'CONFLICT', message: 'This code is used for test orders' }, 409);
    const tg = await couponTargets(b);
    const r = await pool.query(`INSERT INTO coupons (code, kind, amount, min_subtotal, max_uses, per_customer, ends_at, active, scope, product_ids, category_ids) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (code) DO NOTHING RETURNING id`,
      [b.code, b.kind, b.amount, b.minSubtotal || null, b.maxUses ?? null, b.perCustomer ?? null, endOfKuwaitDay(b.endsAt), b.active ?? true, b.scope, tg.productIds, tg.categoryIds]);
    if (!r.rowCount) return c.json({ error: 'CONFLICT', message: 'This code already exists' }, 409);
    await audit(actor.id, 'coupon.create', b.code, { kind: b.kind, amount: b.amount, scope: b.scope });
    return c.json({ coupons: await couponList() }, 201);
  });
  app.post('/staff/coupons/:id', async c => {
    const actor = await needOwner(c, 'offers');
    const id = Number(c.req.param('id'));
    const b = couponBody.parse(await c.req.json());
    const tg = await couponTargets(b);
    const r = await pool.query(`UPDATE coupons SET code = $2, kind = $3, amount = $4, min_subtotal = $5, max_uses = $6, per_customer = $7, ends_at = $8, active = $9, scope = $10, product_ids = $11, category_ids = $12 WHERE id = $1`,
      [id, b.code, b.kind, b.amount, b.minSubtotal || null, b.maxUses ?? null, b.perCustomer ?? null, endOfKuwaitDay(b.endsAt), b.active ?? true, b.scope, tg.productIds, tg.categoryIds]).catch(e => { if ((e as { code?: string }).code === '23505') return null; throw e; });
    if (r === null) return c.json({ error: 'CONFLICT', message: 'This code already exists' }, 409);
    if (!r.rowCount) throw new FlowError('NOT_FOUND', 'Coupon not found');
    await audit(actor.id, 'coupon.update', b.code, { active: b.active });
    return c.json({ coupons: await couponList() });
  });
  /** A code that orders already used is switched off rather than deleted, so old orders keep their record. */
  app.delete('/staff/coupons/:id', async c => {
    const actor = await needOwner(c, 'offers');
    const id = Number(c.req.param('id'));
    const used = (await pool.query('SELECT 1 FROM orders WHERE coupon_id = $1 LIMIT 1', [id])).rowCount;
    if (used) await pool.query('UPDATE coupons SET active = false WHERE id = $1', [id]);
    else await pool.query('DELETE FROM coupons WHERE id = $1', [id]);
    await audit(actor.id, used ? 'coupon.deactivate' : 'coupon.delete', String(id), {});
    return c.json({ coupons: await couponList(), kept: !!used });
  });
  // ───────────── client logos ("Trusted by" on the home page) ─────────────
  const clientLogos = async () => (await pool.query<{ id: number; name: string; image: string }>('SELECT id, name, image FROM client_logos ORDER BY position, id')).rows;
  app.get('/client-logos', async c => c.json({ logos: await clientLogos() }));
  app.get('/staff/client-logos', async c => { await needProducts(c); return c.json({ logos: await clientLogos() }); });
  app.post('/staff/client-logos', async c => {
    const actor = await needProducts(c);
    if (limited(c, 'photos', 60)) return tooMany(c);
    if (!config.photoStore) throw new FlowError('NOT_FOUND', 'Photo storage is not set up on this server');
    const b = z.object({ name: z.string().trim().min(1).max(80), data: z.string().min(100).max(2_800_000).regex(/^[A-Za-z0-9+/]+=*$/) }).strict().parse(await c.req.json());
    const bytes = Buffer.from(b.data, 'base64'), type = imageType(bytes);
    if (!type) return c.json({ error: 'BAD_FILE', message: 'Only PNG, JPG or WebP pictures' }, 422);
    if (Number((await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM client_logos')).rows[0].n) >= 60) throw new FlowError('BAD_TRANSITION', 'Up to 60 client logos');
    const key = `clients/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${type.split('/')[1].replace('jpeg', 'jpg')}`;
    const image = await uploadPhoto(config.photoStore, key, type, bytes);
    await pool.query('INSERT INTO client_logos (name, image, position) VALUES ($1, $2, (SELECT coalesce(max(position), -1) + 1 FROM client_logos))', [b.name, image]);
    await audit(actor.id, 'client_logo.add', key, { name: b.name });
    return c.json({ logos: await clientLogos() }, 201);
  });
  /** The logos in the order given; a logo left out of the list is deleted (and its picture removed from storage). Names can be changed here too. */
  app.post('/staff/client-logos/set', async c => {
    const actor = await needProducts(c);
    const b = z.object({ logos: z.array(z.object({ id: z.number().int(), name: z.string().trim().min(1).max(80) }).strict()).max(60) }).strict().parse(await c.req.json());
    const gone: string[] = [];
    await withTx(pool, async db => {
      const cur = (await db.query<{ id: number; image: string }>('SELECT id, image FROM client_logos')).rows;
      const keep = new Set(b.logos.map(l => l.id));
      if (b.logos.some(l => !cur.some(r => r.id === l.id))) throw new FlowError('BAD_TRANSITION', 'Unknown logo');
      for (const r of cur) if (!keep.has(r.id)) { await db.query('DELETE FROM client_logos WHERE id = $1', [r.id]); gone.push(r.image); }
      for (const [i, l] of b.logos.entries()) await db.query('UPDATE client_logos SET position = $2, name = $3 WHERE id = $1', [l.id, i, l.name]);
    });
    if (config.photoStore) for (const g of gone) await removePhotoObject(config.photoStore, g);
    await audit(actor.id, 'client_logo.set', String(b.logos.length), { removed: gone.length });
    return c.json({ logos: await clientLogos() });
  });
  /** Product photos. The browser shrinks the picture first; the server checks what the bytes really are, stores it in the public bucket and lists it last. */
  const productImages = async (id: number) => (await pool.query<{ storage_key: string; source_url: string | null }>('SELECT m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = $1 ORDER BY pi.position, m.id', [id])).rows.map(mediaRef);
  app.post('/staff/products/:id/photos', async c => {
    const actor = await needProducts(c);
    if (limited(c, 'photos', 60)) return tooMany(c);
    if (!config.photoStore) throw new FlowError('NOT_FOUND', 'Photo storage is not set up on this server');
    const id = Number(c.req.param('id'));
    const b = z.object({ data: z.string().min(100).max(4_200_000).regex(/^[A-Za-z0-9+/]+=*$/) }).strict().parse(await c.req.json());
    const bytes = Buffer.from(b.data, 'base64'), type = imageType(bytes);
    if (!type) return c.json({ error: 'BAD_FILE', message: 'Only JPG, PNG or WebP pictures' }, 422);
    if (!(await pool.query("SELECT 1 FROM products WHERE id = $1 AND status <> 'archived'", [id])).rowCount) throw new FlowError('NOT_FOUND', 'Product not found');
    if (Number((await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM product_images WHERE product_id = $1', [id])).rows[0].n) >= 12) throw new FlowError('BAD_TRANSITION', 'A product can have up to 12 photos');
    const key = `p/n${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${type.split('/')[1].replace('jpeg', 'jpg')}`;
    const address = await uploadPhoto(config.photoStore, key, type, bytes);
    // the picture's size is kept for the Meta catalogue (it needs 500 × 500 or more); sharp is loaded only here
    const dims = await import('sharp').then(async ({ default: sharp }) => { const md = await sharp(bytes).metadata(); return md.width && md.height ? { width: md.width, height: md.height } : null; }).catch(() => null);
    await withTx(pool, async db => {
      const m = (await db.query<{ id: number }>('INSERT INTO media (storage_key, mime, bytes, width, height) VALUES ($1,$2,$3,$4,$5) RETURNING id', [address, type, bytes.length, dims?.width ?? null, dims?.height ?? null])).rows[0];
      await db.query('INSERT INTO product_images (product_id, media_id, position) VALUES ($1,$2,(SELECT coalesce(max(position), -1) + 1 FROM product_images WHERE product_id = $1))', [id, m.id]);
    });
    await audit(actor.id, 'product.photo', String(id), { added: key });
    return c.json({ ok: true, images: await productImages(id) }, 201);
  });
  /** A picture for one choice (a colour, a size…): stored like a product photo but not added to the gallery. The editor puts the address on the value and saves it with the options. */
  app.post('/staff/products/:id/option-photo', async c => {
    const actor = await needProducts(c);
    if (limited(c, 'photos', 60)) return tooMany(c);
    if (!config.photoStore) throw new FlowError('NOT_FOUND', 'Photo storage is not set up on this server');
    const id = Number(c.req.param('id'));
    const b = z.object({ data: z.string().min(100).max(4_200_000).regex(/^[A-Za-z0-9+/]+=*$/) }).strict().parse(await c.req.json());
    const bytes = Buffer.from(b.data, 'base64'), type = imageType(bytes);
    if (!type) return c.json({ error: 'BAD_FILE', message: 'Only JPG, PNG or WebP pictures' }, 422);
    if (!(await pool.query("SELECT 1 FROM products WHERE id = $1 AND status <> 'archived'", [id])).rowCount) throw new FlowError('NOT_FOUND', 'Product not found');
    const key = `p/o${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${type.split('/')[1].replace('jpeg', 'jpg')}`;
    const address = await uploadPhoto(config.photoStore, key, type, bytes);
    await pool.query('INSERT INTO media (storage_key, mime, bytes) VALUES ($1,$2,$3)', [address, type, bytes.length]);
    await audit(actor.id, 'product.option_photo', String(id), { added: key });
    return c.json({ ok: true, image: address }, 201);
  });
  /** The photos in the order given (first = main). A photo left out of the list is removed from the product, and from storage when nothing else uses it. */
  app.post('/staff/products/:id/photos/set', async c => {
    const actor = await needProducts(c);
    const id = Number(c.req.param('id'));
    const b = z.object({ images: z.array(z.string().min(1).max(600)).max(12) }).strict().parse(await c.req.json());
    const gone: string[] = [];
    await withTx(pool, async db => {
      const cur = (await db.query<{ media_id: number; storage_key: string; source_url: string | null }>('SELECT pi.media_id, m.storage_key, m.source_url FROM product_images pi JOIN media m ON m.id = pi.media_id WHERE pi.product_id = $1 FOR UPDATE OF pi', [id])).rows;
      const byRef = new Map(cur.map(r => [mediaRef(r), r]));
      if (b.images.some(x => !byRef.has(x)) || new Set(b.images).size !== b.images.length) throw new FlowError('BAD_TRANSITION', 'Unknown photo');
      for (const r of cur) if (!b.images.includes(mediaRef(r))) {
        await db.query('DELETE FROM product_images WHERE product_id = $1 AND media_id = $2', [id, r.media_id]);
        if (!(await db.query('SELECT 1 FROM product_images WHERE media_id = $1 UNION ALL SELECT 1 FROM categories WHERE image_id = $1 UNION ALL SELECT 1 FROM option_values WHERE image = $2', [r.media_id, mediaRef(r)])).rowCount) { await db.query('DELETE FROM media WHERE id = $1', [r.media_id]); gone.push(r.source_url ?? r.storage_key); }
      }
      for (const [i, ref] of b.images.entries()) await db.query('UPDATE product_images SET position = $3 WHERE product_id = $1 AND media_id = $2', [id, byRef.get(ref)!.media_id, i]);
    });
    if (config.photoStore) for (const g of gone) await removePhotoObject(config.photoStore, g);
    await audit(actor.id, 'product.photo', String(id), { count: b.images.length, removed: gone.length });
    return c.json({ ok: true, images: await productImages(id) });
  });
  /** The words customers read: name, short text and long description, in both languages. Plain text only (the storefront never renders HTML from here). */
  app.post('/staff/products/:id/texts', async c => {
    const actor = await needProducts(c);
    const text = (max: number) => z.string().max(max).transform(v => v.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim());
    const b = z.object({ name: z.object({ en: text(200).pipe(z.string().min(1)), ar: text(200) }), short: z.object({ en: text(600), ar: text(600) }), description: z.object({ en: text(8000), ar: text(8000) }), arStatus: z.enum(['auto', 'reviewed', 'edited']).optional() }).strict().parse(await c.req.json());
    const id = Number(c.req.param('id'));
    const r = await pool.query("UPDATE products SET name_en = $2, name_ar = NULLIF($3, ''), short_en = NULLIF($4, ''), short_ar = NULLIF($5, ''), description_en = NULLIF($6, ''), description_ar = NULLIF($7, ''), ar_status = coalesce($8::ar_status, ar_status) WHERE id = $1 AND status <> 'archived'",
      [id, b.name.en, b.name.ar, b.short.en, b.short.ar, b.description.en, b.description.ar, b.arStatus ?? null]);
    if (!r.rowCount) throw new FlowError('NOT_FOUND', 'Product not found');
    await audit(actor.id, 'product.texts', String(id), { name: b.name.en });
    return c.json({ ok: true });
  });
  /** Arabic for the product being edited (name, texts, choice names). Only returned to the editor; it is saved with the product. */
  app.post('/staff/translate', async c => {
    const actor = await needProducts(c);
    const b = z.object({ name: z.string().max(200), short: z.string().max(600), description: z.string().max(8000), labels: z.array(z.string().max(120)).max(200) }).strict().parse(await c.req.json());
    if (limited(c, 'translate', 12)) return tooMany(c);
    const key = await config.settings?.get('claude', 'api_key');
    const ask = config.translateAsk ?? (key ? claudeAsk(key) : null);
    if (!ask) return c.json({ error: 'NOT_SET', message: 'Automatic translation is not set up' }, 503);
    try { const out = await translateProduct(b, ask); await audit(actor.id, 'product.translate', '0', { name: b.name }); return c.json(out); }
    catch (e) { if (e instanceof TranslateError) return c.json({ error: e.code, message: e.message }, 502); throw e; }
  });
  /** The product's choices (size, paper, finish…), like WooCommerce attributes and variations. A choice can carry its own price per quantity
   *  (each agenda size its own price) and its own specs. Replaces the product's choice groups; text and file add-ons stay. Table-priced products only. */
  app.post('/staff/products/:id/options', async c => {
    const actor = await needProducts(c);
    const id = Number(c.req.param('id'));
    const txt = (max: number) => z.string().max(max).transform(v => v.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim());
    const key = z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/).optional();
    const b = z.object({
      groups: z.array(z.object({
        key, label: z.object({ en: txt(80).pipe(z.string().min(1)), ar: txt(80) }),
        values: z.array(z.object({
          key, label: z.object({ en: txt(120).pipe(z.string().min(1)), ar: txt(120) }),
          mult: z.number().min(0.01).max(100).default(1), add: z.number().min(-100_000).max(100_000).default(0), unit: z.number().min(0).max(100_000).default(0), isDefault: z.boolean().default(false),
          image: z.string().trim().max(500).nullable().optional(),
          tiers: z.array(z.tuple([z.number().int().min(1).max(1_000_000), z.number().min(0).max(100_000)])).max(40).nullable().optional(),
          details: z.object({ en: txt(2000), ar: txt(2000) }).nullable().optional(),
        }).strict()).min(1).max(60),
      }).strict()).max(12),
    }).strict().parse(await c.req.json());
    const slugKey = (s: string, used: Set<string>, fallback: string) => {
      let k = s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || fallback;
      for (let n = 2; used.has(k); n++) k = `${k.replace(/-\d+$/, '')}-${n}`;
      used.add(k); return k;
    };
    const gKeys = new Set<string>();
    const groups = b.groups.map((g, gi) => {
      const vKeys = new Set<string>();
      const values = g.values.map((v, vi) => {
        if (v.tiers && new Set(v.tiers.map(t => t[0])).size !== v.tiers.length) throw new FlowError('BAD_TRANSITION', `“${v.label.en}”: two prices have the same quantity`);
        return { ...v, key: v.key && !vKeys.has(v.key) ? (vKeys.add(v.key), v.key) : slugKey(v.label.en, vKeys, `v${vi + 1}`) };
      });
      if (values.filter(v => v.isDefault).length > 1) throw new FlowError('BAD_TRANSITION', `“${g.label.en}”: only one value can be the default`);
      return { ...g, values, key: g.key && !gKeys.has(g.key) ? (gKeys.add(g.key), g.key) : slugKey(g.label.en, gKeys, `o${gi + 1}`) };
    });
    if (groups.filter(g => g.values.some(v => v.tiers?.length)).length > 1) throw new FlowError('BAD_TRANSITION', 'Only one option can set its own prices (for example Size)');
    await withTx(pool, async db => {
      const cur = (await db.query<{ pricing_model: string; kind: string }>("SELECT pricing_model::text, kind::text FROM products WHERE id = $1 AND status <> 'archived' FOR UPDATE", [id])).rows[0];
      if (!cur) throw new FlowError('NOT_FOUND', 'Product not found');
      if (cur.pricing_model !== 'tiered') throw new FlowError('BAD_TRANSITION', 'This product is priced by its calculator; its choices are set there');
      const addons = (await db.query<{ key: string }>("SELECT key FROM option_groups WHERE product_id = $1 AND kind <> 'choice'", [id])).rows.map(r => r.key);
      const clash = groups.find(g => addons.includes(g.key)); if (clash) throw new FlowError('BAD_TRANSITION', `The option key “${clash.key}” is used by an add-on`);
      await db.query("DELETE FROM option_groups WHERE product_id = $1 AND kind = 'choice'", [id]);
      for (const [gi, g] of groups.entries()) {
        const gid = (await db.query<{ id: number }>("INSERT INTO option_groups (product_id, key, kind, label_en, label_ar, required, position) VALUES ($1,$2,'choice',$3,$4,true,$5) RETURNING id", [id, g.key, g.label.en, g.label.ar || g.label.en, gi])).rows[0].id;
        for (const [vi, v] of g.values.entries()) {
          const tiers = v.tiers?.length ? JSON.stringify([...v.tiers].sort((x, y) => x[0] - y[0]).map(([q, p]) => [q, Math.round(p * 1000) / 1000])) : null;
          await db.query('INSERT INTO option_values (group_id, key, label_en, label_ar, mult, add_price, is_default, position, image, price_tiers, details_en, details_ar, unit_price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)',
            [gid, v.key, v.label.en, v.label.ar || v.label.en, v.mult, Math.round(v.add * 1000) / 1000, v.isDefault, vi, v.image || null, tiers, v.details?.en || null, v.details?.ar || null, Math.round(v.unit * 1000) / 1000]);
        }
      }
    });
    await audit(actor.id, 'product.options', String(id), { groups: groups.length });
    return c.json({ ok: true, groups: groups.map(g => ({ key: g.key, values: g.values.map(v => v.key) })) });
  });
  /** The product's link (slug), for example agenda-2027. The old link keeps working: it redirects to the new one. */
  app.post('/staff/products/:id/slug', async c => {
    const actor = await needProducts(c);
    const id = Number(c.req.param('id'));
    const { slug } = z.object({ slug: z.string().trim().toLowerCase().transform(s => s.normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)).pipe(z.string().min(2, 'Use at least 2 letters or numbers')) }).strict().parse(await c.req.json());
    const out = await withTx(pool, async db => {
      const cur = (await db.query<{ slug_en: string; old_slugs: string[] }>("SELECT slug_en, old_slugs FROM products WHERE id = $1 AND status <> 'archived' FOR UPDATE", [id])).rows[0];
      if (!cur) throw new FlowError('NOT_FOUND', 'Product not found');
      if (cur.slug_en === slug) return { slug, oldSlugs: cur.old_slugs };
      const taken = (await db.query('SELECT 1 FROM products WHERE id <> $1 AND (slug_en = $2 OR $2 = ANY(old_slugs))', [id, slug])).rowCount;
      if (taken) throw new FlowError('BAD_TRANSITION', `Another product already uses the link “${slug}”`);
      const old = [...new Set([...cur.old_slugs, cur.slug_en])].filter(s => s !== slug).slice(-20);
      await db.query('UPDATE products SET slug_en = $2, old_slugs = $3::text[] WHERE id = $1', [id, slug, old]);
      return { slug, oldSlugs: old };
    });
    await audit(actor.id, 'product.slug', String(id), { slug: out.slug });
    return c.json({ ok: true, ...out });
  });
  /** The rest of the product page: where it is listed, how fast it is made, the switches, its labels, and its prices (quantity tiers, or one price for a simple product). */
  app.post('/staff/products/:id/details', async c => {
    const actor = await needProducts(c);
    const b = z.object({
      kind: z.enum(['simple', 'variable', 'digital']).optional(),
      category: z.string().max(100).nullable().optional(), turnaround: z.number().int().min(0).max(120).optional(), /** a pre-order: the day it will be ready; null goes back to the working days */ readyOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d).nullable().optional(), /** pieces in one pack of a ready-made product, shown beside the price; null when it is a single item */ pack: z.number().int().min(2).max(10_000).nullable().optional(), packUnit: z.enum(['set', 'cup']).nullable().optional(), packIn: z.enum(['carton']).nullable().optional(), designer: z.boolean().optional(), upload: z.boolean().optional(), later: z.boolean().optional(), allowArtwork: z.boolean().optional(), proof: z.boolean().optional(), inStock: z.boolean().optional(), /** pieces left to sell; null = not counted */ stockQty: z.number().int().min(0).max(100_000).nullable().optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
      tiers: z.array(z.tuple([z.number().int().min(1).max(1_000_000), z.number().min(0).max(100_000)])).min(1).max(40).optional(),
      /** null removes the sale. A fixed sale price is for products with one price; a percentage works on every product. */
      sale: z.object({ kind: z.enum(['percent', 'fixed']), value: z.number().positive().max(100_000), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d).nullable() }).strict().nullable().optional(),
    }).strict().parse(await c.req.json());
    const id = Number(c.req.param('id'));
    if (b.tiers && new Set(b.tiers.map(t => t[0])).size !== b.tiers.length) throw new FlowError('BAD_TRANSITION', 'Two price tiers have the same quantity');
    const out = await withTx(pool, async db => {
      const cur = (await db.query<{ pricing_model: string; kind: string }>("SELECT pricing_model::text, kind::text FROM products WHERE id = $1 AND status <> 'archived' FOR UPDATE", [id])).rows[0];
      if (!cur) throw new FlowError('NOT_FOUND', 'Product not found');
      const sets: string[] = []; const vals: unknown[] = [id];
      const add = (sql: string, v: unknown) => { vals.push(v); sets.push(sql.replace('$#', `$${vals.length}`)); };
      if (b.category !== undefined) {
        if (b.category === null || b.category === '') add('category_id = $#', null);
        else { const r = (await db.query<{ id: number }>('SELECT id FROM categories WHERE slug = $1', [b.category])).rows[0]; if (!r) throw new FlowError('NOT_FOUND', 'Category not found'); add('category_id = $#', r.id); }
      }
      if (b.kind && b.kind !== cur.kind) {
        if (cur.kind === 'digital') throw new FlowError('BAD_TRANSITION', 'A digital product cannot become a printed one; make a new product');
        if (b.kind === 'digital' && cur.pricing_model !== 'tiered') throw new FlowError('BAD_TRANSITION', 'A product with a size calculator cannot become a digital one');
        add('kind = $#::product_kind', b.kind); cur.kind = b.kind;   // the tiers below follow the new type
      }
      if (b.turnaround !== undefined) add('turnaround_days = $#', b.turnaround);
      // both live in pricing_config, and one UPDATE can set a column only once; null takes the setting away
      const cfg = { ...(b.readyOn !== undefined ? { readyOn: b.readyOn } : {}), ...(b.pack !== undefined ? { pack: b.pack } : {}), ...(b.packUnit !== undefined ? { packUnit: b.packUnit } : {}), ...(b.packIn !== undefined ? { packIn: b.packIn } : {}) };
      if (Object.keys(cfg).length) add(`pricing_config = (coalesce(pricing_config, '{}'::jsonb) - '{${Object.keys(cfg).join(',')}}'::text[]) || jsonb_strip_nulls($#::jsonb)`, JSON.stringify(cfg));
      if (b.designer !== undefined) add('designer_enabled = $#', b.designer);
      if (b.upload !== undefined) add('upload_enabled = $#', b.upload);
      if (b.later !== undefined) add('later_enabled = $#', b.later);
      if (b.allowArtwork !== undefined) add('allow_artwork = $#', b.allowArtwork);   // a simple product asks for the customer's design
      if (b.proof !== undefined) add('requires_proof = $#', b.proof);
      if (b.inStock !== undefined) add('in_stock = $#', b.inStock);
      if (b.stockQty !== undefined) {
        if (b.stockQty !== null && (cur.kind === 'digital' || cur.pricing_model !== 'tiered')) throw new FlowError('BAD_TRANSITION', 'Stock is counted only for products sold by the piece');
        add('stock_qty = $#', b.stockQty);
      }
      if (b.tags !== undefined) add('tags = $#::text[]', [...new Set(b.tags)].sort());
      if (sets.length) await db.query(`UPDATE products SET ${sets.join(', ')} WHERE id = $1`, vals);
      // prices: only products priced from a table. Calculator products (bags, stickers, UV DTF) keep their formula.
      let prices: 'saved' | 'calculator' | 'unchanged' = 'unchanged';
      if (b.tiers) {
        if (cur.pricing_model !== 'tiered') prices = 'calculator';
        else {
          const tiers = cur.kind === 'variable' ? [...b.tiers].sort((x, y) => x[0] - y[0]) : [[1, b.tiers[0][1]] as [number, number]];
          await db.query('DELETE FROM price_tiers WHERE product_id = $1', [id]);
          for (const [qty, price] of tiers) await db.query('INSERT INTO price_tiers (product_id, qty, base_price) VALUES ($1,$2,$3)', [id, qty, Math.round(price * 1000) / 1000]);
          prices = 'saved';
        }
      }
      if (b.sale !== undefined) {
        const s = b.sale;
        if (s?.kind === 'percent' && s.value > 95) throw new FlowError('BAD_TRANSITION', 'A sale can take up to 95% off');
        if (s?.kind === 'fixed') {
          if (cur.kind === 'variable') throw new FlowError('BAD_TRANSITION', 'This product has several prices, so its sale must be a percentage');
          const normal = Number((await db.query<{ p: string }>('SELECT base_price::text AS p FROM price_tiers WHERE product_id = $1 ORDER BY qty LIMIT 1', [id])).rows[0]?.p ?? 0);
          if (s.value >= normal) throw new FlowError('BAD_TRANSITION', `The sale price must be lower than the normal price (${normal.toFixed(3)} KWD)`);
        }
        await db.query('UPDATE products SET sale_kind = $2, sale_value = $3, sale_ends_on = $4 WHERE id = $1', [id, s?.kind ?? null, s ? Math.round(s.value * 1000) / 1000 : null, s?.endsOn ?? null]);
      }
      return { prices };
    });
    await audit(actor.id, 'product.details', String(id), { ...b, tiers: b.tiers?.length });
    return c.json({ ok: true, ...out });
  });
  /** One change applied to many products at once: the ones selected in the list, or every product in a category, or all of them. */
  app.post('/staff/products/bulk', async c => {
    await needProducts(c);
    const b = z.object({
      ids: z.array(z.number().int().positive()).max(1000).optional(), category: z.string().max(100).optional(), all: z.boolean().optional(),
      set: z.object({ status: z.enum(['published', 'draft', 'private']).optional(), category: z.string().max(100).nullable().optional(), inStock: z.boolean().optional(), readyMade: z.boolean().optional(), addTags: z.array(z.string().trim().min(1).max(40)).max(10).optional(), removeTags: z.array(z.string().trim().min(1).max(40)).max(10).optional() }).strict(),
    }).strict().parse(await c.req.json());
    if (!b.ids?.length && !b.category && !b.all) throw new FlowError('BAD_TRANSITION', 'Choose which products to change');
    if (!Object.values(b.set).some(v => v !== undefined)) throw new FlowError('BAD_TRANSITION', 'Choose what to change');
    const out = await withTx(pool, async db => {
      let catId: number | null | undefined;
      if (b.set.category !== undefined) {
        if (b.set.category === null) catId = null;
        else { const r = (await db.query<{ id: number }>('SELECT id FROM categories WHERE slug = $1', [b.set.category])).rows[0]; if (!r) throw new FlowError('NOT_FOUND', 'Category not found'); catId = r.id; }
      }
      const where = b.ids?.length ? 'id = ANY($1)' : b.category ? 'category_id = (SELECT id FROM categories WHERE slug = $1)' : 'true';
      const param = b.ids?.length ? [b.ids] : b.category ? [b.category] : [];
      const sets: string[] = []; const vals: unknown[] = [...param];
      const add = (sql: string, v: unknown) => { vals.push(v); sets.push(sql.replace('$#', `$${vals.length}`)); };
      if (b.set.status) add("status = $#::product_status", b.set.status);
      if (catId !== undefined) add('category_id = $#', catId);
      if (b.set.inStock !== undefined) add('in_stock = $#', b.set.inStock);
      if (b.set.readyMade !== undefined) add('ready_made = $#', b.set.readyMade);
      if (b.set.addTags?.length) add('tags = (SELECT coalesce(array_agg(DISTINCT t ORDER BY t), \'{}\') FROM unnest(tags || $#::text[]) t)', b.set.addTags);
      if (b.set.removeTags?.length) add('tags = array(SELECT t FROM unnest(tags) t WHERE t <> ALL($#::text[]))', b.set.removeTags);
      const r = await db.query(`UPDATE products SET ${sets.join(', ')} WHERE ${where} AND status <> 'archived'`, vals);
      return r.rowCount ?? 0;
    });
    return c.json({ ok: true, changed: out });
  });
  /** Owner only: copies names, short texts and descriptions from the old WordPress site's export into the catalogue. Safe to repeat. */
  app.post('/staff/products/import-texts', async c => { await needProducts(c); return c.json({ ok: true, ...(await importProductTexts(pool)) }); });
  app.get('/staff/digital-products', async c => {
    await needProducts(c);
    const rows = (await pool.query<{ id: number; name_en: string; name_ar: string | null; status: string; digital: { storageKey?: string; fileName?: string; size?: number; downloadLimit?: number; expiryDays?: number } | null }>("SELECT id, name_en, name_ar, status, digital FROM products WHERE kind = 'digital' ORDER BY id")).rows;
    return c.json({ storage: store ? 'ready' : 'missing', maxMb: MAX_BYTES / 1048576, products: rows.map(r => ({ id: r.id, name: { en: r.name_en, ar: r.name_ar ?? r.name_en }, status: r.status, fileName: r.digital?.fileName ?? null, size: r.digital?.size ?? null, hasFile: !!r.digital?.storageKey, downloadLimit: r.digital?.downloadLimit ?? 5, expiryDays: r.digital?.expiryDays ?? 30 })) });
  });
  app.post('/staff/products/:id/digital-file/prepare', async c => {
    await needProducts(c);
    if (!store) throw new FlowError('BAD_TRANSITION', 'File storage is not set up on this server');
    const id = Number(c.req.param('id')); await digitalProduct(id);
    const b = z.object({ fileName: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('application/octet-stream') }).parse(await c.req.json());
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXT.includes(ext)) throw new FlowError('BAD_TRANSITION', `.${ext} files are not allowed. Allowed: ${ALLOWED_EXT.join(', ')}`);
    if (b.size > MAX_BYTES) throw new FlowError('BAD_TRANSITION', `The file is larger than ${MAX_BYTES / 1048576} MB`);
    const key = `digital/${id}/${randomBytes(6).toString('hex')}-${safeName(b.fileName)}`;
    const upload = await store.prepareUpload(key, { contentType: b.contentType, size: b.size, localUrl: `/staff/products/${id}/digital-file/content?key=${encodeURIComponent(key)}` });
    return c.json({ key, upload });
  });
  /** Local driver only: the bytes of an upload. With the Supabase driver the browser sends the file to the bucket directly. */
  app.put('/staff/products/:id/digital-file/content', async c => {
    await needProducts(c);
    const id = Number(c.req.param('id')); await digitalProduct(id);
    const key = c.req.query('key') ?? '';
    if (!store?.save || !key.startsWith(`digital/${id}/`)) throw new FlowError('BAD_TRANSITION', 'Upload not allowed here');
    const len = Number(c.req.header('content-length') ?? 0);
    if (len > MAX_BYTES) throw new FlowError('BAD_TRANSITION', `The file is larger than ${MAX_BYTES / 1048576} MB`);
    const n = await store.save(key, c.req.raw.body);
    return c.json({ ok: true, size: n });
  });
  app.post('/staff/products/:id/digital-file/commit', async c => {
    const who = await needProducts(c);
    if (!store) throw new FlowError('BAD_TRANSITION', 'File storage is not set up on this server');
    const id = Number(c.req.param('id')); const p = await digitalProduct(id);
    const b = z.object({ key: z.string().min(1).max(300), fileName: z.string().min(1).max(200) }).parse(await c.req.json());
    if (!b.key.startsWith(`digital/${id}/`) || b.key.includes('..')) throw new FlowError('BAD_TRANSITION', 'Unknown file');
    const info = await store.info(b.key);
    if (!info || info.size < 1) throw new FlowError('NOT_FOUND', 'The upload did not arrive. Try again.');
    const next = { ...(p.digital ?? {}), storageKey: b.key, fileName: safeName(b.fileName), size: info.size };
    await pool.query('UPDATE products SET digital = $2 WHERE id = $1', [id, JSON.stringify(next)]);
    if (p.digital?.storageKey && p.digital.storageKey !== b.key) await store.remove(p.digital.storageKey);   // the replaced file is deleted; links already sold now serve the new file
    const released = await withTx(pool, db => releaseDownloads(db, { kind: 'staff', id: who.id, role: who.role }, id));
    if (released) { await flushMail(); await flushPhones(); }
    return c.json({ ok: true, fileName: next.fileName, size: info.size, released });
  });
  app.post('/staff/products/:id/digital-settings', async c => {
    await needProducts(c);
    const id = Number(c.req.param('id')); const p = await digitalProduct(id);
    const b = z.object({ downloadLimit: z.number().int().min(1).max(50), expiryDays: z.number().int().min(1).max(365) }).parse(await c.req.json());
    await pool.query('UPDATE products SET digital = $2 WHERE id = $1', [id, JSON.stringify({ ...(p.digital ?? {}), ...b })]);
    return c.json({ ok: true });
  });

  // ───────────── customer artwork: upload to the order, kept for a limited time ─────────────
  // ───────────── Prime Designer: the online editor's routes (ported from the WordPress plugin) ─────────────
  registerDesigner(app, {
    pool, store: ofStore ?? null, settings: config.settings, siteUrl: config.payments?.publicUrl ?? config.marketing?.siteUrl ?? 'https://primekw.net', limited,
    isStaff: async c => { try { await requireStaff(c); return true; } catch { return false; } },
  });
  const retention = config.fileRetentionDays ?? 90;
  const itemForUpload = async (c: Context, number: string, itemId: number) => {
    const { o } = await orderFor(c, number, true);
    if (!ofStore) throw new FlowError('BAD_TRANSITION', 'File upload is not set up on this server');
    if (!UPLOAD_STAGES.includes(o.stage)) throw new FlowError('BAD_TRANSITION', 'Printing has started, so files can no longer be added here. Contact us.');
    const item = (await pool.query<{ id: number; kind: string | null; n: number }>(
      `SELECT i.id, p.kind::text AS kind, (SELECT count(*)::int FROM order_files f WHERE f.order_item_id = i.id AND f.purged_at IS NULL AND f.kind = 'artwork') AS n FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1 AND i.order_id = $2`, [itemId, o.id])).rows[0];
    if (!item) throw new FlowError('NOT_FOUND', 'Item not found');
    if (item.kind === 'digital') throw new FlowError('BAD_TRANSITION', 'Downloads need no artwork');
    return { o, item, store: ofStore };
  };
  /** An approved Prime Designer design goes on its order line: its print file becomes the line's artwork, like an upload. */
  app.post('/orders/:number/items/:itemId/design', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    const itemId = Number(c.req.param('itemId'));
    const { o, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    const b = z.object({ designId: z.number().int().positive(), session: z.string().regex(/^[A-Za-z0-9-]{16,64}$/) }).strict().parse(await c.req.json());
    const d = (await pool.query<{ session_token: string; status: string; print_key: string | null; template: string; product_id: number | null; item_product: number | null }>(
      'SELECT d.session_token, d.status, d.print_key, d.template, d.product_id, i.product_id AS item_product FROM designs d, order_items i WHERE d.id = $1 AND i.id = $2', [b.designId, itemId])).rows[0];
    if (!d || d.session_token.length !== b.session.length || !timingSafeEqual(Buffer.from(d.session_token), Buffer.from(b.session))) throw new FlowError('NOT_FOUND', 'Design not found');
    if (d.status !== 'ready' || !d.print_key) throw new FlowError('BAD_TRANSITION', 'The design is not approved yet');
    if (d.product_id && d.item_product && Number(d.product_id) !== Number(d.item_product)) throw new FlowError('BAD_TRANSITION', 'This design belongs to another product');
    const key = await ownCopy(st, d.print_key, o.id, itemId);
    if (!key) return c.json({ ok: true, keptDays: retention });
    const r = await recordUpload(o, itemId, key, `design-${b.designId}-print.${d.template === 'uvdtf' ? 'tif' : 'pdf'}`, st);
    await pool.query("UPDATE order_items SET artwork_kind = 'designer' WHERE id = $1", [itemId]);
    return c.json(r);
  });
  app.post('/orders/:number/items/:itemId/files/prepare', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    const itemId = Number(c.req.param('itemId'));
    const { o, item, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    if (item.n >= MAX_FILES_PER_ITEM) throw new FlowError('BAD_TRANSITION', `You can add up to ${MAX_FILES_PER_ITEM} files to one item`);
    const b = z.object({ fileName: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('application/octet-stream') }).parse(await c.req.json());
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (!ARTWORK_EXT.includes(ext)) throw new FlowError('BAD_TRANSITION', `.${ext} files are not accepted. Send: ${ARTWORK_EXT.join(', ')}`);
    if (b.size > MAX_BYTES) throw new FlowError('BAD_TRANSITION', `The file is larger than ${MAX_BYTES / 1048576} MB`);
    const key = `orders/${o.id}/${itemId}/${randomBytes(6).toString('hex')}-${safeName(b.fileName)}`;
    const tokenQ = c.req.query('token') ? `&token=${encodeURIComponent(c.req.query('token')!)}` : '';
    const upload = await st.prepareUpload(key, { contentType: b.contentType, size: b.size, localUrl: `/orders/${o.number}/items/${itemId}/files/content?key=${encodeURIComponent(key)}${tokenQ}` });
    return c.json({ key, upload });
  });
  app.put('/orders/:number/items/:itemId/files/content', async c => {
    const itemId = Number(c.req.param('itemId'));
    const { o, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    const key = c.req.query('key') ?? '';
    if (!st.save || !key.startsWith(`orders/${o.id}/${itemId}/`) || key.includes('..')) throw new FlowError('BAD_TRANSITION', 'Upload not allowed here');
    if (Number(c.req.header('content-length') ?? 0) > MAX_BYTES) throw new FlowError('BAD_TRANSITION', `The file is larger than ${MAX_BYTES / 1048576} MB`);
    return c.json({ ok: true, size: await st.save(key, c.req.raw.body) });
  });
  /** The customer's file is too large to upload: the item waits for it by email or WhatsApp, and staff see a note on the order. */
  app.post('/orders/:number/items/:itemId/send-later', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    const { o } = await orderFor(c, c.req.param('number'), true);
    const b = z.object({ fileName: z.string().trim().min(1).max(200), sizeMb: z.number().nonnegative().max(10_000_000) }).parse(await c.req.json());
    const it = (await pool.query<{ id: number; product_name_en: string }>("UPDATE order_items SET artwork_kind = 'later' WHERE id = $1 AND order_id = $2 RETURNING id, product_name_en", [Number(c.req.param('itemId')), o.id])).rows[0];
    if (!it) throw new FlowError('NOT_FOUND', 'Item not found');
    await pool.query("INSERT INTO order_events (order_id, kind, note) VALUES ($1, 'note', $2)",
      [o.id, `${it.product_name_en}: the design file ${safeName(b.fileName)} (${Math.round(b.sizeMb)} MB) is too large to upload. The customer will send it by email or WhatsApp.`]);
    return c.json({ ok: true });
  });
  app.post('/orders/:number/items/:itemId/files/commit', async c => {
    const itemId = Number(c.req.param('itemId'));
    const { o, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    const b = z.object({ key: z.string().min(1).max(300), fileName: z.string().min(1).max(200) }).parse(await c.req.json());
    if (!b.key.startsWith(`orders/${o.id}/${itemId}/`) || b.key.includes('..')) throw new FlowError('BAD_TRANSITION', 'Unknown file');
    return c.json(await recordUpload(o, itemId, b.key, b.fileName, st));
  });
  /** One file's own print files (UV DTF, POP box), or its line's (tags, cups, boxes), which need every file of the line: with `settle`, only the last file to arrive makes those. */
  const makePrints = async (st: FileStore, itemId: number, fileId: number, settle = false) => {
    if ((await prepareUvFile(pool, st, fileId)).status !== 'skipped') return;
    if ((await preparePopFiles(pool, st, fileId)).status !== 'skipped') return;
    if (settle) {
      await new Promise(r => setTimeout(r, 1200));
      if ((await pool.query("SELECT 1 FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL AND id > $2", [itemId, fileId])).rowCount) return;
    }
    for (const make of [prepareCardFiles, preparePaperCupFiles, prepareBoxFiles, prepareStandFiles, prepareCalFiles, prepareStickerFiles, prepareCupFiles]) if ((await make(pool, st, itemId)).status !== 'skipped') return;
  };
  /** A paid order whose print files were never made (the work after an answer was cut short): made now. Products without print files are skipped quickly. */
  const missingPrints = async (orderId: number) => {
    if (ofStore) await prepareNameFiles(pool, ofStore, orderId, retention);   // our own design with the customer's name: no file to wait for
    if (!ofStore || !config.background) return;
    try {
      const rows = (await pool.query<{ item: number; file: number }>(`SELECT i.id AS item, max(f.id) AS file FROM order_items i JOIN order_files f ON f.order_item_id = i.id AND f.kind = 'artwork' AND f.purged_at IS NULL
        WHERE i.order_id = $1 AND NOT EXISTS (SELECT 1 FROM order_files g WHERE g.order_item_id = i.id AND g.kind <> 'artwork') GROUP BY i.id`, [orderId])).rows;
      for (const r of rows) await makePrints(ofStore, Number(r.item), Number(r.file));
    } catch (e) { console.error('print files check failed', orderId, e instanceof Error ? e.message : e); }
  };
  /**
   * The key to record a file under. A customer who came back from the payment page and orders again from the same cart sends the same files:
   * the new order gets its own copy (the caller has already proved the file is theirs). Null: this line has the file already.
   */
  const ownCopy = async (st: FileStore, key: string, orderId: number, itemId: number) => {
    const used = (await pool.query<{ order_item_id: number }>('SELECT order_item_id FROM order_files WHERE storage_key = $1', [key])).rows[0];
    if (!used) return key;
    if (Number(used.order_item_id) === itemId) return null;
    const copy = `orders/${orderId}/${itemId}/cart-${key.split('/').pop()}`;
    if (!(await st.info(copy)) && !(await st.copy(key, copy))) throw new FlowError('NOT_FOUND', 'The design file is no longer kept. Please send it again.');
    return copy;
  };
  /** Records an uploaded file on an order item and makes the print files (UV DTF, POP box). Shared by the order page and checkout. */
  const recordUpload = async (o: { id: number }, itemId: number, key: string, fileName: string, st: FileStore, side?: 'front' | 'back' | 'sides' | 'base' | 'top', design?: number) => {
    const info = await st.info(key);
    if (!info || info.size < 1) throw new FlowError('NOT_FOUND', 'The upload did not arrive. Try again.');
    const b = { key, fileName };
    let fileId: number | null = null;
    await withTx(pool, async db => {
      const days = Math.max(1, Math.floor(retention));
      fileId = (await db.query<{ id: number }>(`INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, expires_at, meta) VALUES ($1,$2,$3,$4,$5, now() + make_interval(days => $6), $7) ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes RETURNING id`, [itemId, b.key, safeName(b.fileName), null, info.size, days, side ? JSON.stringify({ side, ...(design && design > 1 ? { design } : {}) }) : null])).rows[0]?.id ?? null;
      await db.query("UPDATE order_items SET artwork_kind = 'uploaded' WHERE id = $1", [itemId]);
      await db.query("INSERT INTO order_events (order_id, actor_customer, kind, note) VALUES ($1, NULL, 'file_uploaded', $2)", [o.id, safeName(b.fileName)]);
    });
    // The print files (UV TIFF, POP box, tags, cups, boxes) take from a second to twenty: they are made after the answer, so checkout goes straight to payment.
    if (fileId) {
      const id = fileId;
      await later(async () => {
        const work = makePrints(st, itemId, id, !!config.background); let timer: NodeJS.Timeout | undefined;
        if (config.background) return work;
        await Promise.race([work, new Promise(r => { timer = setTimeout(r, 20_000); })]); clearTimeout(timer);
      });
    }
    return { ok: true, keptDays: retention };
  };
  // ───────────── uploading while shopping: the file goes up as soon as it is chosen, the order attaches it later ─────────────
  const uploadToken = (key: string) => createHmac('sha256', config.codePepper).update(`upload:${key}`).digest('base64url');
  const tokenOk = (key: string, token: string) => { const a = Buffer.from(uploadToken(key)), b = Buffer.from(token); return a.length === b.length && timingSafeEqual(a, b); };
  app.post('/uploads/prepare', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    if (!ofStore) throw new FlowError('BAD_TRANSITION', 'File upload is not set up on this server');
    const b = z.object({ fileName: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('application/octet-stream') }).parse(await c.req.json());
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (!ARTWORK_EXT.includes(ext)) throw new FlowError('BAD_TRANSITION', `.${ext} files are not accepted. Send: ${ARTWORK_EXT.join(', ')}`);
    if (b.size > MAX_BYTES) throw new FlowError('BAD_TRANSITION', `The file is larger than ${Math.round(MAX_BYTES / 1073741824)} GB`);
    const key = `${INCOMING}${new Date().toISOString().slice(0, 10).replace(/-/g, '')}/${randomBytes(12).toString('hex')}-${safeName(b.fileName)}`;
    const token = uploadToken(key);
    const upload = await ofStore.prepareUpload(key, { contentType: b.contentType, size: b.size, localUrl: `/uploads/content?key=${encodeURIComponent(key)}&token=${token}` });
    return c.json({ key, token, upload });
  });
  app.put('/uploads/content', async c => {   // local driver only (development and tests)
    const key = c.req.query('key') ?? '', token = c.req.query('token') ?? '';
    if (!ofStore?.save || !key.startsWith(INCOMING) || key.includes('..') || !tokenOk(key, token)) throw new FlowError('BAD_TRANSITION', 'Upload not allowed here');
    if (Number(c.req.header('content-length') ?? 0) > MAX_BYTES) throw new FlowError('BAD_TRANSITION', 'The file is too large');
    return c.json({ ok: true, size: await ofStore.save(key, c.req.raw.body) });
  });
  app.post('/orders/:number/items/:itemId/files/attach', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    const itemId = Number(c.req.param('itemId'));
    const { o, item, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    if (item.n >= MAX_FILES_PER_ITEM) throw new FlowError('BAD_TRANSITION', `You can add up to ${MAX_FILES_PER_ITEM} files to one item`);
    const b = z.object({ key: z.string().min(1).max(300), token: z.string().min(10).max(100), fileName: z.string().min(1).max(200), side: z.enum(['front', 'back', 'sides', 'base', 'top']).optional(), design: z.number().int().min(1).max(Math.max(CUP_MAX_DESIGNS, CAL_MONTHS)).optional() }).parse(await c.req.json());
    if (!b.key.startsWith(INCOMING) || b.key.includes('..') || !tokenOk(b.key, b.token)) throw new FlowError('FORBIDDEN', 'Unknown file');
    const key = await ownCopy(st, b.key, o.id, itemId);
    return c.json(key ? await recordUpload(o, itemId, key, b.fileName, st, b.side, b.design) : { ok: true, keptDays: retention });
  });
  /** Tags and bookmarks: a picture of an uploaded PDF, AI or TIFF for the preview on the product page, drawn by the same code as the print file. Nothing is stored. */
  app.post('/uploads/card-preview', async c => {
    if (limited(c, 'cardpreview', 40)) return tooMany(c);
    if (!ofStore) throw new FlowError('BAD_TRANSITION', 'File upload is not set up on this server');
    const b = z.object({ key: z.string().min(1).max(300), token: z.string().min(10).max(100), page: z.number().int().min(1).max(50).optional(), cup: z.boolean().optional(), sheet: z.enum(['A4', 'A5', 'A6']).optional() }).strict().parse(await c.req.json());
    if (!b.key.startsWith(INCOMING) || b.key.includes('..') || !tokenOk(b.key, b.token)) throw new FlowError('FORBIDDEN', 'Unknown file');
    const raw = await ofStore.read(b.key, 60 * 1024 * 1024);
    if (!raw) throw new FlowError('NOT_FOUND', 'The file is missing or larger than 60 MB');
    try { return c.json(b.sheet ? await stickerPreview(raw, b.key, b.sheet) : b.cup ? await cupPreview(raw, b.key) : await cardPreview(raw, b.key, b.page)); }
    catch (e) { if (e instanceof CardError || e instanceof PdfError || e instanceof UvTiffError) throw new FlowError('BAD_TRANSITION', e.message); throw e; }
  });
  /** Order again: the design files of an earlier order item are copied to this one (each order keeps its own copy, so deleting the old ones changes nothing here). */
  app.post('/orders/:number/items/:itemId/files/reuse', async c => {
    if (limited(c, 'upload', 90)) return tooMany(c);
    const itemId = Number(c.req.param('itemId'));
    const { o, item, store: st } = await itemForUpload(c, c.req.param('number'), itemId);
    const b = z.object({ item: z.number().int().positive(), pass: z.string().min(10).max(100) }).strict().parse(await c.req.json());
    if (!checkReusePass(config.codePepper, b.item, b.pass)) throw new FlowError('FORBIDDEN', 'Unknown file');
    const files = (await pool.query<{ id: number; storage_key: string; original_name: string; meta: { side?: 'front' | 'back' | 'sides' | 'base' | 'top'; design?: number } | null }>(
      "SELECT id, storage_key, original_name, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id LIMIT $2", [b.item, MAX_FILES_PER_ITEM - item.n])).rows;
    let copied = 0;
    for (const f of files) {
      const key = `orders/${o.id}/${itemId}/again${f.id}-${safeName(f.original_name)}`;   // the same key every time, so a repeated request adds nothing twice
      if ((await st.info(key)) || (await st.copy(f.storage_key, key))) { await recordUpload(o, itemId, key, f.original_name, st, f.meta?.side, f.meta?.design); copied++; }
    }
    if (!copied) throw new FlowError('NOT_FOUND', 'The earlier design file is no longer kept. Please send it again.');
    return c.json({ ok: true, copied });
  });
  // staff: download any file of an order, and (re)make the UV print file from an artwork
  const staffFile = async (c: Context) => {
    await requireStaff(c);
    if (!ofStore) throw new FlowError('BAD_TRANSITION', 'File storage is not set up on this server');
    const f = (await pool.query<{ id: number; storage_key: string; original_name: string; purged: boolean }>(
      'SELECT f.id, f.storage_key, f.original_name, (f.purged_at IS NOT NULL) AS purged FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE f.id = $1 AND i.order_id = $2', [Number(c.req.param('fileId')), Number(c.req.param('id'))])).rows[0];
    if (!f) throw new FlowError('NOT_FOUND', 'File not found');
    return { f, store: ofStore };
  };
  app.get('/staff/orders/:id/files/:fileId/download', async c => {
    const { f, store: st } = await staffFile(c);
    if (f.purged) throw new FlowError('NOT_FOUND', 'This file was deleted after its keeping time');
    const out = await st.serve(f.storage_key, f.original_name);
    if (!out) throw new FlowError('NOT_FOUND', 'The file is missing from storage');
    return out;
  });
  /** A small preview of a customer's file (a picture, or page 1 of a PDF / PDF-compatible .ai) for the job ticket. Made on request, never stored. */
  app.get('/staff/orders/:id/files/:fileId/thumb', async c => {
    const { f, store: st } = await staffFile(c);
    if (limited(c, 'thumb', 120)) return tooMany(c);
    if (f.purged) throw new FlowError('NOT_FOUND', 'This file was deleted after its keeping time');
    return fileThumb(st, f.storage_key);
  });
  /** The job page link for an order: sent to the production team by WhatsApp. Staff only. */
  app.post('/staff/orders/:id/job-link', async c => {
    await requireStaff(c);
    const id = Number(c.req.param('id'));
    if (!(await pool.query('SELECT 1 FROM orders WHERE id = $1', [id])).rowCount) throw new FlowError('NOT_FOUND', 'Order not found');
    if (!config.codePepper) throw new FlowError('BAD_TRANSITION', 'Job links need the server secret (CODE_PEPPER)');
    return c.json({ path: jobLink(config.codePepper, id), days: JOB_LINK_DAYS });
  });
  // The job page itself and its files: no sign-in, the signed link is the key. No customer details on it.
  const jobOk = (c: Context) => { const id = Number(c.req.param('id')), exp = Number(c.req.param('exp')); return checkJobLink(config.codePepper ?? '', id, exp, c.req.param('sig') ?? '') ? id : null; };
  const jobHeaders = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' };
  app.get('/job/:id/:exp/:sig', async c => {
    if (limited(c, 'job', 120)) return tooMany(c);
    const id = jobOk(c);
    if (id == null) return c.html('<!doctype html><meta name="viewport" content="width=device-width"><p style="font:16px sans-serif;padding:24px">This job link has expired or is not valid. Ask for a new one. · انتهت صلاحية الرابط، اطلب رابطاً جديداً.</p>', 403);
    const html = await jobPageHtml(pool, id, `/job/${id}/${c.req.param('exp')}/${c.req.param('sig')}`);
    if (!html) return c.notFound();
    return c.html(html, 200, jobHeaders);
  });
  const jobFile = async (c: Context) => {
    const id = jobOk(c);
    if (id == null || !ofStore) return null;
    const f = (await pool.query<{ storage_key: string; original_name: string }>('SELECT f.storage_key, f.original_name FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE f.id = $1 AND i.order_id = $2 AND f.purged_at IS NULL', [Number(c.req.param('fileId')), id])).rows[0];
    return f ?? null;
  };
  app.get('/job/:id/:exp/:sig/file/:fileId', async c => {
    if (limited(c, 'job-file', 120)) return tooMany(c);
    const f = await jobFile(c);
    if (!f) return c.json({ error: 'NOT_FOUND', message: 'This file is not available' }, 404);
    const out = await ofStore!.serve(f.storage_key, f.original_name);
    return out ?? c.json({ error: 'NOT_FOUND', message: 'The file is missing from storage' }, 404);
  });
  app.get('/job/:id/:exp/:sig/thumb/:fileId', async c => {
    if (limited(c, 'thumb', 120)) return tooMany(c);
    const f = await jobFile(c);
    if (!f) return c.json({ error: 'NOT_FOUND', message: 'This file is not available' }, 404);
    return fileThumb(ofStore!, f.storage_key);
  });
  /** The same download through the signed link from the staff order page: no cookie needed (Home Screen app, Safari hand-off). */
  app.get('/staff/files/:fileId/:exp/:sig/:name', async c => {
    if (limited(c, 'staff-file', 120)) return tooMany(c);
    const fileId = Number(c.req.param('fileId')), exp = Number(c.req.param('exp'));
    if (!ofStore || !checkStaffFileLink(config.codePepper, fileId, exp, c.req.param('sig'))) return c.json({ error: 'EXPIRED', message: 'This download link has expired. Open the order again to get a fresh one.' }, 403);
    const f = (await pool.query<{ storage_key: string; original_name: string }>('SELECT storage_key, original_name FROM order_files WHERE id = $1 AND purged_at IS NULL', [fileId])).rows[0];
    if (!f) throw new FlowError('NOT_FOUND', 'This file was deleted after its keeping time');
    const out = await ofStore.serve(f.storage_key, f.original_name);
    if (!out) throw new FlowError('NOT_FOUND', 'The file is missing from storage');
    return out;
  });
  app.post('/staff/orders/:id/files/:fileId/uv-tiff', async c => {
    const { f, store: st } = await staffFile(c);
    if (limited(c, 'uv', 20)) return tooMany(c);
    return c.json(await prepareUvFile(pool, st, f.id));
  });
  // ───────────── order alerts on staff phones (Web Push) ─────────────
  app.get('/staff/push/key', async c => {
    await requireStaff(c);
    if (!config.settings) return c.json({ publicKey: null });
    return c.json({ publicKey: (await vapidKeys(config.settings)).publicKey });
  });
  const pushSub = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,30}$/) }) });
  app.post('/staff/push/subscribe', async c => {
    const { actor } = await requireStaff(c);
    if (limited(c, 'push', 20)) return tooMany(c);
    const b = pushSub.parse(await c.req.json());
    if (!validPushEndpoint(b.endpoint)) throw new FlowError('BAD_TRANSITION', 'This browser\'s push service is not supported');
    if (Number((await pool.query('SELECT count(*) AS n FROM staff_push_subscriptions WHERE staff_id = $1', [actor.id])).rows[0].n) >= 10)
      await pool.query('DELETE FROM staff_push_subscriptions WHERE id IN (SELECT id FROM staff_push_subscriptions WHERE staff_id = $1 ORDER BY coalesce(last_ok_at, created_at) LIMIT 1)', [actor.id]);
    await pool.query(`INSERT INTO staff_push_subscriptions (staff_id, endpoint, p256dh, auth, user_agent) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (endpoint) DO UPDATE SET staff_id = EXCLUDED.staff_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
      [actor.id, b.endpoint, b.keys.p256dh, b.keys.auth, c.req.header('user-agent')?.slice(0, 300) ?? null]);
    return c.json({ ok: true });
  });
  app.post('/staff/push/unsubscribe', async c => {
    const { actor } = await requireStaff(c);
    const b = z.object({ endpoint: z.string().max(1000) }).parse(await c.req.json());
    await pool.query('DELETE FROM staff_push_subscriptions WHERE endpoint = $1 AND staff_id = $2', [b.endpoint, actor.id]);
    return c.json({ ok: true });
  });
  app.post('/staff/push/test', async c => {
    const { actor, name } = await requireStaff(c);
    if (limited(c, 'pushtest', 5)) return tooMany(c);
    const d = pushDeps(); if (!d) return c.json({ sent: 0 });
    return c.json(await pushToStaff(d, () => ({ title: 'Order alerts are on', body: `${name}, new paid orders will show here.`, url: './#/orders', tag: 'test' }), actor.id));
  });
  app.post('/staff/orders/:id/files/:fileId/card', async c => {
    const { f, store: st } = await staffFile(c);
    if (limited(c, 'card', 20)) return tooMany(c);
    const item = (await pool.query<{ order_item_id: number }>('SELECT order_item_id FROM order_files WHERE id = $1', [f.id])).rows[0].order_item_id, r = await prepareCardFiles(pool, st, item);
    if (r.status !== 'skipped') return c.json(r);
    const sticker = await prepareStickerFiles(pool, st, item); if (sticker.status !== 'skipped') return c.json(sticker);
    let w: { status: string } = await preparePaperCupFiles(pool, st, item); if (w.status === 'skipped') w = await prepareBoxFiles(pool, st, item); if (w.status === 'skipped') w = await prepareStandFiles(pool, st, item); if (w.status === 'skipped') { const cal = await prepareCalFiles(pool, st, item); if (cal.status !== 'skipped' || cal.reason !== 'Not a photo calendar') w = cal.status === 'skipped' ? { ...cal, status: 'failed' } : cal; }
    return c.json(w.status === 'skipped' ? await prepareCupFiles(pool, st, item) : w);
  });
  app.post('/staff/orders/:id/files/:fileId/pop-box', async c => {
    const { f, store: st } = await staffFile(c);
    if (limited(c, 'pop', 20)) return tooMany(c);
    const b = z.object({ window: z.enum(['auto', 'traced', 'plain']).default('auto') }).parse(await c.req.json().catch(() => ({})));
    return c.json(await preparePopFiles(pool, st, f.id, b.window));
  });
  /** Called daily by the scheduler (Vercel Cron sends the secret as a bearer token). Deletes expired artwork of finished orders. */
  /** Daily safety net: sends any queued email that an earlier attempt missed. */
  app.get('/internal/send-notifications', async c => {
    if (!config.cronSecret || c.req.header('authorization') !== `Bearer ${config.cronSecret}`) return c.json({ error: 'UNAUTHENTICATED', message: 'Not allowed' }, 401);
    const orders = (await config.mail?.flush()) ?? { sent: 0, failed: 0 };
    const push = config.settings ? await flushPush(pool, config.settings).catch(e => ({ error: String(e).slice(0, 200) })) : null;
    const announcements = [];
    for (const a of (await pool.query<{ slug: string }>('SELECT slug FROM announcements WHERE released ORDER BY id')).rows) announcements.push(await loadAnn(a.slug).then(() => sendAnnouncementBatch(announceDeps(a.slug), a.slug)).catch(e => ({ slug: a.slug, error: String(e).slice(0, 200) })));
    return c.json({ orders, push, announcements });
  });
  app.get('/internal/purge-files', async c => {
    if (!config.cronSecret || c.req.header('authorization') !== `Bearer ${config.cronSecret}`) return c.json({ error: 'UNAUTHENTICATED', message: 'Not allowed' }, 401);
    const oldCarts = (await pool.query("DELETE FROM carts WHERE updated_at < now() - interval '30 days'").catch(() => ({ rowCount: 0 }))).rowCount ?? 0;
    if (!ofStore) return c.json({ removed: 0, oldCarts });
    const expired = await purgeExpiredFiles(pool, ofStore);
    const abandoned = await purgeAbandonedUploads(pool, ofStore).catch(() => ({ removed: 0 }));
    const orphans = await purgeOrphanOrderFiles(pool, ofStore).catch(() => ({ removed: 0 }));
    const oldViews = await purgeOldViews(pool).catch(() => 0);
    return c.json({ removed: expired.removed, abandonedUploads: abandoned.removed, deletedOrders: orphans.removed, oldViews, oldCarts });
  });

  // ───────────── deleting (owner only): products, orders, customer data ─────────────
  const needOwner = async (c: Context, perm: Parameters<typeof can>[1]) => { const { actor } = await requireStaff(c); if (!can(actor.role, perm)) throw new FlowError('FORBIDDEN', 'Only the owner can delete'); return actor; };
  const auditDelete = (staffId: number, entity: string, id: string, after: unknown) => pool.query('INSERT INTO audit_log (staff_id, action, entity, entity_id, after) VALUES ($1,$2,$3,$4,$5)', [staffId, `${entity}.delete`, entity, id, JSON.stringify(after)]);
  app.post('/staff/products/delete', async c => {
    const actor = await needOwner(c, 'products.edit');
    if (limited(c, 'delete', 30)) return tooMany(c);
    const b = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) }).strict().parse(await c.req.json());
    const r = await deleteProducts(pool, b.ids, { photos: config.photoStore, productFiles: store });
    await auditDelete(actor.id, 'product', b.ids.slice(0, 20).join(','), { count: r.deleted });
    return c.json(r);
  });
  app.delete('/staff/orders/:id', async c => {
    const actor = await needOwner(c, 'orders.override');
    const id = Number(c.req.param('id'));
    if (config.payments && config.settings) {   // an unpaid order may have been paid without us hearing of it: ask first
      const chk = await checkPending(pool, config.settings, config.payments, { orderId: id, hours: 24 * 7 });
      if (chk.paid.length) { await purchased(id); throw new DeleteError('BLOCKED', 'This order was just confirmed as paid by the payment company, so it was not deleted.'); }
      if (chk.unreachable) throw new DeleteError('BLOCKED', 'The payment company did not answer, so we could not check that this order is unpaid. Try again in a minute.');
    }
    const r = await deleteOrder(pool, id, { testMode: !!config.testMode, orderFiles: ofStore });
    await auditDelete(actor.id, 'order', r.number, { number: r.number });
    return c.json({ ok: true });
  });
  app.post('/staff/customers/erase', async c => {
    const actor = await needOwner(c, 'customers');
    if (limited(c, 'delete', 30)) return tooMany(c);
    const b = z.object({ email }).strict().parse(await c.req.json());
    await forgetApple(b.email);
    const r = await eraseCustomer(pool, b.email, { orderFiles: ofStore });
    await auditDelete(actor.id, 'customer', 'erased', r);   // the email itself is not kept
    return c.json(r);
  });

  // ───────────── integrations: keys entered by the owner (never returned to the browser) ─────────────
  const needSettings = async (c: Context) => {
    const { actor } = await requireStaff(c);
    if (!can(actor.role, 'settings')) throw new FlowError('FORBIDDEN', 'Only the owner manages integrations');
    if (!config.settings) throw new FlowError('NOT_FOUND', 'Integrations are not available on this server');
    return { actor, settings: config.settings };
  };
  app.get('/staff/integrations', async c => {
    const { settings } = await needSettings(c);
    const gw = config.payments;
    return c.json({
      integrations: await settings.view(),
      urls: gw ? { upaymentsWebhook: `${gw.apiUrl}/payments/upayments/webhook`, deemaWebhook: `${gw.apiUrl}/payments/deema/webhook` } : null,
      testMode: !!config.testMode,
    });
  });
  app.post('/staff/integrations/:provider', async c => {
    const { actor, settings } = await needSettings(c);
    if (limited(c, 'integrations', 30)) return tooMany(c);
    const id = c.req.param('provider');
    if (!providerDef(id)) throw new FlowError('NOT_FOUND', 'Unknown integration');
    const b = z.object({ values: z.record(z.string(), z.string().max(700)).default({}), clear: z.array(z.string().max(40)).max(10).default([]) }).strict().parse(await c.req.json());
    try { await settings.save(id, actor.id, b.values, b.clear); } catch (e) { return c.json({ error: 'BAD_VALUE', message: e instanceof Error ? e.message : 'Invalid value' }, 422); }
    return c.json({ ok: true, integrations: await settings.view() });
  });

  // ───────────── QuickBooks: connect once, then every paid order becomes a Sales Receipt ─────────────
  const qbRedirect = () => `${config.payments?.apiUrl ?? ''}/quickbooks/callback`;
  app.get('/staff/quickbooks/status', async c => {
    const { settings } = await needSettings(c);
    return c.json({ ...(await qbStatus({ pool, settings })), redirectUri: qbRedirect() });
  });
  app.post('/staff/quickbooks/connect', async c => {
    const { actor, settings } = await needSettings(c);
    if (limited(c, 'integrations', 30)) return tooMany(c);
    try { return c.json({ url: await authUrl(settings, qbRedirect(), makeState(config.codePepper, actor.id)) }); }
    catch (e) { return c.json({ error: 'NOT_READY', message: e instanceof Error ? e.message : 'Not ready' }, 422); }
  });
  /** Intuit sends the owner's browser back here. The signed state and the owner's own session must both match. */
  app.get('/quickbooks/callback', async c => {
    const home = `${config.payments?.publicUrl ?? ''}/admin/#/integrations`;
    try {
      const { actor, settings } = await needSettings(c);
      const code = c.req.query('code') ?? '', realm = c.req.query('realmId') ?? '', st = readState(config.codePepper, c.req.query('state') ?? '');
      if (c.req.query('error') || !code || !st || st !== actor.id) return c.redirect(home, 302);
      await finishConnect({ pool, settings }, qbRedirect(), code, realm);
      await audit(actor.id, 'integration.update', 'quickbooks', { connected: true });
      return c.redirect(home, 302);
    } catch (e) { console.error('quickbooks connect failed', e instanceof Error ? e.message : e); return c.redirect(home, 302); }
  });
  app.post('/staff/quickbooks/sync', async c => {
    const { settings } = await needSettings(c);
    if (limited(c, 'integrations', 30)) return tooMany(c);
    const b = z.object({ retryFailed: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
    return c.json(await qbRun({ pool, settings }, { limit: 10, retryFailed: b.retryFailed }));
  });
  app.post('/staff/quickbooks/disconnect', async c => {
    const { actor, settings } = await needSettings(c);
    await qbDisconnect({ pool, settings });
    await audit(actor.id, 'integration.update', 'quickbooks', { connected: false });
    return c.json({ ok: true });
  });
  /** Every 15 minutes: retries anything that did not reach QuickBooks. */
  app.get('/internal/quickbooks-sync', async c => {
    if (!config.cronSecret || c.req.header('authorization') !== `Bearer ${config.cronSecret}`) return c.json({ error: 'UNAUTHENTICATED', message: 'Not allowed' }, 401);
    const d = qbDeps(); if (!d) return c.json({ skipped: 'no_settings' });
    return c.json(await qbRun(d, { limit: 10 }));
  });

  // ───────────── Prime Flow: every paid order is pushed to the production board ─────────────
  app.get('/staff/primeflow/status', async c => { const { settings } = await needSettings(c); return c.json(await primeFlowStatus({ pool, settings })); });
  app.post('/staff/primeflow/sync', async c => {
    await needSettings(c);
    if (limited(c, 'integrations', 30)) return tooMany(c);
    const b = z.object({ retryFailed: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
    const d = pfDeps(); if (!d || !d.siteUrl) return c.json({ skipped: 'not_ready', queued: 0, sent: 0, failed: 0 });
    return c.json(await runPrimeFlow(d, { limit: 10, retryFailed: b.retryFailed }));
  });
  app.get('/internal/primeflow-sync', async c => {
    if (!config.cronSecret || c.req.header('authorization') !== `Bearer ${config.cronSecret}`) return c.json({ error: 'UNAUTHENTICATED', message: 'Not allowed' }, 401);
    const d = pfDeps(); if (!d || !d.siteUrl) return c.json({ skipped: 'no_settings' });
    return c.json(await runPrimeFlow(d, { limit: 10 }));
  });
  /** Prime Flow: "this job is ready". Signed with the shared secret; moves the order from In production to Completed (once) and tells the customer. */
  app.post('/pf/order-status', async c => {
    if (limited(c, 'pf-status', 120)) return tooMany(c);
    if (!config.settings) return c.json({ error: 'NOT_READY', message: 'Not set up' }, 503);
    const raw = await c.req.text();
    if (raw.length > 2000) return c.json({ error: 'BAD_NOTICE', message: 'Not a valid notice' }, 400);
    const n = await readStatusNotice(config.settings, raw, c.req.header('x-prime-flow-signature'));
    if ('error' in n) return c.json({ error: n.error, message: 'Not accepted' }, n.error === 'BAD_NOTICE' ? 400 : n.error === 'NOT_READY' ? 503 : 403);
    const r = await withTx(pool, db => completeFromPrimeFlow(db, n.number, n.status));
    if (!r) return c.json({ error: 'NOT_FOUND', message: 'No such order here' }, 404);   // for example an order from the old store
    await flushMail(); await flushPhones();
    return c.json(r);
  });
  /** A design file for Prime Flow: no sign-in, but only through a signed link that we put in the order we sent, and only for a limited time. */
  app.get('/pf/files/:fileId/:exp/:sig/:name', async c => {
    if (limited(c, 'pf-file', 120)) return tooMany(c);
    const fileId = Number(c.req.param('fileId')), exp = Number(c.req.param('exp'));
    if (!ofStore || !checkFileLink(config.codePepper, fileId, exp, c.req.param('sig'))) return c.text('Not found', 404);
    const f = (await pool.query<{ storage_key: string; original_name: string }>("SELECT storage_key, original_name FROM order_files WHERE id = $1 AND kind IN ('artwork', 'print_pdf', 'cut_file') AND purged_at IS NULL", [fileId])).rows[0];
    const out = f ? await ofStore.serve(f.storage_key, f.original_name) : null;
    return out ?? c.text('Not found', 404);
  });

  // ───────────── product photos: copy from the old site into our own storage (owner only) ─────────────
  const needPhotos = async (c: Context) => {
    const { actor } = await requireStaff(c);
    if (!can(actor.role, 'products.edit')) throw new FlowError('FORBIDDEN', 'Only the owner manages products');
    if (!config.photoStore) throw new FlowError('NOT_FOUND', 'Photo storage is not set up on this server');
    return config.photoStore;
  };
  app.get('/staff/photos', async c => c.json(await photoStatus(pool, await needPhotos(c))));
  app.post('/staff/photos/copy', async c => {
    const store = await needPhotos(c);
    if (limited(c, 'photos', 60)) return tooMany(c);
    const b = z.object({ limit: z.number().int().min(1).max(10).default(6) }).parse(await c.req.json().catch(() => ({})));
    return c.json(await copyPhotos(pool, store, b.limit));
  });

  /** "Test connection": a harmless question to the gateway, so a wrong key, secret or mode is named instead of failing at checkout. */
  app.post('/staff/integrations/:provider/test', async c => {
    const { settings } = await needSettings(c);
    if (limited(c, 'integrations', 30)) return tooMany(c);
    const id = c.req.param('provider');
    if (id === 'designer') return c.json({ mode: null, results: await designerHealth(settings) });
    if (id === 'apns') {
      // a made-up device: Apple answers BadDeviceToken when the key is right, InvalidProviderToken when it is not
      const cfg = await apnsConfig(settings);
      if (!cfg) return c.json({ mode: null, results: [{ name: 'Key', ok: false, message: 'Enter the Key ID, Team ID and the .p8 key first' }] });
      const [r] = await sendPush(cfg, ['0'.repeat(64)], { title: 'Test', body: 'Test' });
      const keyOk = deadToken(r) || r.ok;
      return c.json({ mode: cfg.production ? 'production' : 'sandbox', results: [{ name: 'Apple push', ok: keyOk, message: keyOk ? 'Apple accepted the key' : `Apple refused: ${r.reason ?? r.status}` }] });
    }
    if (id === 'applelogin') {
      const k = await appleKeys(settings);
      if (!k?.servicesId) return c.json({ mode: null, results: [{ name: 'Apple sign-in', ok: false, message: k ? 'Enter the Services ID first (it is not the same as the app ID)' : 'Save the key under "Apple push" first' }] });
      return c.json({ mode: null, results: [{ name: 'Apple sign-in', ...await testApple(k, appleBack(), appleFetch) }] });
    }
    if (!config.payments || (id !== 'upayments' && id !== 'deema')) throw new FlowError('NOT_FOUND', 'No test for this integration');
    const keys = await settings.values(id);
    const results = id === 'upayments' ? await testUpayments(config.payments.fetch, keys) : await testDeema(config.payments.fetch, keys);
    return c.json({ mode: keys.mode ?? null, results });
  });

  // ───────────── real payments (UPayments, Deema) ─────────────
  /** The customer pressed "Pay": we create the gateway's checkout and send back its address. */
  app.post('/orders/:number/pay', async c => {
    if (!config.payments || !config.settings) return c.json({ error: 'PAYMENTS_OFF', message: 'Online payment is not switched on yet' }, 503);
    if (limited(c, 'pay', 15)) return tooMany(c);
    const { o } = await orderFor(c, c.req.param('number'), true);
    const short = await stockShort(pool, o.id);
    if (short) return c.json({ error: 'OUT_OF_STOCK', message: leftMessage(short.left), field: String(short.productId) }, 409);
    try { return c.json(await startPayment(pool, config.settings, config.payments, o.id)); }
    catch (e) {
      if (e instanceof GatewayError) { console.error('payment start failed', e.gateway, e.status, e.message); return c.json({ error: 'GATEWAY', message: e.status ? 'The payment provider did not accept the request. Try again or choose another method.' : e.message }, 502); }
      throw e;
    }
  });
  /** The customer comes back from the gateway. We never believe the address bar: we ask the gateway, then send them to the storefront. */
  app.get('/payments/:gateway/return', async c => {
    const gateway = c.req.param('gateway');
    if (!config.payments || !config.settings || (gateway !== 'upayments' && gateway !== 'deema')) return c.text('Not found', 404);
    const number = c.req.query('order') ?? '', token = c.req.query('token') ?? '';
    const o = (await pool.query<{ id: number; access_token: string }>('SELECT id, access_token FROM orders WHERE number = $1', [number])).rows[0];
    const home = config.payments.publicUrl;
    if (!o || o.access_token !== token) return c.redirect(`${home}/#/`, 302);
    let result: 'paid' | 'failed' | 'pending' = 'pending';
    try {
      const ref = (await pool.query<{ gateway_ref: string | null }>("SELECT gateway_ref FROM payments WHERE order_id = $1 AND gateway = $2 ORDER BY id DESC LIMIT 1", [o.id, gateway])).rows[0]?.gateway_ref ?? undefined;
      result = (await confirmPayment(pool, config.settings, config.payments, gateway, { reference: ref, trackId: c.req.query('track_id') ?? undefined, orderNumber: number })).result;
      if (result === 'paid') await later(() => purchased(o.id));   // the customer sees "payment received" now; emails and alerts follow
    } catch (e) { console.error('payment return check failed', gateway, e instanceof Error ? e.message : e); }
    return c.redirect(`${home}/#/payment/${encodeURIComponent(number)}/${encodeURIComponent(token)}/${result}`, 302);
  });
  /** Server-to-server notice. It only tells us where to look; the gateway is asked before anything is marked paid. */
  app.post('/payments/:gateway/webhook', async c => {
    const gateway = c.req.param('gateway');
    if (!config.payments || !config.settings || (gateway !== 'upayments' && gateway !== 'deema')) return c.text('Not found', 404);
    if (limited(c, 'webhook', 120)) return tooMany(c);
    const body = readNotice(await c.req.text());
    if (!body) return c.json({ ok: true });
    const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
    try {
      const claim = gateway === 'upayments' ? { trackId: str(body.track_id) } : { reference: str(body.merchant_order_ref) ?? str(body.merchant_order_id) };
      const r = await confirmPayment(pool, config.settings, config.payments, gateway, claim);
      if (r.result === 'paid' && r.orderId) { const id = r.orderId; await later(() => purchased(id)); }
    } catch (e) { 
      console.error('payment webhook check failed', gateway, e instanceof Error ? e.message : e);
      const ref = str(body.requested_order_id), track = str(body.track_id);
      if (gateway === 'upayments' && ref && track) await rememberTrack(pool, ref, track).catch(() => false);   // it is not sent twice: the scheduled check asks again
      return c.json({ ok: false }, 500);
    }
    return c.json({ ok: true });
  });

  /** Every 10 minutes: finds customers who paid and closed the page before coming back to the store. */
  app.get('/internal/payments-check', async c => {
    if (!config.cronSecret || c.req.header('authorization') !== `Bearer ${config.cronSecret}`) return c.json({ error: 'UNAUTHENTICATED', message: 'Not allowed' }, 401);
    if (!config.payments || !config.settings) return c.json({ skipped: 'no_settings' });
    const r = await checkPending(pool, config.settings, config.payments);
    for (const id of r.paid) await purchased(id);
    await flushMail(); await flushPhones();   // and any message that an interrupted request left behind
    return c.json({ checked: r.checked, paid: r.paid.length, unreachable: r.unreachable });
  });

  // TEST SITE ONLY. Absent unless testMode is on, so a production build has no way to "pay" without the gateway.
  if (config.testMode) {
    app.post('/test/orders/:number/pay', async c => {
      const { o } = await orderFor(c, c.req.param('number'), true);
      await withTx(pool, db => simulatePaid(db, o.id));
      await purchased(o.id);
      return c.json({ ok: true });
    });
  }

  return app;
}
