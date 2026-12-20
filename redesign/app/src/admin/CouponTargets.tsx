import { useMemo, useState } from 'react';
import { GripVertical, Plus, Search, X } from 'lucide-react';
import { useLang } from '../shared/i18n';

export type Scope = 'all' | 'include' | 'exclude';
type L = { en: string; ar: string };
export type Targets = { categories: { id: number; name: L; products: number }[]; products: { id: number; name: L; categoryId: number | null; status: string }[] };
type Item = { kind: 'c' | 'p'; id: number };
const keyOf = (i: Item) => `${i.kind}${i.id}`;

/**
 * Which products a coupon works on. "Only these" or "All except these", then categories and products are dragged from the
 * Available list into Selected (or tapped with +, which also works on a phone where dragging does not).
 */
export default function CouponTargets({ targets, scope, productIds, categoryIds, onChange }: {
  targets: Targets | null; scope: Scope; productIds: number[]; categoryIds: number[];
  onChange: (v: { scope: Scope; productIds: number[]; categoryIds: number[] }) => void;
}) {
  const { t, tx } = useLang();
  const [tab, setTab] = useState<'c' | 'p'>('c');
  const [q, setQ] = useState('');
  const [over, setOver] = useState<'pick' | 'list' | null>(null);
  const catName = useMemo(() => new Map((targets?.categories ?? []).map(c => [c.id, c.name])), [targets]);
  const set = (p: number[], c: number[]) => onChange({ scope, productIds: p, categoryIds: c });
  const add = (i: Item) => (i.kind === 'p' ? (!productIds.includes(i.id) && set([...productIds, i.id], categoryIds)) : (!categoryIds.includes(i.id) && set(productIds, [...categoryIds, i.id])));
  const drop = (i: Item) => (i.kind === 'p' ? set(productIds.filter(x => x !== i.id), categoryIds) : set(productIds, categoryIds.filter(x => x !== i.id)));
  const read = (e: React.DragEvent): Item | null => { try { const v = JSON.parse(e.dataTransfer.getData('text/plain')) as Item; return (v.kind === 'c' || v.kind === 'p') && Number.isInteger(v.id) ? v : null; } catch { return null; } };
  const drag = (i: Item) => (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', JSON.stringify(i)); e.dataTransfer.effectAllowed = 'move'; };
  const zone = (name: 'pick' | 'list', onItem: (i: Item) => void) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== name) setOver(name); },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const i = read(e); if (i) onItem(i); },
  });

  const needle = q.trim().toLowerCase();
  const match = (n: L) => !needle || n.en.toLowerCase().includes(needle) || n.ar.includes(q.trim());
  const available = tab === 'c'
    ? (targets?.categories ?? []).filter(c => !categoryIds.includes(c.id) && match(c.name)).map(c => ({ item: { kind: 'c' as const, id: c.id }, name: c.name, sub: t(`${c.products} products`, `${c.products} منتج`) }))
    : (targets?.products ?? []).filter(p => !productIds.includes(p.id) && match(p.name)).map(p => ({ item: { kind: 'p' as const, id: p.id }, name: p.name, sub: [p.categoryId != null ? tx(catName.get(p.categoryId) ?? { en: '', ar: '' }) : '', p.status !== 'published' ? t('hidden', 'مخفي') : ''].filter(Boolean).join(' · ') }));
  const selected = [
    ...categoryIds.map(id => ({ item: { kind: 'c' as const, id }, name: catName.get(id) ?? { en: `Category ${id}`, ar: `فئة ${id}` }, sub: t('Whole category', 'الفئة كاملة') })),
    ...productIds.map(id => ({ item: { kind: 'p' as const, id }, name: targets?.products.find(p => p.id === id)?.name ?? { en: `Product ${id}`, ar: `منتج ${id}` }, sub: t('Product', 'منتج') })),
  ];

  return (
    <div className="ct">
      <div className="seg" role="radiogroup" aria-label={t('Applies to', 'ينطبق على')}>
        {([['all', t('All products', 'كل المنتجات')], ['include', t('Only these', 'هذه فقط')], ['exclude', t('All except these', 'الكل ما عدا هذه')]] as [Scope, string][]).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={scope === v} className={scope === v ? 'on' : ''} onClick={() => onChange({ scope: v, productIds, categoryIds })}>{l}</button>
        ))}
      </div>
      {scope !== 'all' && (
        <>
          <p className="muted xs">{scope === 'include' ? t('The discount is taken only from these items. Drag them into Selected, or tap +.', 'الخصم يُحسب على هذه المنتجات فقط. اسحبها إلى «المختارة» أو اضغط +.') : t('The discount is taken from everything except these items. Drag them into Selected, or tap +.', 'الخصم يُحسب على كل المنتجات ما عدا هذه. اسحبها إلى «المختارة» أو اضغط +.')}</p>
          {!targets ? <p className="muted xs">{t('Loading products…', 'جارٍ تحميل المنتجات…')}</p> : (
            <div className="ct-cols">
              <div className={`ct-col ${over === 'pick' ? 'over' : ''}`} {...zone('pick', drop)}>
                <div className="ct-h">
                  <div className="ct-tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={tab === 'c'} className={tab === 'c' ? 'on' : ''} onClick={() => setTab('c')}>{t('Categories', 'الفئات')}</button>
                    <button type="button" role="tab" aria-selected={tab === 'p'} className={tab === 'p' ? 'on' : ''} onClick={() => setTab('p')}>{t('Products', 'المنتجات')}</button>
                  </div>
                  <label className="ct-search"><Search size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search', 'بحث')} aria-label={t('Search', 'بحث')} /></label>
                </div>
                <ul className="ct-list" aria-label={t('Available', 'المتاحة')}>
                  {available.map(a => (
                    <li key={keyOf(a.item)} draggable onDragStart={drag(a.item)}>
                      <GripVertical size={14} className="ct-grip" aria-hidden /><span className="ct-n"><b>{tx(a.name)}</b>{a.sub && <small className="muted">{a.sub}</small>}</span>
                      <button type="button" className="ibtn sm" onClick={() => add(a.item)} aria-label={t(`Add ${a.name.en}`, `إضافة ${a.name.ar}`)}><Plus size={15} /></button>
                    </li>
                  ))}
                  {!available.length && <li className="muted xs ct-empty">{needle ? t('Nothing matches.', 'لا توجد نتائج.') : t('Everything here is selected.', 'كل العناصر مختارة.')}</li>}
                </ul>
              </div>
              <div className={`ct-col sel ${over === 'list' ? 'over' : ''}`} {...zone('list', add)}>
                <div className="ct-h"><b>{scope === 'include' ? t('Selected: the code works on', 'المختارة: الكود يعمل على') : t('Selected: the code does not work on', 'المختارة: الكود لا يعمل على')}</b><span className="count num">{selected.length}</span></div>
                <ul className="ct-list" aria-label={t('Selected', 'المختارة')}>
                  {selected.map(s => (
                    <li key={keyOf(s.item)} draggable onDragStart={drag(s.item)}>
                      <GripVertical size={14} className="ct-grip" aria-hidden /><span className="ct-n"><b>{tx(s.name)}</b><small className="muted">{s.sub}</small></span>
                      <button type="button" className="ibtn sm" onClick={() => drop(s.item)} aria-label={t(`Remove ${s.name.en}`, `إزالة ${s.name.ar}`)}><X size={15} /></button>
                    </li>
                  ))}
                  {!selected.length && <li className="ct-drop muted xs">{t('Drop categories or products here', 'أفلت الفئات أو المنتجات هنا')}</li>}
                </ul>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A short line for the coupon card: "Only: Stickers, Business cards" / "Except: …". */
export function scopeSummary(c: { scope: Scope; productIds: number[]; categoryIds: number[] }, targets: Targets | null, tx: (l: L) => string, t: (en: string, ar: string) => string) {
  if (c.scope === 'all' || !targets) return '';
  const names = [...c.categoryIds.map(id => targets.categories.find(x => x.id === id)?.name), ...c.productIds.map(id => targets.products.find(x => x.id === id)?.name)].filter((n): n is L => !!n).map(tx);
  const shown = names.slice(0, 3).join('، ') + (names.length > 3 ? t(` +${names.length - 3} more`, ` +${names.length - 3} أخرى`) : '');
  return c.scope === 'include' ? t(`Only: ${shown}`, `فقط: ${shown}`) : t(`Except: ${shown}`, `ما عدا: ${shown}`);
}
