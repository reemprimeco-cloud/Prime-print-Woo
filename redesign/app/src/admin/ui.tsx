import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dropPushOnThisDevice } from './push';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { go } from '../shared/router';
import { categories as sharedCategories, customers as seedCustomers, orders as seedOrders, products as seedProducts, stageLabel, stageTone, type Customer, type Order, type Product, type Stage } from '../shared/data';
import { api, ApiError, connected } from '../shared/api';
import { fromBoard, type Board } from './live';

/* ---------- admin state: orders and products are editable in the session ---------- */
/** Staff roles. Employee: check orders, move them through stages and finalize
 *  them. No adding or deleting anything, no refunds, no money figures. */
export type Role = 'owner' | 'employee';
export type Perm = 'orders.update' | 'orders.cancel' | 'orders.override' | 'products.edit' | 'customers' | 'offers' | 'reports' | 'revenue' | 'settings';
const ROLE_PERMS: Record<Role, Perm[]> = {
  owner: ['orders.update', 'orders.cancel', 'orders.override', 'products.edit', 'customers', 'offers', 'reports', 'revenue', 'settings'],
  employee: ['orders.update'],
};
export type BulkSet = { status?: Product['status']; category?: string | null; inStock?: boolean; readyMade?: boolean; addTags?: string[]; removeTags?: string[] };
type StaffProduct = { tags?: string[]; id: number; slug: string; status: Product['status']; kind: 'simple' | 'variable' | 'digital'; inStock: boolean; stockQty?: number | null; name: { en: string; ar: string }; short: { en: string; ar: string }; description?: { en: string; ar: string }; category: string | null; turnaround: number; readyOn?: string | null; pack?: number | null; packUnit?: 'set' | 'cup' | null; packIn?: 'carton' | null; designer: boolean; upload?: boolean; later?: boolean; allowArtwork?: boolean; readyMade?: boolean; proof: boolean; arStatus: Product['arStatus']; sold: number; tiers: [number, number][]; images: string[]; pricingModel?: string; oldSlugs?: string[]; sale?: Product['sale'];
  options?: { key: string; label: { en: string; ar: string }; values: { key: string; label: { en: string; ar: string }; mult: number; add: number; unit?: number; isDefault: boolean; image: string | null; tiers: [number, number][] | null; details: { en: string; ar: string } | null }[] }[] };
const fromStaffProduct = (p: StaffProduct): Product => ({
  id: p.id, slug: p.slug, cat: p.category ?? '', name: p.name, short: p.short, desc: p.description, images: p.images, tiers: p.tiers.length ? p.tiers : [[1, 0]], pricingModel: p.pricingModel, oldSlugs: p.oldSlugs, sale: p.sale ?? null,
  options: (p.options ?? []).map(g => ({ id: g.key, label: g.label.en, labelAr: g.label.ar, values: g.values.map(v => ({ id: v.key, label: v.label.en, labelAr: v.label.ar, ...(v.mult !== 1 ? { mult: v.mult } : {}), ...(v.add ? { add: v.add } : {}), ...(v.unit ? { unit: v.unit } : {}), ...(v.isDefault ? { isDefault: true } : {}), ...(v.image ? { image: v.image } : {}), ...(v.tiers?.length ? { tiers: v.tiers.map(t => [Number(t[0]), Number(t[1])] as [number, number]) } : {}), ...(v.details ? { details: v.details } : {}) })) })), turnaround: p.turnaround, readyOn: p.readyOn ?? undefined, pack: p.pack ?? undefined, packUnit: p.packUnit ?? undefined, packIn: p.packIn ?? undefined, proof: p.proof, designer: p.designer, upload: p.upload !== false, later: p.later !== false, allowArtwork: p.allowArtwork || undefined, readyMade: p.readyMade || undefined,
  status: p.status, stock: p.inStock ? 'in' : 'out', stockQty: p.stockQty ?? undefined, sold: p.sold, arStatus: p.arStatus, kind: p.kind, tags: p.tags ?? [],
});
type Driver = { id: number; name: string; phone: string };
type Ctx = {
  /** connected: talks to the server (login, real orders). Otherwise everything is sample data. */
  live: boolean;
  session: 'loading' | 'out' | 'in';
  staffName: string;
  signIn: (email: string, password: string, remember?: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  role: Role;
  setRole: (r: Role) => void;
  can: (p: Perm) => boolean;
  orders: Order[];
  customers: Customer[];
  customerOf: (o: Order) => Customer;
  drivers: Driver[];
  loadError: string | null;
  refresh: () => Promise<void>;
  /** Each action resolves true when it worked. Errors are shown as a toast. */
  /** `override`: the owner skips the checks (file, proof, payment, driver) and says why. */
  moveOrder: (id: number, stage: Stage, override?: { note: string }) => Promise<boolean>;
  /** Moves shown at once but sent after a few seconds, so a mistap can be undone before the customer hears about it. */
  queueMoves: (moves: { id: number; to: Stage }[], message: string) => void;
  undoMoves: () => void;
  undo: { message: string; until: number } | null;
  patchOrder: (id: number, patch: Partial<Order>) => void;
  addNote: (id: number, text: string) => Promise<boolean>;
  assignDriver: (id: number, driverId?: number) => Promise<boolean>;
  sendProof: (id: number, fileName: string) => Promise<boolean>;
  cancelOrder: (id: number, reason: string) => Promise<boolean>;
  markPaid: (id: number, note: string) => Promise<boolean>;
  products: Product[];
  saveProduct: (p: Product) => void;
  /** Show or hide a product without deleting it. Resolves true when it worked. */
  setProductStatus: (id: number, status: Product['status']) => Promise<boolean>;
  /** One change on many products. Resolves to how many changed, or null when it failed. */
  bulkProducts: (ids: number[], set: BulkSet) => Promise<number | null>;
  /** Owner only, connected store only. Each resolves true when the server deleted it. */
  removeProducts: (ids: number[]) => Promise<boolean>;
  removeOrder: (id: number) => Promise<boolean>;
  /** New orders this staff member has not opened yet (the number on the Orders tab and the app icon). */
  unseen: number;
  markSeen: (id: number) => void;
  eraseCustomer: (email: string) => Promise<boolean>;
  toast: string | null;
  notify: (m: string) => void;
};
const AdminCtx = createContext<Ctx | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [orders, setOrders] = useState<Order[]>(connected ? [] : seedOrders);
  const [customers, setCustomers] = useState<Customer[]>(connected ? [] : seedCustomers);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [products, setProducts] = useState<Product[]>(connected ? [] : seedProducts);
  const [toast, setToast] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ ids: number[]; message: string; until: number } | null>(null);
  /** Stage moves waiting out their undo window: order id → where it was and where it is going. */
  const pending = useRef(new Map<number, { from: Stage; to: Stage; timer: number }>());
  const undoIds = useRef<number[]>([]);   // the moves the Undo button on screen takes back
  const [role, setRole] = useState<Role>('owner');
  const [session, setSession] = useState<'loading' | 'out' | 'in'>(connected ? 'loading' : 'in');
  const [staffName, setStaffName] = useState('Reem');
  const [loadError, setLoadError] = useState<string | null>(null);
  const notify = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600); }, []);

  /** Orders opened on this device whose "seen" may not have reached the server yet, so a refresh in between cannot bring the count back. */
  const seenHere = useRef(new Set<number>());
  const loading = useRef<Promise<void> | null>(null);
  const refresh = useCallback((): Promise<void> => {
    if (!connected) return Promise.resolve();
    if (loading.current) return loading.current;   // one request at a time; callers share it
    const run = (async () => { try {
      const b = await api.get<Board>('/staff/board');
      const m = fromBoard(b);
      setOrders(m.orders.map(o => {
        const p = pending.current.get(o.id);
        const seen = seenHere.current.has(o.id) ? { ...o, seen: true } : o;
        return p ? { ...seen, stage: p.to } : seen;   // a move still in its undo window keeps showing where it is going
      })); setCustomers(m.customers); setDrivers(b.drivers); setLoadError(null);
      const [cats, prods] = await Promise.all([
        api.get<{ categories: { id: string; name: { en: string; ar: string }; img: string | null; count: number }[] }>('/categories?fresh=1'),
        api.get<{ products: StaffProduct[] }>('/staff/products').catch(() => null),
      ]);
      sharedCategories.splice(0, sharedCategories.length, ...cats.categories.map(c => ({ id: c.id, name: c.name, img: c.img ?? '', count: c.count })));
      if (prods) setProducts(prods.products.map(fromStaffProduct));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSession('out');
      else setLoadError(e instanceof Error ? e.message : 'Could not load orders');
    } })();
    loading.current = run.finally(() => { loading.current = null; });
    return loading.current;
  }, []);
  useEffect(() => {
    if (!connected) return;
    api.get<{ staff: { name: string; role: Role } }>('/staff/me')
      .then(r => { setStaffName(r.staff.name); setRole(r.staff.role); setSession('in'); return refresh(); })
      .catch(() => setSession('out'));
  }, [refresh]);
  useEffect(() => {
    if (!connected || session !== 'in') return;
    // Keep the screen current: every 15 s while it is on screen, at once when the app comes back to the front, and when an order alert arrives.
    const now = () => { if (document.visibilityState === 'visible') void refresh(); };
    const id = window.setInterval(now, 15000);
    document.addEventListener('visibilitychange', now);
    window.addEventListener('focus', now);
    window.addEventListener('online', now);
    const onSw = (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === 'order-alert') void refresh(); };
    navigator.serviceWorker?.addEventListener('message', onSw);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('focus', now);
      window.removeEventListener('online', now);
      navigator.serviceWorker?.removeEventListener('message', onSw);
    };
  }, [session, refresh]);

  // Orders move to In production by themselves once Prime Flow has them, so "new" here means not opened yet, at any open stage.
  const unseen = useMemo(() => orders.filter(o => !o.seen && !['delivered', 'cancelled', 'failed'].includes(o.stage)).length, [orders]);
  // The number on the Home Screen icon follows the same count.
  useEffect(() => {
    if (!connected || session !== 'in') return;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try { void (unseen ? nav.setAppBadge?.(unseen) : nav.clearAppBadge?.())?.catch(() => undefined); } catch { /* not supported here */ }
  }, [unseen, session]);

  const markSeen = useCallback((id: number) => {
    if (seenHere.current.has(id)) return;
    seenHere.current.add(id);
    let number = '';
    setOrders(list => list.map(o => { if (o.id !== id) return o; number = o.number; return o.seen ? o : { ...o, seen: true }; }));
    if (!connected) return;
    api.post(`/staff/orders/${id}/seen`, {}).catch(() => { seenHere.current.delete(id); });
    // Take this order's alert off the lock screen / notification centre too.
    void navigator.serviceWorker?.getRegistration().then(reg => reg?.getNotifications()).then(list => {
      for (const n of list ?? []) if (number && n.tag === number) n.close();
    }).catch(() => undefined);
  }, []);

  const proofFor = (o: Order, stage: Stage): Order['proof'] => (stage === 'proof' ? 'sent' : stage === 'approved' ? 'approved' : o.proof);
  const setStage = useCallback((id: number, stage: Stage) => setOrders(list => list.map(o => (o.id === id ? { ...o, stage, proof: proofFor(o, stage) } : o))), []);
  const UNDO_MS = 6000;

  const commitMove = useCallback(async (id: number) => {
    const p = pending.current.get(id);
    if (!p) return;
    window.clearTimeout(p.timer);
    pending.current.delete(id);
    setUndo(u => (u && u.ids.every(x => !pending.current.has(x)) ? null : u));
    if (!connected) return;
    try { await api.post(`/staff/orders/${id}/advance`, { expectedStage: p.from, to: p.to }); }
    catch (e) {
      setStage(id, p.from);
      if (e instanceof ApiError && e.status === 401) setSession('out');
      notify(e instanceof Error ? e.message : 'Could not move the order');
    }
    void refresh();
  }, [refresh, notify, setStage]);

  const queueMoves = useCallback((moves: { id: number; to: Stage }[], message: string) => {
    const ids: number[] = [];
    for (const m of moves) {
      const o = orders.find(x => x.id === m.id);
      if (!o || o.stage === m.to) continue;
      const prev = pending.current.get(m.id);
      if (prev) window.clearTimeout(prev.timer);
      const from = prev ? prev.from : o.stage;   // moving again inside the window still starts from the stage the server knows
      pending.current.set(m.id, { from, to: m.to, timer: window.setTimeout(() => { void commitMove(m.id); }, UNDO_MS) });
      setStage(m.id, m.to);
      ids.push(m.id);
    }
    if (ids.length) { undoIds.current = ids; setToast(null); setUndo({ ids, message, until: Date.now() + UNDO_MS }); }
  }, [orders, commitMove, setStage]);

  const undoMoves = useCallback(() => {
    for (const id of undoIds.current) {
      const p = pending.current.get(id);
      if (!p) continue;
      window.clearTimeout(p.timer);
      pending.current.delete(id);
      setStage(id, p.from);
    }
    undoIds.current = [];
    setUndo(null);
  }, [setStage]);

  // Leaving the app or signing out must not lose a move the person meant: send whatever is waiting.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') for (const id of [...pending.current.keys()]) void commitMove(id); };
    const flushAll = () => { for (const id of [...pending.current.keys()]) void commitMove(id); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flushAll);
    return () => { document.removeEventListener('visibilitychange', flush); window.removeEventListener('pagehide', flushAll); };
  }, [commitMove]);

  /** Run a server action, then reload the board so the screen shows what the server now says. */
  const act = useCallback(async (path: string, body: unknown): Promise<boolean> => {
    try { await api.post(path, body); await refresh(); return true; }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) setSession('out');
      notify(e instanceof Error ? e.message : 'Something went wrong');
      if (e instanceof ApiError && (e.code === 'STALE_STAGE' || e.status === 409)) void refresh();
      return false;
    }
  }, [refresh, notify]);

  const value = useMemo<Ctx>(() => {
    const orderById = (id: number) => orders.find(o => o.id === id);
    const fallback: Customer = { id: 0, name: 'Customer', nameAr: 'عميل', phone: '', email: '', whatsapp: false, orders: 0, spent: 0, since: '', governorate: '', addresses: [{ id: 'a0', label: '', governorate: '', area: '', block: '', street: '', house: '', isDefault: true }] };
    return {
      live: connected, session, staffName, role, setRole, can: (p: Perm) => ROLE_PERMS[role].includes(p),
      signIn: async (email, password, remember = true) => {
        const r = await api.post<{ staff: { name: string; role: Role } }>('/staff/login', { email, password, remember });
        setStaffName(r.staff.name); setRole(r.staff.role); setSession('in'); await refresh();
      },
      signOut: async () => { await dropPushOnThisDevice(); try { await api.post('/staff/logout', {}); } catch { /* the cookie is cleared on the next 401 anyway */ } setOrders([]); setCustomers([]); setSession('out'); },
      orders, customers, drivers, loadError, refresh, products, toast, notify, unseen, markSeen, queueMoves, undoMoves, undo: undo ? { message: undo.message, until: undo.until } : null,
      customerOf: o => {   // the person, with the name and phone this very order has
        const c = customers.find(x => x.id === o.customerId) ?? customers[0] ?? fallback;
        return o.contact ? { ...c, name: o.contact.name, nameAr: o.contact.name, phone: o.contact.phone } : c;
      },
      moveOrder: async (id, stage, override) => {
        if (!connected) { setOrders(list => list.map(o => (o.id === id ? { ...o, stage, proof: stage === 'proof' ? 'sent' : stage === 'approved' ? 'approved' : o.proof } : o))); return true; }
        if (pending.current.has(id)) await commitMove(id);   // a move still in its undo window goes first, so the server is at the stage we send
        const o = orderById(id); if (!o) return false;
        return act(`/staff/orders/${id}/advance`, { expectedStage: o.stage, to: stage, ...(override ? { override: true, note: override.note } : {}) });
      },
      patchOrder: (id, patch) => setOrders(list => list.map(o => (o.id === id ? { ...o, ...patch } : o))),
      addNote: async (id, text) => {
        if (!connected) { setOrders(list => list.map(o => (o.id === id ? { ...o, notes: [...o.notes, { by: 'Reem', at: new Date().toISOString(), text }] } : o))); return true; }
        return act(`/staff/orders/${id}/notes`, { text });
      },
      assignDriver: async (id, driverId) => {
        if (!connected) { setOrders(list => list.map(o => (o.id === id ? { ...o, stage: 'delivery', shipping: { ...o.shipping, tracking: `DL-${id}`, driver: 'Mohammed A.', eta: '40' } } : o))); return true; }
        if (driverId == null) { notify('Choose a driver first'); return false; }
        const ok = await act(`/staff/orders/${id}/driver`, { driverId });
        return ok;
      },
      sendProof: async (id, fileName) => {
        if (!connected) { setOrders(list => list.map(o => (o.id === id ? { ...o, proof: 'sent', stage: 'proof' } : o))); return true; }
        return act(`/staff/orders/${id}/proof`, { storageKey: `proofs/${id}/${fileName}` });
      },
      cancelOrder: async (id, reason) => {
        if (!connected) { setOrders(list => list.map(o => (o.id === id ? { ...o, stage: 'cancelled', payment: { ...o.payment, status: 'refunded' } } : o))); return true; }
        return act(`/staff/orders/${id}/cancel`, { reason });
      },
      markPaid: async (id, note) => act(`/staff/orders/${id}/payment`, { note }),
      removeProducts: async ids => act('/staff/products/delete', { ids }),
      removeOrder: async id => { try { await api.del(`/staff/orders/${id}`); await refresh(); return true; } catch (e) { notify(e instanceof Error ? e.message : 'Could not delete'); return false; } },
      eraseCustomer: async email => act('/staff/customers/erase', { email }),
      bulkProducts: async (ids, set) => {
        const apply = (x: Product): Product => ({
          ...x, ...(set.status ? { status: set.status } : {}), ...(set.category !== undefined ? { cat: set.category ?? '' } : {}), ...(set.inStock !== undefined ? { stock: set.inStock ? 'in' as const : 'out' as const } : {}), ...(set.readyMade !== undefined ? { readyMade: set.readyMade } : {}),
          tags: [...new Set([...(x.tags ?? []), ...(set.addTags ?? [])])].filter(g => !(set.removeTags ?? []).includes(g)).sort(),
        });
        if (!connected) { setProducts(list => list.map(x => (ids.includes(x.id) ? apply(x) : x))); return ids.length; }
        try { const r = await api.post<{ changed: number }>('/staff/products/bulk', { ids, set }); setProducts(list => list.map(x => (ids.includes(x.id) ? apply(x) : x))); return r.changed; }
        catch (e) { notify(e instanceof Error ? e.message : 'Something went wrong'); return null; }
      },
      setProductStatus: async (id, status) => {
        if (!connected) { setProducts(list => list.map(x => (x.id === id ? { ...x, status } : x))); return true; }
        try { await api.post(`/staff/products/${id}/status`, { status }); setProducts(list => list.map(x => (x.id === id ? { ...x, status } : x))); return true; }
        catch (e) { notify(e instanceof Error ? e.message : 'Something went wrong'); return false; }
      },
      saveProduct: p => setProducts(list => (list.some(x => x.id === p.id) ? list.map(x => (x.id === p.id ? p : x)) : [p, ...list])),
    };
  }, [role, orders, customers, drivers, products, toast, notify, session, staffName, loadError, refresh, act, unseen, markSeen, queueMoves, undoMoves, undo, commitMove]);
  return <AdminCtx.Provider value={value}>{children}</AdminCtx.Provider>;
}
export function useAdmin() { const c = useContext(AdminCtx); if (!c) throw new Error('useAdmin outside provider'); return c; }

/* ---------- theme: light / dark / system, honouring a host data-theme ---------- */
export type Theme = 'light' | 'dark' | 'system';
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try { const v = localStorage.getItem('prime-admin-theme'); if (v === 'light' || v === 'dark') return v; } catch { /* ignore */ }
    return 'system';
  });
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    try { localStorage.setItem('prime-admin-theme', theme); } catch { /* ignore */ }
  }, [theme]);
  return [theme, setTheme] as const;
}

/* ---------- primitives ---------- */
export function A({ to, children, className, ...rest }: { to: string; children: ReactNode; className?: string } & Record<string, unknown>) {
  return <a href={`#/${to}`} className={className} onClick={e => { e.preventDefault(); go(to); }} {...rest}>{children}</a>;
}

export function StagePill({ s }: { s: Stage }) {
  const { tx } = useLang();
  return <span className={`pill ${stageTone[s]}`}><i />{tx(stageLabel[s])}</span>;
}

export function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'danger' | 'info' | 'muted'; children: ReactNode }) {
  return <span className={`pill ${tone}`}><i />{children}</span>;
}

export function Card({ title, action, children, className = '', pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && <header className="card-h"><h2>{title}</h2>{action}</header>}
      <div className={pad ? 'card-b' : ''}>{children}</div>
    </section>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return <div className="phead"><div><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>{actions && <div className="phead-a">{actions}</div>}</div>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; n?: number }[] }) {
  return (
    <div className="tabs" role="tablist">
      {items.map(i => (
        <button key={i.id} type="button" role="tab" aria-selected={value === i.id} className={value === i.id ? 'on' : ''} onClick={() => onChange(i.id)}>
          {i.label}{i.n !== undefined && <span className="tab-n num">{i.n}</span>}
          {value === i.id && <motion.i layoutId="tabline" className="tab-line" />}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, sub }: { checked: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <label className="toggle">
      <span><b>{label}</b>{sub && <small className="muted">{sub}</small>}</span>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="sw" aria-hidden />
    </label>
  );
}

/** A confirmation inside the page (browser confirm() boxes are blocked in some phone browsers). */
export function ConfirmModal({ open, title, body, confirmLabel, busy = false, busyLabel, cancelLabel, tone = 'danger', onConfirm, onClose }: { open: boolean; title: string; body: ReactNode; confirmLabel: string; busy?: boolean; busyLabel?: string; cancelLabel?: string; tone?: 'danger' | 'primary'; onConfirm: () => void; onClose: () => void }) {
  const { t } = useLang();
  return (
    <Modal open={open} onClose={onClose} title={title} footer={<><button type="button" className="btn ghost" onClick={onClose}>{cancelLabel ?? t('Keep', 'إبقاء')}</button><button type="button" className={`btn ${tone}`} disabled={busy} aria-busy={busy} onClick={onConfirm}>{busy ? (busyLabel ?? t('Working…', 'جارٍ التنفيذ…')) : confirmLabel}</button></>}>
      <div>{body}</div>
    </Modal>
  );
}

export function Modal({ open, onClose, title, children, wide = false, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const { t } = useLang();
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} initial={{ opacity: 0, y: 24, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: .22 }}>
            <header className="modal-h"><h2>{title}</h2><button type="button" className="ibtn" onClick={onClose} aria-label={t('Close', 'إغلاق')}><X size={18} /></button></header>
            <div className="modal-b">{children}</div>
            {footer && <footer className="modal-f">{footer}</footer>}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export function Field({ label, children, hint, wide }: { label: string; children: ReactNode; hint?: string; wide?: boolean }) {
  return <label className={`fld ${wide ? 'wide' : ''}`}><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</label>;
}

export function Toast() {
  const { toast, undo, undoMoves } = useAdmin();
  const { t } = useLang();
  return (
    <div className="toast-w" aria-live="polite">
      <AnimatePresence mode="popLayout">
        {undo ? (
          <motion.div key={`u${undo.until}`} className="toast undo" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <span>{undo.message}</span>
            <button type="button" className="toast-act" onClick={undoMoves}>{t('Undo', 'تراجع')}</button>
            <span className="toast-time" aria-hidden style={{ animationDuration: `${Math.max(0, undo.until - Date.now())}ms` }} />
          </motion.div>
        ) : toast && <motion.div key="t" className="toast" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

/** Kuwait WhatsApp deep link from a +965 number. */
export const waLink = (phone: string, text = '') => `https://wa.me/${phone.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

export function hoursAgo(iso: string) {
  const ref = connected ? Date.now() : Date.UTC(2026, 11, 15, 10, 0);
  return Math.max(0, Math.round((ref - new Date(iso).getTime()) / 3600e3));
}
