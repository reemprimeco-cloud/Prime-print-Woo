import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, connected } from '../shared/api';
import { track } from '../shared/track';
import type { L10n } from '../shared/i18n';
import { products, type Address, type Product, type Selection, priceOf } from '../shared/data';

/** `custom` carries a price calculated outside the option matrix (paper bags). */
export type CartLine = { key: string; productId: number; sel: Selection; artwork: { kind: 'upload' | 'designer' | 'later'; file?: string; blob?: File; tooBig?: number; uploadId?: string }; custom?: { total: number; qty: number; spec: (string | L10n)[]; api?: Record<string, unknown> } };
export type ReorderResponse = { lines: { line: { productId: number; qty: number; [k: string]: unknown }; total: number; qty: number; spec: { value: L10n }[] | null }[]; skipped: { name: L10n; reason: string }[] };
export type PlacedOrder = { number: string; total: number; method: 'upayments' | 'deema'; lines: CartLine[]; address?: Address; pickup: boolean; email: string; accessToken?: string; test?: boolean; uploadFailed?: string[]; sendLater?: string[] };

/** Sign-in is by email (password or a 6-digit email code), plus Sign in with
 *  Apple, which App Store review requires once the store ships as an iOS app.
 *  The phone number is collected for delivery, not for login. */
export type User = { name: string; phone: string; email: string; via: 'email' | 'email-code' | 'apple' };

type Ctx = {
  cart: CartLine[];
  add: (p: Product, sel: Selection, artwork: CartLine['artwork'], custom?: CartLine['custom']) => void;
  remove: (key: string) => void;
  clear: () => void;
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
  /** Put the lines of an old order back in the cart at today's prices. Resolves to what was added and what could not be. */
  reorder: (number: string, token?: string) => Promise<{ added: number; skipped: ReorderResponse['skipped'] }>;
  addresses: Address[];
  saveAddress: (a: Address) => void;
  removeAddress: (id: string) => void;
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

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>(() => connected ? [] : [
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
  const [testCode, setTestCode] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>(connected ? [] : [
    { id: 'home', label: 'Home', governorate: 'hawalli', area: 'Salmiya', block: '10', street: 'Baghdad St', avenue: '3', house: '27', floor: '2', apartment: '5', isDefault: true },
  ]);
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);
  // A returning customer is still signed in: ask the server who the session belongs to.
  useEffect(() => {
    if (!connected) return;
    api.get<{ customer: { name: string | null; email: string; phone: string | null } }>('/me')
      .then(r => setUser({ name: r.customer.name || r.customer.email.split('@')[0], email: r.customer.email, phone: (r.customer.phone ?? '').replace(/^\+965/, ''), via: 'email-code' }))
      .catch(() => undefined);
  }, []);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600);
  }, []);

  const value = useMemo<Ctx>(() => {
    const subtotal = cart.reduce((s, l) => s + lineView(l).total, 0);
    const discount = coupon ? Math.round(subtotal * (COUPONS[coupon] ?? 0) * 1000) / 1000 : 0;
    return {
      cart, subtotal, coupon, setCoupon, testCode, setTestCode, discount, user, addresses, lastOrder, setLastOrder, toast, showToast,
      add: (p, sel, artwork, custom) => { track('AddToCart', { content_ids: [String(p.id)], content_name: p.name.en, content_type: 'product', currency: 'KWD', value: custom?.total ?? p.tiers[0]?.[1] ?? 0 }); setCart(c => [...c, { key: `${p.id}-${Date.now()}`, productId: p.id, sel: { ...sel }, artwork, custom }]); },
      remove: key => setCart(c => c.filter(l => l.key !== key)),
      clear: () => { setCart([]); setCoupon(null); },
      signIn: u => setUser(u),
      signOut: () => { setUser(null); if (connected) void api.post('/auth/logout', {}).catch(() => undefined); },
      reorder: async (number, token) => {
        const r = await api.post<ReorderResponse>(`/orders/${encodeURIComponent(number)}/reorder${token ? `?token=${encodeURIComponent(token)}` : ''}`, {});
        const stamp = Date.now();
        setCart(c => [...c, ...r.lines.map((l, i) => {
          const { productId, qty: _q, ...rest } = l.line;
          return { key: `re-${number}-${i}-${stamp}`, productId, sel: { qty: String(l.qty) }, artwork: { kind: 'later' as const }, custom: { total: l.total, qty: l.qty, spec: (l.spec ?? []).map(s => s.value), api: rest } };
        })]);
        return { added: r.lines.length, skipped: r.skipped };
      },
      saveAddress: a => setAddresses(list => {
        const others = list.filter(x => x.id !== a.id).map(x => (a.isDefault ? { ...x, isDefault: false } : x));
        return [...others, a];
      }),
      removeAddress: id => setAddresses(list => list.filter(x => x.id !== id)),
    };
  }, [cart, coupon, testCode, user, addresses, lastOrder, toast, showToast]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useStore() {
  const c = useContext(C);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}
