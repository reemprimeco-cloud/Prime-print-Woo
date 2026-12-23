import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { useLang, useMoney } from '../shared/i18n';
import { go } from '../shared/router';
import { categories, fromPrice, img, products } from '../shared/data';
import { searchProducts } from './search';
import { A } from './ui';

const SHOWN = 8;
/** The search opened from the header or the menu: results while typing, Enter for the full list in the shop. */
export default function SearchBox({ onClose }: { onClose: () => void }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const [q, setQ] = useState('');
  const [back] = useState(() => document.activeElement as HTMLElement | null);   // where the focus returns
  const box = useRef<HTMLDivElement>(null);
  const live = useMemo(() => products.filter(p => p.status === 'published'), []);
  const found = useMemo(() => searchProducts(live, categories, q), [live, q]);
  const typed = q.trim(), list = typed ? found.slice(0, SHOWN) : [...live].sort((a, b) => b.sold - a.sold).slice(0, 5);
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', esc); addEventListener('hashchange', onClose);
    return () => { removeEventListener('keydown', esc); removeEventListener('hashchange', onClose); back?.focus?.({ preventScroll: true }); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const all = () => { if (!typed) return; const to = `shop?q=${encodeURIComponent(typed)}`; if (location.hash === `#/${to}`) onClose(); else go(to); };
  const keys = (e: KeyboardEvent) => {   // up and down move through the results; Tab stays inside
    const els = [...(box.current?.querySelectorAll<HTMLElement>('input, a, button') ?? [])], i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Tab' && els.length) { if (e.shiftKey && i <= 0) { e.preventDefault(); els[els.length - 1].focus(); } else if (!e.shiftKey && i === els.length - 1) { e.preventDefault(); els[0].focus(); } }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('.sr-row') ?? [])], r = rows.indexOf(document.activeElement as HTMLElement); e.preventDefault();
    if (e.key === 'ArrowDown') rows[Math.min(rows.length - 1, r + 1)]?.focus(); else if (r <= 0) box.current?.querySelector('input')?.focus(); else rows[r - 1].focus();
  };
  return (
    <>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .15 }} onClick={onClose} />
      <motion.div ref={box} className="sbox" role="dialog" aria-modal="true" aria-label={t('Search', 'بحث')} onKeyDown={keys} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: .18 }}>
        <form className="sbox-h" role="search" onSubmit={e => { e.preventDefault(); all(); }}>
          <label className="search"><Search size={18} aria-hidden /><input autoFocus type="search" enterKeyHint="search" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search products', 'ابحث عن منتج')} aria-label={t('Search products', 'ابحث عن منتج')} /></label>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('Close', 'إغلاق')}><X size={20} /></button>
        </form>
        <div className="sbox-b" onClick={e => { if ((e.target as HTMLElement).closest('a')) onClose(); }}>
          <p className="muted small" role="status">{!typed ? t('Most popular', 'الأكثر طلباً') : found.length ? t(`Results: ${found.length}`, `النتائج: ${found.length}`) : t('Nothing found. Try another word, or see all products.', 'لم نجد نتائج. جرّب كلمة أخرى أو تصفّح كل المنتجات.')}</p>
          {list.map(p => { const c = categories.find(x => x.id === p.cat); return (
            <A key={p.id} to={`product/${p.slug}`} className="sr-row"><img src={img(p.images[0])} alt="" loading="lazy" />
              <span><b>{tx(p.name)}</b>{c && <small className="muted">{tx(c.name)}</small>}</span>
              <span className="sr-p num">{p.noPrice ? t('Ask for price', 'اطلب السعر') : money(fromPrice(p))}</span></A>); })}
          {typed && found.length > SHOWN && <button type="button" className="btn ghost block" onClick={all}>{t(`Show all ${found.length} results`, `عرض كل النتائج (${found.length})`)}</button>}
          {typed && !found.length && <A to="shop" className="btn ghost block">{t('All products', 'كل المنتجات')}</A>}
        </div>
      </motion.div>
    </>
  );
}
