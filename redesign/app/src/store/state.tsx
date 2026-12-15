import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { products, type Address, type Product, type Selection, priceOf } from '../shared/data';

export type CartLine = { key: string; productId: number; sel: Selection; artwork: { kind: 'upload' | 'designer' | 'later'; file?: string } };
export type PlacedOrder = { number: string; total: number; method: 'upayments' | 'deema'; lines: CartLine[]; address?: Address; pickup: boolean; email: string };

/** Sign-in is by email (password or a 6-digit email code), plus Sign in with
 *  Apple, which App Store review requires once the store ships as an iOS app.
 *  The phone number is collected for delivery, not for login. */
export type User = { name: string; phone: string; email: string; via: 'email' | 'email-code' | 'apple' };

type Ctx = {
  cart: CartLine[];
  add: (p: Product, sel: Selection, artwork: CartLine['artwork']) => void;
  remove: (key: string) => void;
  clear: () => void;
  subtotal: number;
  coupon: string | null;
  setCoupon: (c: string | null) => void;
  discount: number;
  user: User | null;
  signIn: (u: User) => void;
  signOut: () => void;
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
export const COUPONS: Record<string, number> = { PRIME10: 0.1, WELCOME5: 0.05 };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartLine[]>(() => [
    { key: 'seed-1', productId: 101, sel: { qty: '500', size: '9x5', paper: 'st400', sides: 's2', finish: 'round' }, artwork: { kind: 'upload', file: 'bloom-cafe-cards.pdf' } },
  ]);
  const [coupon, setCoupon] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([
    { id: 'home', label: 'Home', governorate: 'hawalli', area: 'Salmiya', block: '10', street: 'Baghdad St', avenue: '3', house: '27', floor: '2', apartment: '5', isDefault: true },
  ]);
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600);
  }, []);

  const value = useMemo<Ctx>(() => {
    const subtotal = cart.reduce((s, l) => s + priceOf(productById(l.productId), l.sel).total, 0);
    const discount = coupon ? Math.round(subtotal * (COUPONS[coupon] ?? 0) * 1000) / 1000 : 0;
    return {
      cart, subtotal, coupon, setCoupon, discount, user, addresses, lastOrder, setLastOrder, toast, showToast,
      add: (p, sel, artwork) => setCart(c => [...c, { key: `${p.id}-${Date.now()}`, productId: p.id, sel: { ...sel }, artwork }]),
      remove: key => setCart(c => c.filter(l => l.key !== key)),
      clear: () => { setCart([]); setCoupon(null); },
      signIn: u => setUser(u),
      signOut: () => setUser(null),
      saveAddress: a => setAddresses(list => {
        const others = list.filter(x => x.id !== a.id).map(x => (a.isDefault ? { ...x, isDefault: false } : x));
        return [...others, a];
      }),
      removeAddress: id => setAddresses(list => list.filter(x => x.id !== id)),
    };
  }, [cart, coupon, user, addresses, lastOrder, toast, showToast]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useStore() {
  const c = useContext(C);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}
