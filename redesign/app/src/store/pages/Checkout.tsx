import { PolicyLink } from './Policies';
import { cleanEmail } from '../../shared/email';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, Building2, Check, CheckCircle2, FileDown, FileText, FlaskConical, Lock, MapPin, MessageCircle, PenTool, Store, Tag, Trash2, Truck, Mail, Plus } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { governorates, img, type Address, readyDesign, takesFile } from '../../shared/data';
import { go } from '../../shared/router';
import { plural } from '../../shared/plural';
import { qtyText } from '../qtyText';
import { stockError } from '../stockText';
import { A, Arrow, Deema, Empty } from '../ui';
import LocationPin, { type Pin } from '../LocationPin';
import { haptic, linkOrderToPhone } from '../nativeApp';
import { COUPONS, lineView, productById, useStore, type CartLine } from '../state';
import { ApiError, api, connected } from '../../shared/api';
import { track, trackingForOrder } from '../../shared/track';
import { DEEMA_MIN, forgetPublicConfig, paymentLink, payOnline, publicConfig, type PublicConfig } from '../../shared/config';
import { checkCoupon, toOrderLine, useDisplayTotals } from '../serverPricing';
import { markSendLater } from '../uploadArtwork';
import { getUpload, UploadBar, useUploads } from '../uploads';
import { designerSession } from '../designerHost';
import UvBackground, { needsBackground } from '../UvBackground';
import { SendLaterBox } from '../SendLater';


/* ============================== CART ============================== */
/** The server explains a refused code in English; the customer reads it in their language. */
function couponMsg(m: string, t: (en: string, ar: string) => string) {
  const min = /Spend at least ([\d.]+) KWD/.exec(m);
  if (min) return t(`Spend at least ${min[1]} KWD to use this code.`, `أضف منتجات بقيمة ${min[1]} د.ك على الأقل لاستخدام هذا الكود.`);
  if (/expired/i.test(m)) return t('This code has expired.', 'انتهت صلاحية هذا الكود.');
  if (/not active/i.test(m)) return t('This code is not active.', 'هذا الكود غير مفعّل.');
  if (/does not apply/i.test(m)) return t('This code does not apply to the items in your cart.', 'هذا الكود لا ينطبق على المنتجات في سلتك.');
  if (/not valid yet/i.test(m)) return t('This code is not valid yet.', 'هذا الكود لم يبدأ بعد.');
  if (/fully used/i.test(m)) return t('This code has been fully used.', 'انتهى عدد مرات استخدام هذا الكود.');
  if (/already used/i.test(m)) return t('You have already used this code.', 'سبق أن استخدمت هذا الكود.');
  if (/not valid/i.test(m)) return t('This code is not valid.', 'هذا الكود غير صحيح.');
  return t(m, 'تعذّر التحقق من الكود، حاول مرة أخرى.');
}

export function CartPage() {
  const { t, tx, lang } = useLang();
  const upload = useUploads();
  const money = useMoney();
  const { cart, remove, subtotal: localSub, coupon, setCoupon, testCode, setTestCode, discount: localDisc } = useStore();
  const { subtotal, discount, error: cartErr } = useDisplayTotals(cart, coupon, 'delivery', { subtotal: localSub, discount: localDisc, delivery: 0 });
  const [code, setCode] = useState(coupon ?? '');
  const [cErr, setCErr] = useState('');
  // A code saved from a link is checked against the server once the cart is open: expired, or already used by this customer, and it is dropped with the reason.
  useEffect(() => {
    if (!connected || !coupon || !cart.length) return;
    let live = true;
    void checkCoupon(coupon, cart).then(r => { if (live && r.err) { setCoupon(null); setCode(''); setCErr(couponMsg(r.err, t)); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupon, cart.length]);
  const apply = async () => {
    const c = code.trim().toUpperCase();
    if (!c) return;
    if (connected) { const r = await checkCoupon(c, cart); if (r.err) setCErr(couponMsg(r.err, t)); else if (r.test) { setTestCode(c); setCoupon(null); setCode(''); setCErr(''); } else { setCoupon(c); setCErr(''); } return; }
    if (COUPONS[c]) { setCoupon(c); setCErr(''); } else setCErr(t('That code is not valid or has expired.', 'الكود غير صالح أو منتهي الصلاحية.'));
  };
  if (!cart.length) return <div className="wrap page"><Empty title={t('Your cart is empty', 'سلتك فارغة')} body={t('Start with business cards or stickers. Prices update live as you choose.', 'ابدأ ببطاقات الأعمال أو الملصقات، والأسعار تتحدّث مباشرة مع اختياراتك.')} action={<A to="shop" className="btn primary">{t('Browse products', 'تصفّح المنتجات')}</A>} /></div>;
  const total = subtotal - discount, stop = stockError(cartErr, t, tx);
  return (
    <div className="wrap page">
      <div className="page-h"><h1>{t('Your cart', 'سلتك')}</h1><p className="muted"><span className="num">{plural(lang, cart.length, ['item', 'items'], { one: 'منتج واحد', two: 'منتجان', few: 'منتجات', many: 'منتجاً' })}</span></p></div>
      <div className="two-col">
        <div className="lines">
          <AnimatePresence initial={false}>
            {cart.map(l => {
              const p = productById(l.productId);
              const pr = lineView(l);
              return (
                <motion.article key={l.key} className="line" layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -40, height: 0, marginBottom: 0, padding: 0 }}>
                  <img src={img(p.images[0])} alt="" />
                  <div className="line-b">
                    <div className="line-top"><h3><A to={`product/${p.slug}`}>{tx(p.name)}</A></h3><b className="num">{money(pr.total)}</b></div>
                    <p className="muted small">{[...pr.spec.map(x => tx(x)), qtyText(lang, p, pr.qty)].filter(Boolean).join(' · ')}</p>
                    <div className="line-f">
                      {takesFile(p) && !readyDesign(p, l.sel as Record<string, string>) ? <span className={`art-chip ${l.artwork.kind}`}>{l.artwork.kind === 'upload' ? <><FileText size={14} />{l.custom?.api?.months ? t('12 pictures', '12 صورة') : l.artwork.more?.length ? t('Design 1: ', 'التصميم 1: ') : ''}{l.custom?.api?.months ? '' : l.artwork.file ?? t('File uploaded', 'تم رفع الملف')}</> : l.artwork.kind === 'designer' ? <><PenTool size={14} />{t('Designing online', 'تصميم أونلاين')}</> : <><MessageCircle size={14} />{t('File coming later', 'الملف لاحقاً')}</>}</span> : <span />}
                      {l.artwork.uploadId && <UploadBar id={l.artwork.uploadId} compact />}
                      {l.artwork.back && <><span className="art-chip upload"><FileText size={14} />{t('Back: ', 'الظهر: ')}<bdi>{l.artwork.back.file}</bdi></span><UploadBar id={l.artwork.back.uploadId} compact /></>}
                      {l.artwork.more?.map(m => l.custom?.api?.months ? (['uploading', 'failed', 'toobig'].includes(upload(m.uploadId)?.status ?? '') && <UploadBar key={m.uploadId} id={m.uploadId} compact />) : <Fragment key={`${m.design}${m.side}`}><span className="art-chip upload"><FileText size={14} />{t(`Design ${m.design}: `, `التصميم ${m.design}: `)}<bdi>{m.file}</bdi></span><UploadBar id={m.uploadId} compact /></Fragment>)}
                      {l.artwork.sides && <><span className="art-chip upload"><FileText size={14} />{t('Sides: ', 'الجوانب: ')}<bdi>{l.artwork.sides.file}</bdi></span><UploadBar id={l.artwork.sides.uploadId} compact /></>}
                      {l.artwork.base && <><span className="art-chip upload"><FileText size={14} />{t('Background: ', 'الخلفية: ')}<bdi>{l.artwork.base.file}</bdi></span><UploadBar id={l.artwork.base.uploadId} compact /></>}
                      <button type="button" className="linkbtn danger" onClick={() => remove(l.key)}><Trash2 size={15} />{t('Remove', 'حذف')}</button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        </div>
        <aside className="summary">
          <h3>{t('Order summary', 'ملخص الطلب')}</h3>
          <div className="coupon">
            <label className="field-in"><Tag size={16} /><input value={code} onChange={e => setCode(e.target.value)} placeholder={t('Coupon code', 'كود الخصم')} aria-label={t('Coupon code', 'كود الخصم')} aria-invalid={!!cErr} /></label>
            <button type="button" className="btn ghost" onClick={apply}>{t('Apply', 'تطبيق')}</button>
          </div>
          {cErr && <p className="field-err" role="alert"><AlertCircle size={15} />{cErr}</p>}
          {coupon && <p className="ok-note"><Check size={15} />{t(`${coupon} applied`, `تم تطبيق ${coupon}`)} <button type="button" className="linkbtn" onClick={() => { setCoupon(null); setCode(''); }}>{t('Remove', 'إزالة')}</button></p>}
          {testCode && <p className="test-note"><FlaskConical size={15} />{t('Test mode: this order skips payment.', 'وضع التجربة: هذا الطلب بدون دفع.')} <button type="button" className="linkbtn" onClick={() => setTestCode(null)}>{t('Turn off', 'إيقاف')}</button></p>}
          {!connected && <p className="muted xsmall">{t('Try PRIME10 for the demo.', 'جرّب PRIME10 في النموذج.')}</p>}
          <dl className="totals">
            <div><dt>{t('Subtotal', 'المجموع الفرعي')}</dt><dd className="num">{money(subtotal)}</dd></div>
            {discount > 0 && <div className="disc"><dt>{t('Discount', 'الخصم')}</dt><dd className="num">−{money(discount)}</dd></div>}
            <div><dt>{t('Delivery', 'التوصيل')}</dt><dd className="muted">{t('At checkout', 'عند الدفع')}</dd></div>
            <div className="grand"><dt>{t('Total', 'الإجمالي')}</dt><dd className="num">{money(total)}</dd></div>
          </dl>
          <Deema total={total} compact />
          {stop && <p className="field-err" role="alert"><AlertCircle size={15} />{stop}</p>}
          {stop ? <button type="button" className="btn primary block lg" disabled>{t('Checkout', 'إتمام الطلب')}<Arrow /></button> : <A to="checkout" className="btn primary block lg">{t('Checkout', 'إتمام الطلب')}<Arrow /></A>}
          <p className="muted xsmall center"><Lock size={12} /> {t('Secure payment by UPayments and Deema', 'دفع آمن عبر UPayments وديما')}</p>
        </aside>
      </div>
    </div>
  );
}

/* ============================== CHECKOUT ============================== */
type Form = {
  name: string; email: string; phone: string;
  gov: string; area: string; block: string; street: string; avenue: string; house: string; floor: string; apt: string; notes: string;
  pin?: Pin;
  remember: boolean; company: boolean; companyName: string; crn: string; pay: '' | 'upayments' | 'deema'; terms: boolean;
};
type Errors = Partial<Record<keyof Form, string>>;

function Field({ id, label, error, children, hint, optional }: { id: string; label: string; error?: string; children: React.ReactNode; hint?: string; optional?: boolean }) {
  const { t } = useLang();
  return (
    <div className={`field ${error ? 'has-err' : ''}`}>
      <label htmlFor={id}>{label}{optional && <span className="muted"> · {t('optional', 'اختياري')}</span>}</label>
      {children}
      {error ? <p className="field-err" id={`${id}-err`} role="alert"><AlertCircle size={14} />{error}</p> : hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

const newAttempt = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
const FORM_KEY = 'prime-checkout-form';
function keptForm(): { f: Partial<Form>; pickup: boolean } | null { try { return JSON.parse(sessionStorage.getItem(FORM_KEY) ?? 'null'); } catch { return null; } }

export function CheckoutPage() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const { cart, subtotal: localSub, discount: localDisc, coupon, testCode, user, addresses, saveAddress, setLastOrder, clear, setBackground, setPending, checkPending } = useStore();
  const attempt = useRef(newAttempt());
  const [kept] = useState(keptForm);   // what was typed before going to the payment page
  const saved = addresses.find(a => a.isDefault) ?? addresses[0];
  const [useSaved, setUseSaved] = useState<string>(saved ? saved.id : 'new');
  // saved addresses arrive from the account after the page opens: pick the default one unless the customer already chose
  const picked = useRef(false);
  useEffect(() => { if (!picked.current && saved && useSaved === 'new' && !f.block && !f.street) setUseSaved(saved.id); }, [saved?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [pickupChoice, setPickup] = useState(!!kept?.pickup);
  /** A cart of downloads only: no address, no delivery, nothing to collect. */
  const digitalOnly = cart.length > 0 && cart.every(l => productById(l.productId).kind === 'digital');
  const pickup = digitalOnly || pickupChoice;
  const [f, setF] = useState<Form>({
    name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '',
    gov: '', area: '', block: '', street: '', avenue: '', house: '', floor: '', apt: '', notes: '',
    remember: true, company: false, companyName: '', crn: '', pay: '', terms: false, ...kept?.f,
  });
  /** The pin fills the address. What the customer typed is never overwritten by itself: when it disagrees with the map, a button offers the map's address. */
  const [moreAddr, setMoreAddr] = useState(false);
  const [pinNote, setPinNote] = useState<'' | 'busy' | 'street' | 'ok' | 'near' | 'none'>('');
  type Found = Partial<Record<'gov' | 'area' | 'block' | 'street' | 'house', string>>;
  const auto = useRef<Found>({}), pinTimer = useRef(0), pinRun = useRef(0);
  const [fromMap, setFromMap] = useState<Found>({});
  useEffect(() => () => { window.clearTimeout(pinTimer.current); pinRun.current++; }, []);
  const fill = (found: Found) => {
    const before = auto.current; auto.current = found; setFromMap(found);
    setF(x => {
      const free = (k: keyof Found) => !x[k] || x[k] === before[k], n = { ...x };
      if (free('gov') && free('area') && found.gov) { n.gov = found.gov; n.area = found.area ?? ''; }
      for (const k of ['block', 'street', 'house'] as const) if (free(k)) n[k] = found[k] ?? '';
      return n;
    });
  };
  const pinned = (p: Pin | undefined) => {
    window.clearTimeout(pinTimer.current); setPinNote(''); const run = ++pinRun.current;
    if (!p) setFromMap({});
    if (!p || !connected) return;
    type Guess = { governorateId?: number; areaId?: number; block?: string; street?: string; house?: string };
    const ask = (more = '') => api.get<{ address: Guess }>(`/geo/reverse?lat=${p.lat}&lng=${p.lng}&lang=${lang}${more}`).then(r => r.address, () => ({} as Guess));
    pinTimer.current = window.setTimeout(async () => {
      setPinNote('busy');
      const a = await ask(); if (run !== pinRun.current) return;
      const g = governorates[(a.areaId ? Math.floor(a.areaId / 100) : a.governorateId ?? 0) - 1], area = a.areaId ? g?.areas[(a.areaId % 100) - 1] : undefined;
      const found: Found = { ...(g ? { gov: g.id } : {}), ...(area ? { area: area.en } : {}), ...(a.block ? { block: a.block } : {}), ...(a.street ? { street: a.street } : {}), ...(a.house ? { house: a.house } : {}) };
      fill(found);
      if (!g || a.street) { setPinNote(Object.keys(found).length ? 'ok' : 'none'); return; }
      setPinNote('street');   // this road has no name on the map: look for the nearest one that has
      const near = await ask('&near=street'); if (run !== pinRun.current) return;
      if (near.street) fill({ ...found, street: near.street });
      setPinNote(near.street ? 'near' : 'ok');
    }, 500);
  };
  const takeMap = () => { auto.current = fromMap; setF(x => ({ ...x, gov: fromMap.gov ?? x.gov, area: fromMap.area ?? '', block: fromMap.block ?? '', street: fromMap.street ?? '', house: fromMap.house ?? '' })); };
  const differs = !!fromMap.gov && !!f.gov && (fromMap.gov !== f.gov || (!!fromMap.area && !!f.area && fromMap.area !== f.area));
  const mapArea = governorates.find(g => g.id === fromMap.gov), mapName = mapArea ? tx(mapArea.areas.find(x => x.en === fromMap.area) ?? mapArea.name) : '';
  const [errors, setErrors] = useState<Errors>({});
  const [submitted, setSubmitted] = useState(false);
  const [payFail, setPayFail] = useState(false);
  useEffect(() => { if (user) try { sessionStorage.removeItem('login-back'); } catch { /* private mode */ } }, [user]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('');
  // the browser's Back button can bring this very page back as it was left, still "processing"
  useEffect(() => { const back = (e: PageTransitionEvent) => { if (e.persisted) { setBusy(false); setStep(''); } }; window.addEventListener('pageshow', back); return () => window.removeEventListener('pageshow', back); }, []);
  const reduce = useReducedMotion();
  const upload = useUploads();
  const pending = cart.filter(l => l.artwork.kind === 'upload').flatMap(l => [l.artwork.uploadId, l.artwork.back?.uploadId, l.artwork.sides?.uploadId, l.artwork.base?.uploadId, l.artwork.top?.uploadId, ...(l.artwork.more ?? []).map(m => m.uploadId)].filter((id): id is string => !!id).map(id => ({ l, id, u: upload(id) }))).filter(x => x.u && (x.u.status === 'uploading' || x.u.status === 'failed'));
  const [waitNote, setWaitNote] = useState(false);
  const unsure = cart.filter(l => { const p = productById(l.productId); return !!p && needsBackground(l, p); });   // UV DTF without a confirmed background: no order until it is
  const [bgNote, setBgNote] = useState(false);
  const [askBg] = useState(() => unsure.map(l => l.key));   // stays on screen after the answer, so it can still be changed
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(x => ({ ...x, [k]: v }));
  useEffect(() => { if (!cart.length && !busy) go('cart'); }, [cart.length, busy]);
  useEffect(() => { if (cart.length) track('InitiateCheckout', { content_ids: cart.map(l => String(l.productId)), content_type: 'product', num_items: cart.length, currency: 'KWD', value: localSub }); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const gov = governorates.find(g => g.id === f.gov);
  // the fee depends on the governorate: the one chosen here, or the saved address's
  const govAt = governorates.findIndex(g => g.id === (useSaved === 'new' ? f.gov : addresses.find(a => a.id === useSaved)?.governorate));
  const { subtotal, discount, delivery, total, fees } = useDisplayTotals(cart, coupon, digitalOnly ? 'digital' : pickup ? 'pickup' : 'delivery', { subtotal: localSub, discount: localDisc }, !pickup && govAt >= 0 ? govAt + 1 : undefined);
  const others = Object.entries(fees.by).filter(([, v]) => v !== fees.base), dearer = new Map<number, string[]>();
  for (const [id, v] of others) { const g = governorates[Number(id) - 1]; if (g) dearer.set(v, [...(dearer.get(v) ?? []), tx(g.name)]); }
  const feeNote = [...dearer].map(([v, n]) => t(`${n.join(' and ')}: ${money(v)}`, `${n.join(' و')}: ${money(v)}`)).join(' · ');

  /** Connected site: the order is created on the server, which prices it again from the catalogue. */
  const placeOrder = async () => {
    setBusy(true);
    try {
      let address: Address | undefined = addresses.find(a => a.id === useSaved);
      if (!pickup && useSaved === 'new') address = { id: `a${Date.now()}`, label: t('Home', 'المنزل'), governorate: f.gov, area: f.area, block: f.block, street: f.street, avenue: f.avenue, house: f.house, floor: f.floor, apartment: f.apt, notes: f.notes, isDefault: !addresses.length, lat: f.pin?.lat, lng: f.pin?.lng };
      const phone = `+965${f.phone.replace(/\D/g, '')}`;
      const gi = address ? governorates.findIndex(g => g.id === address!.governorate) : -1;
      const ai = gi >= 0 && address ? governorates[gi].areas.findIndex(x => x.en === address!.area) : -1;
      const wanted = {
        contact: { email: cleanEmail(f.email), name: f.name.trim(), phone },
        lines: cart.map(toOrderLine),
        delivery: digitalOnly ? { method: 'digital' } : pickup || !address ? { method: 'pickup' } : { method: 'delivery', address: { governorateId: gi + 1, areaId: (gi + 1) * 100 + ai + 1, block: address.block, street: address.street, avenue: address.avenue || undefined, house: address.house || undefined, floor: address.floor || undefined, apartment: address.apartment || undefined, notes: address.notes || undefined, recipient: f.name.trim(), phone, ...(Number.isFinite(address.lat) && Number.isFinite(address.lng) ? { lat: address.lat, lng: address.lng } : {}) } },
        couponCode: testCode ? undefined : coupon ?? undefined, paymentMethod: !testCode && f.pay === 'deema' ? 'deema' : 'knet', whatsappOptin: false, testCode: testCode ?? undefined,
        company: f.company ? { name: f.companyName.trim(), taxNumber: f.crn.trim() || undefined } : undefined,
      };
      try { sessionStorage.setItem(FORM_KEY, JSON.stringify({ f: { ...f, terms: false }, pickup: pickupChoice })); } catch { /* private mode */ }   // coming back from the payment page: nothing to type again
      const hash = JSON.stringify([wanted, localSub, cart.map(l => [l.key, l.artwork.uploadId, l.artwork.designId])]);
      const placed = (number: string, tot: number, token: string, test: boolean, failed: string[], later: string[]) => setLastOrder({ number, total: tot, method: f.pay === 'deema' && !testCode ? 'deema' : 'upayments', lines: cart, address: pickup ? undefined : address, pickup, email: f.email, accessToken: token, test, uploadFailed: failed.filter(Boolean), sendLater: later.filter(Boolean) });
      // An order made from this cart is still open: if it was paid after all, never charge twice; if nothing changed, pay that one.
      const open = testCode ? null : await checkPending();
      if (open?.paid) { go(`payment/${encodeURIComponent(open.number)}/${encodeURIComponent(open.token)}/paid`); return; }
      if (open && open.hash === hash && open.ready && Date.now() - open.at < 2 * 36e5) {
        setStep(t('Opening the payment page…', 'جارٍ فتح صفحة الدفع…'));
        try { const url = await paymentLink(open.number, open.token); placed(open.number, total, open.token, false, [], []); window.location.assign(url); return; } catch { /* that order can no longer be paid: a new one is made */ }
      }
      forgetPublicConfig();   // read fresh: keys may have been saved after this page was opened
      const config = publicConfig();
      const { order } = await api.post('/orders', { ...wanted, tracking: testCode ? undefined : trackingForOrder() }, { 'Idempotency-Key': attempt.current });
      attempt.current = newAttempt();   // this one is made; the next press is another order
      const mark = (ready: boolean) => { if (!order.test) setPending({ number: order.number, token: order.accessToken, keys: cart.map(l => l.key), hash, ready, at: Date.now() }); };
      mark(false);
      if (!pickup && useSaved === 'new' && f.remember && address && user) void saveAddress({ ...address, recipient: f.name.trim(), phone: f.phone.replace(/\D/g, '').slice(-8) }).catch(() => undefined);   // the order is placed either way
      // The gateway prepares its page while the design files are attached.
      const link = order.test ? Promise.resolve(null) : config.then(c => (c.payments[f.pay === 'deema' ? 'deema' : 'upayments'] ? paymentLink(order.number, order.accessToken) : null)).catch(() => null);   // no link: the confirmation page offers "Pay now"
      // The files were uploaded while shopping: attach each one to its order line. Files storage refused as too large go to "send later".
      const failed: string[] = [], later: string[] = [];
      const toSend = cart.flatMap((l, i) => [{ l, i, u: getUpload(l.artwork.uploadId), part: '' as '' | 'back' | 'sides' | 'base' | 'top', extra: undefined as NonNullable<CartLine['artwork']['more']>[number] | undefined }, ...(['base', 'back', 'sides', 'top'] as const).flatMap(part => { const f = l.artwork[part]; return f ? [{ l, i, u: getUpload(f.uploadId), part, extra: undefined }] : []; }), ...(l.artwork.more ?? []).map(m => ({ l, i, u: getUpload(m.uploadId), part: '' as const, extra: m }))]).filter(x => x.u || x.l.artwork.reuse || x.l.artwork.tooBig || (x.l.artwork.kind === 'designer' && x.l.artwork.designId));
      if (toSend.length) {
        setStep(t('Attaching your files to the order…', 'جارٍ إرفاق ملفاتك بالطلب…'));
        const at = (id: number, what: string) => `/orders/${encodeURIComponent(order.number)}/items/${id}/${what}?token=${encodeURIComponent(order.accessToken)}`;
        const send = async ({ l, i, u, part, extra }: (typeof toSend)[number]) => {
          const item = (order.items as { id: number }[] | undefined)?.[i], name = (extra ? extra.file : part ? l.artwork[part]?.file : l.artwork.file) ?? u?.name ?? '';
          const cup = l.custom?.api?.cup as { outside?: unknown } | undefined, side = extra ? { side: extra.side, design: extra.design } : l.custom?.api?.design || l.custom?.api?.stand || l.custom?.api?.months || (l.custom?.api?.sticker as { approved?: boolean } | undefined)?.approved || cup ? { side: part || (cup && !cup.outside ? 'back' : 'front') } : {};   // tags and bookmarks: which side this file is
          if (!item) { failed.push(name); return; }
          if (l.artwork.kind === 'designer' && l.artwork.designId) {   // Prime Designer: the approved print file goes to the order line
            try { await api.post(at(item.id, 'design'), { designId: l.artwork.designId, session: designerSession() }); }
            catch { failed.push(t(`Design #${l.artwork.designId}`, `التصميم رقم ${l.artwork.designId}`)); }
            return;
          }
          if (l.artwork.reuse && !u) {   // order again: the server copies the earlier design files
            try { await api.post(at(item.id, 'files/reuse'), l.artwork.reuse); } catch { failed.push(name); }
            return;
          }
          if (l.artwork.tooBig || u?.status === 'toobig') { later.push(name); await markSendLater(order.number, order.accessToken, item.id, { name, size: l.artwork.tooBig ?? u?.size ?? 0 }); return; }
          if (u?.status !== 'done' || !u.key || !u.token) { failed.push(name); return; }
          try { await api.post(at(item.id, 'files/attach'), { key: u.key, token: u.token, fileName: name, ...side }); } catch { failed.push(name); }
        };
        // products at the same time, the files of one product one after the other (their order matters)
        await Promise.all(cart.map(async (_, i) => { const mine = toSend.filter(x => x.i === i), lanes = cart[i].custom?.api?.months ? 4 : 1; await Promise.all(Array.from({ length: lanes }, async () => { for (let x = mine.shift(); x; x = mine.shift()) await send(x); })); }));   // a calendar's 12 pictures carry their number, so they can go together
      }
      placed(order.number, order.total, order.accessToken, !!order.test, failed, later);
      haptic('success');
      void linkOrderToPhone(order.number, order.accessToken);   // the Prime app: notifications for this order come to this phone
      if (order.test) {
        await api.post(`/orders/${encodeURIComponent(order.number)}/test-complete?token=${encodeURIComponent(order.accessToken)}`, {}).catch(() => undefined);
        clear(); go('order-received'); return;
      }
      if (!failed.length) mark(true);
      // With keys saved, the customer pays on the gateway's page. The cart stays until the payment is confirmed.
      setStep(t('Opening the payment page…', 'جارٍ فتح صفحة الدفع…'));
      const url = await link;
      if (url) { window.location.assign(url); return; }
      go('order-received');
    } catch (e) {
      setBusy(false); setStep('');
      const err = e as ApiError, map: Record<string, keyof Errors> = { email: 'email', name: 'name', phone: 'phone', recipientPhone: 'phone', block: 'block', street: 'street', area: 'area', pay: 'pay' };
      const k = map[err.field ?? ''];
      setErrors(k ? { [k]: err.message } : { pay: stockError(err, t, tx) ?? (err.code === 'BAD_REQUEST' ? t('We could not place this order, and it is not something you typed. Please message us on WhatsApp +965 6506 8000 and we will finish it with you.', 'تعذّر إتمام الطلب، والسبب ليس في بياناتك. راسلنا على واتساب +965 6506 8000 ونكمله معك.') : err.message) });
      document.getElementById(`f-${k ?? 'pay'}`)?.scrollIntoView({ block: 'center' });
    }
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (f.name.trim().length < 2) e.name = t('Enter your full name.', 'اكتب اسمك الكامل.');
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail(f.email))) e.email = t('Enter a valid email so we can send your receipt.', 'اكتب إيميلاً صحيحاً لنرسل لك الفاتورة.');
    const digits = f.phone.replace(/\D/g, '');
    if (!/^[2569]\d{7}$/.test(digits)) e.phone = t('Kuwaiti numbers have 8 digits and start with 5, 6, 9 or 2.', 'رقم الكويت من 8 أرقام ويبدأ بـ 5 أو 6 أو 9 أو 2.');
    if (!pickup && useSaved === 'new') {
      if (!f.gov) e.gov = t('Choose a governorate.', 'اختر المحافظة.');
      if (!f.area) e.area = t('Choose an area.', 'اختر المنطقة.');
      if (!f.block.trim()) e.block = t('Block is required.', 'رقم القطعة مطلوب.');
      if (!f.street.trim()) e.street = t('Street is required.', 'الشارع مطلوب.');
      if (!f.house.trim()) e.house = t('House or building is required.', 'رقم المنزل أو المبنى مطلوب.');
    }
    if (f.company && f.companyName.trim().length < 2) e.companyName = t('Enter the company name for the invoice.', 'اكتب اسم الشركة للفاتورة.');
    if (!f.pay && !testCode) e.pay = t('Choose how you want to pay.', 'اختر طريقة الدفع.');
    if (!f.terms) e.terms = t('Please accept the terms to continue.', 'يرجى الموافقة على الشروط للمتابعة.');
    return e;
  };

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setSubmitted(true);
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      const first = document.getElementById(`f-${Object.keys(e)[0]}`);
      first?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      first?.focus({ preventScroll: true });
      return;
    }
    if (unsure.length) { setBgNote(true); document.getElementById(`uv-${unsure[0].key}`)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); return; }
    if (connected && pending.length) { setWaitNote(true); document.getElementById('upload-wait')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); return; }   // files still going up: wait for 100%
    if (connected) { void placeOrder(); return; }
    setBusy(true);
    window.setTimeout(() => {
      if (payFail) { setBusy(false); setErrors({ pay: t('KNET declined the payment. No money was taken. Try again or choose Deema.', 'رفضت كي نت عملية الدفع ولم يُخصم أي مبلغ. حاول مجدداً أو اختر ديما.') }); return; }
      let address: Address | undefined = addresses.find(a => a.id === useSaved);
      if (!pickup && useSaved === 'new') {
        address = { id: `a${Date.now()}`, label: t('Home', 'المنزل'), governorate: f.gov, area: f.area, block: f.block, street: f.street, avenue: f.avenue, house: f.house, floor: f.floor, apartment: f.apt, notes: f.notes, isDefault: !addresses.length, lat: f.pin?.lat, lng: f.pin?.lng };
        if (f.remember) void saveAddress(address);
      }
      setLastOrder({ number: `PP-${10499 + Math.floor(Math.random() * 20)}`, total, method: f.pay as 'upayments' | 'deema', lines: cart, address: pickup ? undefined : address, pickup, email: f.email });
      clear();
      go('order-received');
    }, 1300);
  };

  useEffect(() => { if (submitted) setErrors(validate()); /* live re-validate after first submit */ }, [f, pickup, useSaved]); // eslint-disable-line

  const errCount = Object.keys(errors).length;
  const inp = (k: keyof Form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={`f-${k}`} value={String(f[k])} onChange={e => set(k, e.target.value as never)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `f-${k}-err` : undefined} {...props} />
  );

  return (
    <form className="wrap page" onSubmit={submit} noValidate>
      <div className="page-h"><h1>{t('Checkout', 'إتمام الطلب')}</h1>
        {!user && <p className="muted" onClick={() => { try { sessionStorage.setItem('login-back', 'checkout'); } catch { /* private mode */ } }}>{t('Have an account?', 'لديك حساب؟')} <A to="account" className="link">{t('Sign in for saved addresses', 'سجّل الدخول لعناوينك المحفوظة')}</A></p>}
      </div>

      <AnimatePresence>
        {submitted && errCount > 0 && (
          <motion.div className="alert" role="alert" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <AlertCircle size={18} /><div><b>{t(`${errCount} thing${errCount > 1 ? 's' : ''} to fix before paying`, `يوجد ${errCount} ${errCount > 2 ? 'حقول' : 'حقل'} بحاجة لتصحيح قبل الدفع`)}</b><p>{t('They are marked in red below.', 'مظللة باللون الأحمر بالأسفل.')}</p></div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="two-col">
        <div className="co">
          <section className="co-sec">
            <h2><span className="co-n num">1</span>{t('Your details', 'بياناتك')}</h2>
            <div className="fgrid">
              <Field id="f-name" label={t('Full name', 'الاسم الكامل')} error={errors.name}>{inp('name', { autoComplete: 'name' })}</Field>
              <Field id="f-email" label={t('Email', 'الإيميل')} error={errors.email} hint={t('Receipts and order updates are sent here.', 'نرسل الفاتورة وتحديثات الطلب على هذا الإيميل.')}>{inp('email', { type: 'email', autoComplete: 'email', dir: 'ltr' })}</Field>
              <Field id="f-phone" label={t('Mobile', 'رقم الجوال')} error={errors.phone} hint={digitalOnly ? t('In case we need to reach you about your order.', 'لنتواصل معك بخصوص طلبك عند الحاجة.') : t('For the driver.', 'للمندوب.')}>
                <div className="phone" dir="ltr"><span>+965</span>{inp('phone', { inputMode: 'tel', autoComplete: 'tel-national', placeholder: '5XXX XXXX', maxLength: 9 })}</div>
              </Field>
            </div>
          </section>

          <section className="co-sec">
            <h2><span className="co-n num">2</span>{digitalOnly ? t('Download', 'التحميل') : t('Delivery', 'التوصيل')}</h2>
            {digitalOnly && <div className="info-card"><FileDown size={20} /><div>
              <b>{user ? t('Your file will be in your account', 'ستجد ملفك في حسابك') : t('Log in to download your file', 'سجّل الدخول لتحميل ملفك')}</b>
              <p className="muted small">{user ? t('Open My orders right after payment to download it. We also email you a copy.', 'افتح «طلباتي» بعد الدفع مباشرة لتحميله، وسنرسل نسخة إلى بريدك أيضاً.') : t('After payment, log in with the same email to download your file at any time. We also email you a copy.', 'بعد الدفع، سجّل الدخول بنفس الإيميل لتحميل ملفك في أي وقت، وسنرسل نسخة إلى بريدك أيضاً.')}</p>
              {!user && <A to="account" className="link small">{t('Log in now', 'سجّل الدخول الآن')}</A>}
            </div></div>}
            {!digitalOnly && <div className="ship-opts" role="radiogroup" aria-label={t('Delivery method', 'طريقة الاستلام')}>
              <button type="button" role="radio" aria-checked={!pickup} className={!pickup ? 'on' : ''} onClick={() => setPickup(false)}><Truck size={20} /><span><b>{t('Delivery', 'التوصيل')}</b><small className="muted">{t('Anywhere in Kuwait, live tracking', 'لكل مناطق الكويت، مع تتبّع مباشر')}{feeNote && <><br />{feeNote}</>}</small></span><b className="num">{!pickup && !delivery ? t('Free', 'مجاناً') : money(!pickup ? delivery : fees.by[String(govAt + 1)] ?? fees.base)}</b></button>
              <button type="button" role="radio" aria-checked={pickup} className={pickup ? 'on' : ''} onClick={() => setPickup(true)}><Store size={20} /><span><b>{t('Pick up from Prime', 'الاستلام من برايم')}</b><small className="muted">{t('We message you when it is ready', 'نراسلك عندما يجهز الطلب')}</small></span><b>{t('Free', 'مجاناً')}</b></button>
            </div>}

            {!pickup && (
              <>
                {addresses.length > 0 && (
                  <div className="saved-addr" role="radiogroup" aria-label={t('Saved addresses', 'العناوين المحفوظة')}>
                    {addresses.map(a => (
                      <button type="button" key={a.id} role="radio" aria-checked={useSaved === a.id} className={useSaved === a.id ? 'on' : ''} onClick={() => { picked.current = true; setUseSaved(a.id); }}>
                        <MapPin size={18} /><span><b>{a.label}</b><small className="muted">{t(`${a.area}, Block ${a.block}, St ${a.street}, House ${a.house}`, `${governorates.flatMap(g => g.areas).find(x => x.en === a.area)?.ar ?? a.area}، قطعة ${a.block}، شارع ${a.street}، منزل ${a.house}`)}</small></span>{useSaved === a.id && <Check size={18} />}
                      </button>
                    ))}
                    <button type="button" role="radio" aria-checked={useSaved === 'new'} className={useSaved === 'new' ? 'on' : ''} onClick={() => { picked.current = true; setUseSaved('new'); }}><MapPin size={18} /><span><b>{t('New address', 'عنوان جديد')}</b></span></button>
                  </div>
                )}
                <AnimatePresence initial={false}>
                  {useSaved === 'new' && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
                      <LocationPin value={f.pin} onChange={p => { setF(x => ({ ...x, pin: p })); pinned(p); }} />
                      {pinNote && <p className={`small ${pinNote === 'ok' || pinNote === 'near' ? 'ok-t' : 'muted'}`} role="status">{{
                        busy: t('Reading the address from the pin…', 'نقرأ العنوان من الموقع…'),
                        street: t('Area filled in. Looking for the street…', 'تمت تعبئة المنطقة. نبحث عن الشارع…'),
                        ok: t('We filled in what the map knows. Check it and complete the rest.', 'عبّأنا ما تعرفه الخريطة. راجعه وأكمل الباقي.'),
                        near: t('We filled in the address with the nearest street on the map. Check it and correct it if needed.', 'عبّأنا العنوان بأقرب شارع مكتوب على الخريطة. راجعه وعدّله إذا لزم.'),
                        none: t('The map does not know this address. Please fill it in below.', 'الخريطة لا تعرف هذا العنوان. يرجى تعبئته أدناه.'),
                      }[pinNote]}</p>}
                      {differs && <p className="small pin-diff" role="status">{t(`Your pin is in ${mapName}, not the area written below.`, `الموقع على الخريطة في ${mapName}، وليس في المنطقة المكتوبة أدناه.`)} <button type="button" className="linkbtn" onClick={takeMap}>{t('Use the map’s address', 'استخدم عنوان الخريطة')}</button></p>}
                      <p className="small muted addr-must">{t('All of these are required. You can edit anything the map filled in.', 'كل الخانات التالية إلزامية، ويمكنك تعديل ما عبّأته الخريطة.')}</p>
                      <div className="fgrid addr">
                        <Field id="f-gov" label={t('Governorate', 'المحافظة')} error={errors.gov}>
                          <select id="f-gov" value={f.gov} onChange={e => { set('gov', e.target.value); set('area', ''); }} aria-invalid={!!errors.gov}>
                            <option value="">{t('Select…', 'اختر…')}</option>
                            {governorates.map(g => <option key={g.id} value={g.id}>{tx(g.name)}</option>)}
                          </select>
                        </Field>
                        <Field id="f-area" label={t('Area', 'المنطقة')} error={errors.area}>
                          <select id="f-area" value={f.area} onChange={e => set('area', e.target.value)} disabled={!gov} aria-invalid={!!errors.area}>
                            <option value="">{gov ? t('Select…', 'اختر…') : t('Choose a governorate first', 'اختر المحافظة أولاً')}</option>
                            {gov?.areas.map(a => <option key={a.en} value={a.en}>{tx(a)}</option>)}
                          </select>
                        </Field>
                        <Field id="f-block" label={t('Block', 'القطعة')} error={errors.block}>{inp('block', { inputMode: 'numeric' })}</Field>
                        <Field id="f-street" label={t('Street', 'الشارع')} error={errors.street}>{inp('street')}</Field>
                        <Field id="f-house" label={t('House / building', 'المنزل / المبنى')} error={errors.house}>{inp('house')}</Field>
                        {moreAddr || f.avenue || f.floor || f.apt || f.notes ? <>
                        <Field id="f-avenue" label={t('Avenue', 'الجادة')} optional>{inp('avenue')}</Field>
                        <Field id="f-floor" label={t('Floor', 'الدور')} optional>{inp('floor', { inputMode: 'numeric' })}</Field>
                        <Field id="f-apt" label={t('Apartment', 'الشقة')} optional>{inp('apt')}</Field>
                        <div className="span2"><Field id="f-notes" label={t('Directions for the driver', 'إرشادات للمندوب')} optional>{inp('notes', { placeholder: t('e.g. white gate next to the mosque', 'مثال: البوابة البيضاء بجانب المسجد') })}</Field></div>
                        </> : <button type="button" className="linkbtn span2" onClick={() => setMoreAddr(true)}><Plus size={15} />{t('Add avenue, floor, apartment or directions', 'أضف الجادة أو الدور أو الشقة أو إرشادات')}</button>}
                      </div>
                      {(!connected || user) && <label className="check"><input type="checkbox" checked={f.remember} onChange={e => set('remember', e.target.checked)} /><span>{t('Remember this address for next time', 'احفظ هذا العنوان للمرة القادمة')}</span></label>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </section>

          <section className="co-sec">
            <h2><span className="co-n num">3</span>{t('Invoice and updates', 'الفاتورة والتحديثات')}</h2>
            <label className="switch"><input type="checkbox" checked={f.company} onChange={e => set('company', e.target.checked)} /><span className="sw" /><span><Building2 size={16} /> {t('I need a company invoice', 'أحتاج فاتورة باسم شركة')}</span></label>
            <AnimatePresence initial={false}>
              {f.company && (
                <motion.div className="fgrid" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
                  <Field id="f-companyName" label={t('Company name', 'اسم الشركة')} error={errors.companyName}>{inp('companyName')}</Field>
                  <Field id="f-crn" label={t('Commercial registration no.', 'رقم السجل التجاري')} optional>{inp('crn', { inputMode: 'numeric', dir: 'ltr' })}</Field>
                </motion.div>
              )}
            </AnimatePresence>
            <p className="info-line"><Mail size={16} />{digitalOnly ? t('Updates come to your email.', 'تصلك التحديثات على الإيميل.') : t('Your proof and every update are on your order page. We email you the link.', 'البروفة وكل التحديثات في صفحة طلبك، ونرسل لك الرابط على الإيميل.')}</p>
          </section>

          <section className="co-sec">
            <h2><span className="co-n num">4</span>{t('Payment', 'الدفع')}</h2>
            {testCode && <p className="test-note"><FlaskConical size={15} />{t('Test mode is on: no payment is taken, so you do not need to choose a method.', 'وضع التجربة مفعّل: لن يُؤخذ أي مبلغ، فلا حاجة لاختيار طريقة الدفع.')}</p>}
            <div className={`pay-rows ${errors.pay ? 'has-err' : ''}`} role="radiogroup" aria-label={t('Payment method', 'طريقة الدفع')} id="f-pay" tabIndex={-1}>
              <button type="button" role="radio" aria-checked={f.pay === 'upayments'} className={`pay-row ${f.pay === 'upayments' ? 'on' : ''}`} onClick={() => set('pay', 'upayments')}>
                <span className="radio" />
                <span className="pay-txt"><b>{t('KNET, card or Apple Pay', 'كي نت أو بطاقة أو Apple Pay')}</b><small className="muted">{t('Pay in full securely with UPayments', 'ادفع المبلغ كاملاً بأمان عبر UPayments')}</small></span>
                <span className="pay-logos"><img src={img('upayments.svg')} alt="UPayments" className="upay" /><span className="knet">KNET</span><span>VISA</span><span>MC</span></span>
              </button>
              {total >= DEEMA_MIN ? <button type="button" role="radio" aria-checked={f.pay === 'deema'} className={`pay-row ${f.pay === 'deema' ? 'on' : ''}`} onClick={() => set('pay', 'deema')}>
                <span className="radio" />
                <span className="pay-txt"><b>{t('Pay in 4 with Deema', 'قسّطها على 4 مع ديما')}</b><small className="muted"><span className="num">{money(total / 4)}</span> {t('today, then 3 monthly payments. No interest.', 'اليوم، ثم 3 دفعات شهرية بدون فوائد.')}</small></span>
                <span className="pay-logos"><img src={img('deema.png')} alt="Deema" className="deema-l" /></span>
              </button> : <p className="muted xsmall">{t(`Pay in 4 with Deema is available on orders of ${money(DEEMA_MIN)} or more.`, `التقسيط مع ديما متاح للطلبات من ${money(DEEMA_MIN)} فأكثر.`)}</p>}
            </div>
            {errors.pay && <p className="field-err" role="alert"><AlertCircle size={14} />{errors.pay}</p>}
            {f.pay === 'deema' && total >= DEEMA_MIN && <Deema total={total} />}
            <label className={`check ${errors.terms ? 'has-err' : ''}`}><input id="f-terms" type="checkbox" checked={f.terms} onChange={e => set('terms', e.target.checked)} aria-invalid={!!errors.terms} /><span>{t('I agree to the', 'أوافق على')} <PolicyLink id="terms">{t('terms and conditions', 'الشروط والأحكام')}</PolicyLink>{digitalOnly ? '.' : t(' and confirm my artwork is mine to print.', ' وأؤكد أن لدي حق طباعة التصميم.')}</span></label>
            {errors.terms && <p className="field-err" role="alert"><AlertCircle size={14} />{errors.terms}</p>}
            {!connected && <label className="demo-toggle"><input type="checkbox" checked={payFail} onChange={e => setPayFail(e.target.checked)} /> {t('Prototype: simulate a declined payment', 'للنموذج: محاكاة رفض الدفع')}</label>}
          </section>
        </div>

        <aside className="summary sticky">
          <h3>{t('Order summary', 'ملخص الطلب')}</h3>
          <ul className="mini-lines">{cart.map(l => { const p = productById(l.productId); const pr = lineView(l); return <li key={l.key}><img src={img(p.images[0])} alt="" /><span><b>{tx(p.name)}</b><small className="muted num">{qtyText(lang, p, pr.qty)}</small></span><b className="num">{money(pr.total)}</b></li>; })}</ul>
          <dl className="totals">
            <div><dt>{t('Subtotal', 'المجموع الفرعي')}</dt><dd className="num">{money(subtotal)}</dd></div>
            {discount > 0 && <div className="disc"><dt>{t('Discount', 'الخصم')}</dt><dd className="num">−{money(discount)}</dd></div>}
            {!digitalOnly && <div><dt>{pickup ? t('Pick up', 'الاستلام') : t('Delivery', 'التوصيل')}</dt><dd className="num">{delivery ? money(delivery) : t('Free', 'مجاناً')}</dd></div>}
            <div className="grand"><dt>{t('Total', 'الإجمالي')}</dt><dd className="num">{money(total)}</dd></div>
          </dl>
          {cart.filter(l => askBg.includes(l.key)).map(l => { const p = productById(l.productId); return p && (
            <div key={l.key}><b className="small">{tx(p.name)}</b><UvBackground id={`uv-${l.key}`} value={(l.custom?.api?.sticker as { background?: boolean } | undefined)?.background} missing={bgNote && unsure.some(x => x.key === l.key)} onChange={on => setBackground(l.key, on)} /></div>); })}
          <button type="submit" className="btn primary block lg" disabled={busy}>
            {busy ? <span className="spinner" aria-label={t('Processing', 'جارٍ المعالجة')} /> : testCode ? <><FlaskConical size={16} />{t('Place test order', 'إرسال طلب تجريبي')}</> : <><Lock size={16} />{f.pay === 'deema' ? t(`Pay ${money(total / 4)} with Deema`, `ادفع ${money(total / 4)} مع ديما`) : t(`Pay ${money(total)}`, `ادفع ${money(total)}`)}</>}
          </button>
          {pending.length > 0 && (
            <div id="upload-wait" className={waitNote ? 'upload-wait' : 'upload-wait quiet'} role={waitNote ? 'alert' : 'status'}>
              <b>{pending.some(x => x.u!.status === 'failed') ? t('A file did not finish uploading', 'لم يكتمل رفع أحد الملفات') : t('Wait, your file is still uploading', 'انتظر، ملفك ما زال يُرفع')}</b>
              <small>{t('You can place the order as soon as every file reaches 100%.', 'يمكنك إتمام الطلب فور وصول كل الملفات إلى 100%.')}</small>
              {pending.map(x => <UploadBar key={x.id} id={x.id} />)}
            </div>
          )}
          {step && <p className="muted xsmall center" role="status">{step}</p>}
          <p className="muted xsmall center">{testCode ? t('Test order: no payment page. It goes straight to the order board marked TEST.', 'طلب تجريبي: بدون صفحة دفع. يصل مباشرة إلى لوحة الطلبات بعلامة «تجريبي».') : lang === 'ar' ? 'سيتم تحويلك إلى صفحة الدفع الآمنة.' : 'You will be taken to the secure payment page.'}</p>
        </aside>
      </div>
    </form>
  );
}

/* ============================== CONFIRMATION ============================== */
export function ConfirmationPage() {
  const { t, tx } = useLang();
  const money = useMoney();
  const { lastOrder, orderPaid } = useStore();
  const o = lastOrder ?? { number: 'PP-10499', total: 22.75, method: 'upayments' as const, lines: [], pickup: false, email: 'you@example.com' };
  const [paid, setPaid] = useState(!!o.test);
  const digitalOrder = o.lines.length > 0 && o.lines.every(l => productById(l.productId).kind === 'digital');
  // A paid order of downloads goes straight to its own downloads page.
  useEffect(() => { if (connected && paid && digitalOrder && o.accessToken) go(`downloads/${o.number}/${o.accessToken}`); }, [paid]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (paid && !o.test) track('Purchase', { value: o.total, currency: 'KWD', content_ids: o.lines.map(l => String(l.productId)), content_type: 'product', order_id: o.number }, `purchase-${o.number}`); }, [paid]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (paid) orderPaid(o.number); }, [paid]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [payErr, setPayErr] = useState('');
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  useEffect(() => { forgetPublicConfig(); void publicConfig().then(setCfg); }, []);
  const gatewayOn = !!cfg?.payments[o.method === 'deema' ? 'deema' : 'upayments'];
  const payNow = async () => { setPayErr(''); try { await payOnline(o.number, o.accessToken!); } catch (e) { setPayErr(e instanceof ApiError ? stockError(e, t, tx) ?? e.message : 'Could not start the payment'); } };
  const testPay = async () => { try { await api.post(`/test/orders/${o.number}/pay?token=${o.accessToken}`); setPaid(true); } catch (e) { setPayErr(e instanceof ApiError ? e.message : 'Could not record the test payment'); } };
  const needsProof = o.lines.some(l => productById(l.productId).proof);
  const steps = useMemo(() => digitalOrder ? [
    { h: t('Order received', 'استلمنا طلبك'), p: connected && !paid ? t('Waiting for payment (test site).', 'بانتظار الدفع (موقع تجريبي).') : t('Paid and confirmed.', 'تم الدفع والتأكيد.') },
    { h: t('Download', 'التحميل'), p: t('Right after payment: here, in your account, and a copy by email.', 'فور الدفع: هنا، وفي حسابك، ونسخة على بريدك.') },
  ] : [

    { h: t('Order received', 'استلمنا طلبك'), p: connected && !paid ? t('Waiting for payment (test site).', 'بانتظار الدفع (موقع تجريبي).') : t('Paid and confirmed.', 'تم الدفع والتأكيد.'), done: true },
    ...(needsProof ? [{ h: t('Proof for your approval', 'بروفة لموافقتك'), p: t('On your order page, usually the same day. We email you when it is there.', 'في صفحة طلبك، غالباً في نفس اليوم، ونرسل لك إيميلاً عند جاهزيتها.') }] : []),
    { h: t('In production', 'قيد الإنتاج'), p: o.pickup ? t('We print your order and message you when it is ready to collect.', 'نطبع طلبك ونراسلك عندما يصبح جاهزاً للاستلام.') : t('We print your order, then our driver brings it to you. We message you when it is on the way.', 'نطبع طلبك ثم يوصله مندوبنا إليك، ونراسلك عندما يكون في الطريق.') },
    { h: t('Completed', 'مكتمل'), p: t('A day after you have it, we email you to ask how it went.', 'بعد يوم من استلامك له، نرسل لك بريداً نسألك فيه عن تجربتك.') },
  ], [t, o.pickup, needsProof, paid, digitalOrder]);
  return (
    <div className="wrap page narrow">
      <div className="confirm">
        <motion.div className="tick" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 16 }}><Check size={36} strokeWidth={2.5} /></motion.div>
        <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .15 }}>{t('Thank you! Your order is in.', 'شكراً لك! استلمنا طلبك.')}</motion.h1>
        {!!o.sendLater?.length && <SendLaterBox number={o.number} files={o.sendLater} />}
        {!!o.uploadFailed?.length && o.accessToken && (
          <div className="test-box warn" role="alert">
            <b>{t('Your design file did not arrive', 'لم يصل ملف التصميم')}</b>
            <p>{t(`The order is saved, but ${o.uploadFailed.join(', ')} could not be sent. Upload it again from the order page.`, `الطلب محفوظ، لكن تعذّر إرسال ${o.uploadFailed.join('، ')}. ارفعه مرة أخرى من صفحة الطلب.`)}</p>
            <A to={`track/${o.number}/${o.accessToken}`} className="btn primary">{t('Upload it now', 'ارفعه الآن')}</A>
          </div>
        )}
        {o.test && (
          <div className="test-box" role="note">
            <b><FlaskConical size={16} /> {t('Test order', 'طلب تجريبي')}</b>
            <p>{t('No payment was taken. The order is on the board marked TEST, and was not sent to QuickBooks, Prime Flow or Meta. You can delete it from the admin when done.', 'لم يُؤخذ أي مبلغ. الطلب في لوحة الطلبات بعلامة «تجريبي»، ولم يُرسل إلى QuickBooks أو Prime Flow أو Meta. يمكنك حذفه من الإدارة بعد الانتهاء.')}</p>
            {o.accessToken && <A to={`track/${o.number}/${o.accessToken}`} className="btn primary">{t('Track this order', 'تتبّع هذا الطلب')}</A>}
          </div>
        )}
        {connected && o.accessToken && gatewayOn && !paid && (
          <div className="test-box" role="note">
            <b>{t('One step left: pay', 'بقيت خطوة: الدفع')}</b>
            <p>{t('Your order is saved. It starts as soon as the payment is confirmed.', 'طلبك محفوظ، ويبدأ العمل عليه فور تأكيد الدفع.')}</p>
            <button type="button" className="btn primary" onClick={payNow}>{t('Pay now', 'ادفع الآن')}</button>
            {payErr && <p className="field-err" role="alert"><AlertCircle size={14} />{payErr}</p>}
            <A to={`track/${o.number}/${o.accessToken}`} className="btn ghost">{t('Track this order', 'تتبّع هذا الطلب')}</A>
          </div>
        )}
        {connected && o.accessToken && cfg?.testMode && !gatewayOn && (
          <div className="test-box" role="note">
            <b>{t('Test site', 'موقع تجريبي')}</b>
            <p>{t('This order is saved for real, but no payment was taken.', 'هذا الطلب محفوظ فعلاً، لكن لم يُؤخذ أي مبلغ.')}</p>
            {paid ? <p className="ok-note"><Check size={15} />{t('Marked as paid (test).', 'سُجّل كمدفوع (تجريبي).')}</p> : <button type="button" className="btn ghost" onClick={testPay}>{t('Simulate a successful payment', 'محاكاة دفع ناجح')}</button>}
            {payErr && <p className="field-err" role="alert"><AlertCircle size={14} />{payErr}</p>}
            <A to={`track/${o.number}/${o.accessToken}`} className="btn primary">{t('Track this order', 'تتبّع هذا الطلب')}</A>
          </div>
        )}
        {digitalOrder && paid && o.accessToken && <A to={`downloads/${o.number}/${o.accessToken}`} className="btn primary lg">{t('Open your downloads page', 'افتح صفحة تحميلاتك')}</A>}
        <p className="muted">{t(`Order ${o.number} · a receipt is on its way to ${o.email}`, `الطلب ${o.number} · أرسلنا الفاتورة إلى ${o.email}`)}</p>
        <div className="confirm-total"><span>{o.test ? t('Test order, not charged', 'طلب تجريبي، بدون خصم') : connected && !paid ? t('Amount due', 'المبلغ المستحق') : o.method === 'deema' ? t('Paid today with Deema', 'المدفوع اليوم عبر ديما') : t('Paid with UPayments', 'المدفوع عبر UPayments')}</span><b className="num">{money(o.method === 'deema' ? o.total / 4 : o.total)}</b></div>
      </div>
      <section className="co-sec">
        <h2>{t('What happens next', 'الخطوات القادمة')}</h2>
        <ol className="timeline">
          {steps.map((s, i) => (
            <motion.li key={i} className={s.done ? 'done' : i === 1 ? 'now' : ''} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: .25 + i * .08 }}>
              <span className="tl-dot">{s.done ? <CheckCircle2 size={18} /> : null}</span><div><b>{s.h}</b><p className="muted small">{s.p}</p></div>
            </motion.li>
          ))}
        </ol>
      </section>
      {o.lines.length > 0 && <p className="muted small center">{o.lines.map(l => tx(productById(l.productId).name)).join(' · ')}</p>}
      <div className="btns center">
        <A to="account/orders" className="btn primary">{t('Track my order', 'تتبّع طلبي')}</A>
        <A to="shop" className="btn ghost">{t('Keep shopping', 'متابعة التسوّق')}</A>
      </div>
    </div>
  );
}
