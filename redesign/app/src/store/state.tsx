import { backgroundSpec } from './UvBackground';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, connected } from '../shared/api';
import { restoreUploads, savedUploads, useUploadsVersion, type SavedUpload } from './uploads';
import { pushSignedIn, pushSignedOut } from './nativeApp';
import { defaultOnServer, errorText, loadAddresses, removeFromServer, saveToServer, serverId } from './addressBook';
import { track } from '../shared/track';
import type { L10n } from '../shared/i18n';
import { products, type Address, type Product, type Selection, priceOf } from '../shared/data';

/** `custom` carries a price calculated outside the option matrix (paper bags). */
export type CartLine = { key: string; productId: number; sel: Selection; artwork: { kind: 'upload' | 'designer' | 'later'; file?: string; blob?: File; tooBig?: number; uploadId?: string; /** Tags and bookmarks: the file for the back */ back?: { file: string; uploadId: string }; /** Cups with several designs: the files of design 2 and up */ more?: { file: string; uploadId: string; side: 'front' | 'back'; design: number }[]; /** The square box: the file for its two narrow sides */ sides?: { file: string; uploadId: string }; top?: { file: string; uploadId: string }; /** and for the background under them all */ base?: { file: string; uploadId: string }; /** Order again: use the design files of this earlier order item */ reuse?: { item: number; pass: string }; /** Prime Designer: the approved design */ designId?: number }; custom?: { total: number; qty: number; spec: (string | L10n)[]; api?: Record<string, unknown> } };
export type ReorderResponse = { lines: { line: { productId: number; qty: number; [k: string]: unknown }; total: number; qty: number; name: L10n; image: string | null; spec: { value: L10n }[] | null; files: string[]; filesGone: boolean; reuse: { item: number; pass: string } | null }[]; skipped: { name: L10n; reason: string }[] };
export type PlacedOrder = { number: string; total: number; method: 'upayments' | 'deema'; lines: CartLine[]; address?: Address; pickup: boolean; email: string; accessToken?: string; test?: boolean; uploadFailed?: string[]; sendLater?: string[] };

/** Sign-in is by email (password or a 6-digit email code), plus Sign in with
 *  Apple, which App Store review requires once the store ships as an iOS app.
 *  The phone number is collected for delivery, not for login. */
export type User = { name: string; phone: string; email: string; via: 'email' | 'email-code' | 'apple' };

type Ctx = {
  cart: CartLine[];
  add: (p: Product, sel: Selection, artwork: CartLine['artwork'], custom?: CartLine['custom']) => void;
  remove: (key: string) => void;
  /** UV DTF: the customer confirmed whether the background is printed */
  setBackground: (key: string, on: boolean) => void;
  clear: () => void;
  /** The order made from this cart and not paid yet. The cart stays as it is until that order is paid. */
  setPending: (p: PendingOrder | null) => void;
  /** Asks the server about that order. Paid: its items leave the cart. Null: there is none (or it was cancelled). */
  checkPending: () => Promise<(PendingOrder & { paid: boolean }) | null>;
  /** This order is paid: its items leave the cart; anything added since stays. */
  orderPaid: (number: string) => void;
  subtotal: number;
  coupon: string | null;
  setCoupon: (c: string | null) => void;
  /** The owner's test code, accepted by the server: checkout places the order without the payment gateway. Kept in memory only. */
  testCode: string | null;
  setTestCode: (c: string | null) => void;
  discount: number;
  user: User | null;
  signIn: (u: User) => void;
  signOut: () => void;
  /** Order again: puts the chosen lines of an earlier order in the cart. */
  addLines: (lines: Omit<CartLine, 'key'>[]) => void;
  addresses: Address[];
  /** Live site: saved on the customer's account (rejects with a readable message). Preview: kept in memory. */
  saveAddress: (a: Address) => Promise<void>;
  removeAddress: (id: string) => Promise<void>;
  lastOrder: PlacedOrder | null;
  setLastOrder: (o: PlacedOrder) => void;
  toast: string | null;
  showToast: (m: string) => void;
};

const C = createContext<Ctx | null>(null);
export const productById = (id: number) => products.find(p => p.id === id)!;
/** One shape for every cart line, whichever calculator priced it. */
export function lineView(l: CartLine) {
  if (l.custom) return { total: l.custom.total, qty: l.custom.qty, spec: l.custom.spec };
  const pr = priceOf(productById(l.productId), l.sel);
  return { total: pr.total, qty: pr.qty, spec: pr.lines.map(x => x.value) };
}
export const COUPONS: Record<string, number> = { PRIME10: 0.1, WELCOME5: 0.05 };
const COUPON_KEY = 'prime-coupon';
const CODE_RE = /^[A-Z0-9-]{3,40}$/;
/** The code in ?code=… (before or after the #), upper-cased, or null. */
function linkCode(): string | null {
  try {
    const q = new URLSearchParams(location.search).get('code') ?? new URLSearchParams(location.hash.split('?')[1] ?? '').get('code');
    const c = q?.trim().toUpperCase() ?? '';
    return CODE_RE.test(c) ? c : null;
  } catch { return null; }
}

/* The cart is kept on this device so a refresh or a closed tab does not empty it. */
const CART_KEY = 'prime-cart-v1';
const CART_DAYS = 30, UPLOAD_HOURS = 14 * 24;   // the server keeps an upload for 15 days
type SavedCart = { at: number; lines: CartLine[]; uploads: SavedUpload[]; pending?: PendingOrder | null };
/** `hash`: what was ordered, to pay the same order again when nothing changed. `ready`: every design file reached it. */
export type PendingOrder = { number: string; token: string; keys: string[]; hash: string; ready: boolean; at: number };
const PENDING_KEY = 'prime-pending-v1';
const goodPending = (p: unknown): PendingOrder | null => { const x = p as PendingOrder | null; return x && typeof x.number === 'string' && typeof x.token === 'string' && Array.isArray(x.keys) && Date.now() - x.at < CART_DAYS * 864e5 ? x : null; };
const loadPending = () => { try { return goodPending(JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null')); } catch { return null; } };
/** The saved lines that can still be bought, with finished uploads put back. */
function restoreCart(s: SavedCart | null | undefined): CartLine[] {
  if (!s || !Array.isArray(s.lines) || Date.now() - (s.at ?? 0) > CART_DAYS * 864e5) return [];
  const fresh = (s.uploads ?? []).filter(u => Date.now() - u.at < UPLOAD_HOURS * 36e5);
  restoreUploads(fresh);
  return s.lines
    .filter(l => l && typeof l.key === 'string' && products.some(p => p.id === l.productId))          // products no longer sold are dropped
    .map(l => {
      const a = l.artwork ?? { kind: 'later' as const };
      // a file that had not finished uploading (or whose upload is too old to attach) becomes "send it later"
      if (a.kind === 'upload' && !a.reuse && !([a.uploadId, ...(a.back ? [a.back.uploadId] : []), ...(a.more ?? []).map(m => m.uploadId)].every(id => id && fresh.some(u => u.id === id))) && !a.tooBig) return { ...l, artwork: { kind: 'later' as const, file: a.file } };
      return { ...l, artwork: { ...a, blob: undefined } };
    });
}
function loadCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(CART_KEY); if (!raw) return [];
    const lines = restoreCart(JSON.parse(raw) as SavedCart);
    if (!lines.length) localStorage.removeItem(CART_KEY);
    return lines;
  } catch { return []; }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const uploadsVersion = useUploadsVersion();   // save again when an upload finishes, so its key is kept
  const [cart, setCart] = useState<CartLine[]>(() => connected ? loadCart() : [
    { key: 'seed-1', productId: 101, sel: { qty: '500', size: '9x5', paper: 'st400', sides: 's2', finish: 'round' }, artwork: { kind: 'upload', file: 'bloom-cafe-cards.pdf' } },
  ]);
  // A discount code can arrive in a link (primekw.net/?code=XYZ, e.g. from an email). It is kept on this device until an order uses it.
  const [coupon, setCouponState] = useState<string | null>(() => {
    const fromLink = linkCode();
    if (fromLink) return fromLink;
    try { const s = localStorage.getItem(COUPON_KEY); return s && CODE_RE.test(s) ? s : null; } catch { return null; }
  });
  const setCoupon = useCallback((c: string | null) => {
    setCouponState(c);
    try { if (c) localStorage.setItem(COUPON_KEY, c); else localStorage.removeItem(COUPON_KEY); } catch { /* private mode: the code still works for this visit */ }
  }, []);
  useEffect(() => {
    const c = linkCode();
    if (!c) return;
    setCoupon(c);
    const u = new URL(location.href); u.searchParams.delete('code');
    history.replaceState(null, '', u.pathname + u.search + u.hash);   // take the code out of the address bar so a shared link does not carry it
    const ar = document.documentElement.lang === 'ar';
    window.setTimeout(() => setToast(ar ? `تم حفظ كود الخصم ${c}، وسيُطبَّق عند الدفع.` : `Discount code ${c} saved. It applies at checkout.`), 400);
  }, [setCoupon]);
  // The device keeps a copy, and so does the server (the iPhone app's web view can lose its storage). When the device copy is
  // empty on opening, the server copy is used. Nothing is sent to the server until that first check is done.
  const pending = useRef<PendingOrder | null>(connected ? loadPending() : null);
  const setPending = useCallback((p: PendingOrder | null) => {
    pending.current = p;
    try { if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p)); else localStorage.removeItem(PENDING_KEY); } catch { /* private mode: kept for this visit */ }
    setPendingTick(n => n + 1);   // the server copy of the cart carries it too
  }, []);
  const [pendingTick, setPendingTick] = useState(0);
  const serverChecked = useRef(!connected);
  useEffect(() => {
    if (!connected) return;
    if (cart.length) { serverChecked.current = true; return; }
    let on = true;
    api.get<{ data: SavedCart | null }>('/saved-cart')
      .then(r => { if (on && r.data) { if (!pending.current && r.data.pending) setPending(goodPending(r.data.pending)); const lines = restoreCart(r.data); if (lines.length) setCart(c => (c.length ? c : lines)); } })
      .catch(() => undefined)
      .finally(() => { serverChecked.current = true; });
    return () => { on = false; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const pushTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!connected) return;
    let saved: SavedCart | null = null;
    try {
      const prev = (JSON.parse(localStorage.getItem(CART_KEY) ?? 'null') as SavedCart | null)?.uploads ?? [];
      saved = { at: Date.now(), lines: cart.map(l => ({ ...l, artwork: { ...l.artwork, blob: undefined } })), pending: pending.current, uploads: savedUploads(cart.flatMap(l => [l.artwork.uploadId, l.artwork.back?.uploadId, l.artwork.sides?.uploadId, l.artwork.top?.uploadId, l.artwork.base?.uploadId, ...(l.artwork.more ?? []).map(m => m.uploadId)]), prev) };
      if (!cart.length) localStorage.removeItem(CART_KEY); else localStorage.setItem(CART_KEY, JSON.stringify(saved));
    } catch { /* private mode or full storage: the server copy still works */ }
    if (!serverChecked.current) return;
    const body = saved ?? { at: Date.now(), lines: cart.map(l => ({ ...l, artwork: { ...l.artwork, blob: undefined } })), uploads: [] };
    window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => { void api.post('/saved-cart', { data: body }).catch(() => undefined); }, 700);
  }, [cart, uploadsVersion, pendingTick]);
  const [testCode, setTestCode] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>(connected ? [] : [
    { id: 'home', label: 'Home', governorate: 'hawalli', area: 'Salmiya', block: '10', street: 'Baghdad St', avenue: '3', house: '27', floor: '2', apartment: '5', isDefault: true },
  ]);
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);
  // Live site: the signed-in customer's saved addresses come from their account; signing out forgets them.
  useEffect(() => {
    if (!connected) return;
    if (!user) { setAddresses([]); return; }
    let on = true;
    loadAddresses().then(list => { if (on) setAddresses(list); }).catch(() => undefined);
    return () => { on = false; };
  }, [user?.email]);   // eslint-disable-line react-hooks/exhaustive-deps
  // A returning customer is still signed in: ask the server who the session belongs to.
  useEffect(() => {
    if (!connected) return;
    api.get<{ customer: { name: string | null; email: string; phone: string | null } }>('/me')
      
      .then(r => { pushSignedIn(); return r; })
      .then(r => setUser({ name: r.customer.name || r.customer.email.split('@')[0], email: r.customer.email, phone: (r.customer.phone ?? '').replace(/^\+965/, ''), via: 'email-code' }))
      .catch(() => undefined);
  }, []);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600);
  }, []);

  const orderPaid = useCallback((number: string) => {
    const p = pending.current; if (p?.number !== number) return;
    const stays = (l: CartLine) => !p.keys.includes(l.key);
    try { const s = JSON.parse(localStorage.getItem(CART_KEY) ?? 'null') as SavedCart | null; if (s) localStorage.setItem(CART_KEY, JSON.stringify({ ...s, lines: s.lines.filter(stays), pending: null })); } catch { /* private mode */ }   // at once, in case the page is closing
    setCart(c => c.filter(stays)); setCoupon(null); setPending(null);
  }, [setCoupon, setPending]);
  const checkPending = useCallback(async () => {
    const p = pending.current; if (!p) return null;
    try {
      const { order } = await api.get<{ order: { stage: string; payment: { status: string } | null } }>(`/orders/${encodeURIComponent(p.number)}?token=${encodeURIComponent(p.token)}`);
      if (order.payment && order.payment.status !== 'pending' && order.payment.status !== 'failed') { orderPaid(p.number); return { ...p, paid: true }; }
      if (order.stage === 'cancelled') { setPending(null); return null; }
    } catch (e) { if (e instanceof ApiError && e.status === 404) { setPending(null); return null; } }
    return { ...p, paid: false };
  }, [orderPaid, setPending]);
  // Paid, but the customer came back another way (closed the bank's page, another browser, the app): the cart finds out when it is looked at again.
  useEffect(() => {
    if (!connected) return;
    let last = 0;
    const look = () => { if (document.visibilityState !== 'visible' || !pending.current || Date.now() - last < 5000) return; last = Date.now(); void checkPending(); };
    look(); document.addEventListener('visibilitychange', look); window.addEventListener('pageshow', look);
    return () => { document.removeEventListener('visibilitychange', look); window.removeEventListener('pageshow', look); };
  }, [checkPending]);

  const value = useMemo<Ctx>(() => {
    const subtotal = cart.reduce((s, l) => s + lineView(l).total, 0);
    const discount = coupon ? Math.round(subtotal * (COUPONS[coupon] ?? 0) * 1000) / 1000 : 0;
    return {
      cart, subtotal, coupon, setCoupon, testCode, setTestCode, discount, user, addresses, lastOrder, setLastOrder, toast, showToast,
      add: (p, sel, artwork, custom) => { track('AddToCart', { content_ids: [String(p.id)], content_name: p.name.en, content_type: 'product', currency: 'KWD', value: custom?.total ?? p.tiers[0]?.[1] ?? 0 }); setCart(c => [...c, { key: `${p.id}-${Date.now()}`, productId: p.id, sel: { ...sel }, artwork, custom }]); },
      setBackground: (key, on) => setCart(c => c.map(l => (l.key !== key || !l.custom ? l : { ...l, custom: { ...l.custom, spec: [...l.custom.spec.filter(s => s !== backgroundSpec(true) && s !== backgroundSpec(false)), backgroundSpec(on)], api: { ...l.custom.api, sticker: { ...(l.custom.api?.sticker as object | undefined), background: on } } } }))),
      remove: key => setCart(c => c.filter(l => l.key !== key)),
      clear: () => { setCart([]); setCoupon(null); }, setPending, checkPending, orderPaid,
      signIn: u => { setUser(u); pushSignedIn(); },
      signOut: () => { pushSignedOut(); setUser(null); if (connected) void api.post('/auth/logout', {}).catch(() => undefined); },
      addLines: lines => { const stamp = Date.now(); setCart(c => [...c, ...lines.map((l, i) => ({ ...l, key: `re-${i}-${stamp}` }))]); },
      saveAddress: async a => {
        const ar = document.documentElement.lang === 'ar';
        if (connected && user) {
          const prev = addresses.find(x => x.id === a.id);
          const onlyDefault = prev && serverId(a) && a.isDefault && !prev.isDefault && JSON.stringify({ ...prev, isDefault: true }) === JSON.stringify(a);
          try { setAddresses(onlyDefault ? await defaultOnServer(a) : await saveToServer(a, { name: user.name, phone: user.phone ?? '' }, ar)); }
          catch (e) { throw new Error(errorText(e, ar)); }
          return;
        }
        setAddresses(list => {
          const others = list.filter(x => x.id !== a.id).map(x => (a.isDefault ? { ...x, isDefault: false } : x));
          return [...others, a];
        });
      },
      removeAddress: async id => {
        const a = addresses.find(x => x.id === id);
        if (connected && user && a && serverId(a)) { setAddresses(await removeFromServer(a)); return; }
        setAddresses(list => list.filter(x => x.id !== id));
      },
    };
  }, [cart, coupon, testCode, user, addresses, lastOrder, toast, showToast]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useStore() {
  const c = useContext(C);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}
