import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { go } from '../shared/router';
import { orders as seedOrders, products as seedProducts, stageLabel, stageTone, type Order, type Product, type Stage } from '../shared/data';

/* ---------- admin state: orders and products are editable in the session ---------- */
/** Staff roles. Employee: check orders, move them through stages and finalize
 *  them. No adding or deleting anything, no refunds, no money figures. */
export type Role = 'owner' | 'employee';
export type Perm = 'orders.update' | 'orders.cancel' | 'products.edit' | 'customers' | 'offers' | 'reports' | 'revenue' | 'settings';
const ROLE_PERMS: Record<Role, Perm[]> = {
  owner: ['orders.update', 'orders.cancel', 'products.edit', 'customers', 'offers', 'reports', 'revenue', 'settings'],
  employee: ['orders.update'],
};
type Ctx = {
  role: Role;
  setRole: (r: Role) => void;
  can: (p: Perm) => boolean;
  orders: Order[];
  moveOrder: (id: number, stage: Stage) => void;
  patchOrder: (id: number, patch: Partial<Order>) => void;
  products: Product[];
  saveProduct: (p: Product) => void;
  toast: string | null;
  notify: (m: string) => void;
};
const AdminCtx = createContext<Ctx | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [orders, setOrders] = useState(seedOrders);
  const [products, setProducts] = useState(seedProducts);
  const [toast, setToast] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('owner');
  const notify = useCallback((m: string) => { setToast(m); window.setTimeout(() => setToast(t => (t === m ? null : t)), 2600); }, []);
  const value = useMemo<Ctx>(() => ({
    role, setRole, can: (p: Perm) => ROLE_PERMS[role].includes(p),
    orders, products, toast, notify,
    moveOrder: (id, stage) => setOrders(list => list.map(o => (o.id === id ? { ...o, stage, proof: stage === 'proof' ? 'sent' : stage === 'approved' ? 'approved' : o.proof } : o))),
    patchOrder: (id, patch) => setOrders(list => list.map(o => (o.id === id ? { ...o, ...patch } : o))),
    saveProduct: p => setProducts(list => (list.some(x => x.id === p.id) ? list.map(x => (x.id === p.id ? p : x)) : [p, ...list])),
  }), [role, orders, products, toast, notify]);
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
  const { toast } = useAdmin();
  return <div className="toast-w" aria-live="polite"><AnimatePresence>{toast && <motion.div className="toast" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>{toast}</motion.div>}</AnimatePresence></div>;
}

/** Kuwait WhatsApp deep link from a +965 number. */
export const waLink = (phone: string, text = '') => `https://wa.me/${phone.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

export function hoursAgo(iso: string) {
  const ref = Date.UTC(2026, 11, 15, 10, 0);
  return Math.max(0, Math.round((ref - new Date(iso).getTime()) / 3600e3));
}
