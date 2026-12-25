import NumberInput from '../../shared/NumberInput';
import SaleCard from '../SaleCard';
import DigitalFile from '../DigitalFile';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowUp, Check, Info, LayoutGrid, List as ListIcon, Copy, ImagePlus, Languages, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { GLOSSARY, glossaryAr } from '../../shared/glossary';
import { categories, defaultSelection, img, onSale, priceOf, products as seed, type OptionGroup, type OptionValue, type Product, type ProductKind, type Selection } from '../../shared/data';
import { Download, FileDown, Layers, Tag } from 'lucide-react';
import { go } from '../../shared/router';
import { api, ApiError } from '../../shared/api';
import { A, Card, ConfirmModal, Field, Modal, PageHead, Pill, Tabs, Toggle, useAdmin, type BulkSet } from '../ui';

/* ---------- glossary-only fallback (used when Claude is not reachable) ----------
   Production: on save, the server sends the English text plus GLOSSARY to a
   machine-translation model and stores the Arabic on the product (the theme's
   existing _prime_ar_* meta). Here: exact catalogue/glossary matches, otherwise
   term-by-term glossary with unknown words flagged for review. */
const KNOWN: Record<string, string> = Object.fromEntries(seed.flatMap(p => [[p.name.en, p.name.ar], [p.short.en, p.short.ar]]));
function translate(en: string): { ar: string; unknown: string[] } {
  const s = en.trim();
  if (!s) return { ar: '', unknown: [] };
  if (KNOWN[s]) return { ar: KNOWN[s], unknown: [] };
  if (GLOSSARY[s]) return { ar: GLOSSARY[s], unknown: [] };
  const unknown: string[] = [];
  const terms = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
  let out = s;
  terms.forEach(term => { out = out.replace(new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), GLOSSARY[term]); });
  (out.match(/[A-Za-z][A-Za-z'-]{2,}/g) ?? []).forEach(w => { if (!unknown.includes(w)) unknown.push(w); });
  return { ar: out, unknown };
}

/** Private · Draft · Publish: one control on every product. Private and draft both keep the product out of the store; private is for finished products you hide for a while, such as seasonal ones. */
/** Trash button with an in-page confirmation. Connected store, owner only. */
export function DeleteProduct({ product, after, label = false }: { product: Product; after?: () => void; label?: boolean }) {
  const { t, tx } = useLang();
  const { live, can, removeProducts, notify } = useAdmin();
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false);
  if (!live || !can('products.edit')) return null;
  return (
    <>
      <button type="button" className={label ? 'btn danger-ghost' : 'ibtn'} onClick={() => setAsk(true)} aria-label={t('Delete product', 'حذف المنتج')}><Trash2 size={label ? 16 : 15} />{label && t('Delete', 'حذف')}</button>
      <ConfirmModal open={ask} onClose={() => setAsk(false)} busy={busy} busyLabel={t('Deleting…', 'جارٍ الحذف…')} title={t('Delete this product?', 'حذف هذا المنتج؟')} confirmLabel={t('Delete product', 'حذف المنتج')}
        body={<p>{tx(product.name)}. {t('Its photos and prices are removed. Orders already placed keep their own copy. This cannot be undone. To only hide it, use Private or Draft instead.', 'تُحذف صوره وأسعاره. الطلبات السابقة تحتفظ بنسختها. لا يمكن التراجع. لإخفائه فقط استخدم «خاص» أو «مسودة».')}</p>}
        onConfirm={async () => { setBusy(true); const ok = await removeProducts([product.id]); setBusy(false); if (ok) { setAsk(false); notify(t('Product deleted.', 'تم حذف المنتج.')); after?.(); } }} />
    </>
  );
}

export function StatusSwitch({ product, compact = false }: { product: Product; compact?: boolean }) {
  const { t } = useLang();
  const { setProductStatus, notify } = useAdmin();
  const opts: { id: Product['status']; l: string }[] = [{ id: 'private', l: t('Private', 'خاص') }, { id: 'draft', l: t('Draft', 'مسودة') }, { id: 'published', l: t('Publish', 'نشر') }];
  const hint = { private: t('Hidden from the store. Kept for later, for example a seasonal product.', 'مخفي عن المتجر ومحفوظ لوقت لاحق، مثل المنتجات الموسمية.'), draft: t('Hidden while you prepare it.', 'مخفي أثناء تجهيزه.'), published: t('Visible and available to order.', 'ظاهر ومتاح للطلب.') } as const;
  return (
    <div className={`status-sw ${compact ? 'compact' : ''}`}>
      <div className="seg-sm" role="radiogroup" aria-label={t('Product status', 'حالة المنتج')}>
        {opts.map(o => (
          <button key={o.id} type="button" role="radio" aria-checked={product.status === o.id} className={`${product.status === o.id ? 'on' : ''} s-${o.id}`}
            onClick={() => { if (product.status !== o.id) void setProductStatus(product.id, o.id).then(ok => { if (ok) notify(o.id === 'published' ? t('Now visible in the store', 'صار ظاهراً في المتجر') : o.id === 'private' ? t('Hidden (private)', 'تم إخفاؤه (خاص)') : t('Moved to drafts', 'انتقل إلى المسودات')); }); }}>{o.l}</button>
        ))}
      </div>
      {!compact && <small className="muted">{hint[product.status]}</small>}
    </div>
  );
}

/** Change many products at once: the ones ticked in the list. Pick a category filter and "Select all shown" to change a whole category, or clear the filters to change everything. */
function BulkBar({ ids, shown, onSelectShown, onClear, allTags }: { ids: number[]; shown: number; onSelectShown: () => void; onClear: () => void; allTags: string[] }) {
  const { t, tx } = useLang();
  const { bulkProducts, removeProducts, live, can, notify } = useAdmin();
  const [askDel, setAskDel] = useState(false), [delBusy, setDelBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [cat, setCat] = useState('');
  const [stock, setStock] = useState('');
  const [ready_, setReady_] = useState('');
  const [addTag, setAddTag] = useState('');
  const [delTag, setDelTag] = useState('');
  const [busy, setBusy] = useState(false);
  const set: BulkSet = {
    ...(status ? { status: status as BulkSet['status'] } : {}), ...(cat ? { category: cat === '__none' ? null : cat } : {}), ...(stock ? { inStock: stock === 'in' } : {}), ...(ready_ ? { readyMade: ready_ === 'yes' } : {}),
    ...(addTag.trim() ? { addTags: addTag.split(',').map(x => x.trim()).filter(Boolean) } : {}), ...(delTag ? { removeTags: [delTag] } : {}),
  };
  const ready = Object.keys(set).length > 0;
  const apply = async () => {
    if (!ready || busy) return;
    if (set.status === 'published' && !confirm(t(`Show ${ids.length} products in the store?`, `إظهار ${ids.length} منتج في المتجر؟`))) return;
    setBusy(true);
    const n = await bulkProducts(ids, set);
    setBusy(false);
    if (n != null) { notify(t(`${n} products updated`, `تم تحديث ${n} منتج`)); setStatus(''); setCat(''); setStock(''); setReady_(''); setAddTag(''); setDelTag(''); onClear(); }
  };
  return (
    <div className="bulk-bar" role="region" aria-label={t('Bulk edit', 'تعديل جماعي')}>
      <ConfirmModal open={askDel} onClose={() => setAskDel(false)} busy={delBusy} busyLabel={t('Deleting…', 'جارٍ الحذف…')} title={t(`Delete ${ids.length} products?`, `حذف ${ids.length} منتج؟`)} confirmLabel={t(`Delete ${ids.length}`, `حذف ${ids.length}`)}
        body={<p>{t('Their photos and prices are removed. Orders already placed keep their own copy. This cannot be undone. To only hide them, set Private or Draft instead.', 'تُحذف صورها وأسعارها. الطلبات السابقة تحتفظ بنسختها. لا يمكن التراجع. لإخفائها فقط اجعلها «خاص» أو «مسودة».')}</p>}
        onConfirm={async () => { setDelBusy(true); const ok = await removeProducts(ids); setDelBusy(false); if (ok) { setAskDel(false); notify(t(`${ids.length} products deleted.`, `تم حذف ${ids.length} منتج.`)); onClear(); } }} />
      <div className="bulk-top"><b className="num">{ids.length}</b> {t('selected', 'محدد')}
        {live && can('products.edit') && <button type="button" className="btn danger-ghost sm" onClick={() => setAskDel(true)}><Trash2 size={14} />{t('Delete selected', 'حذف المحدد')}</button>}
        {ids.length < shown && <button type="button" className="linkbtn" onClick={onSelectShown}>{t(`Select all ${shown} shown`, `تحديد كل المعروض (${shown})`)}</button>}
        <button type="button" className="linkbtn" onClick={onClear}>{t('Clear', 'إلغاء التحديد')}</button></div>
      <div className="bulk-f">
        <label>{t('Status', 'الحالة')}<select className="inp" value={status} onChange={e => setStatus(e.target.value)}><option value="">{t('No change', 'بدون تغيير')}</option><option value="published">{t('Publish', 'نشر')}</option><option value="draft">{t('Draft', 'مسودة')}</option><option value="private">{t('Private', 'خاص')}</option></select></label>
        <label>{t('Category', 'الفئة')}<select className="inp" value={cat} onChange={e => setCat(e.target.value)}><option value="">{t('No change', 'بدون تغيير')}</option>{categories.map(c => <option key={c.id} value={c.id}>{tx(c.name)}</option>)}<option value="__none">{t('No category', 'بدون فئة')}</option></select></label>
        <label>{t('Availability', 'التوفر')}<select className="inp" value={stock} onChange={e => setStock(e.target.value)}><option value="">{t('No change', 'بدون تغيير')}</option><option value="in">{t('Available', 'متاح')}</option><option value="out">{t('Out of stock', 'غير متاح')}</option></select></label>
        <label>{t('Customer file', 'ملف العميل')}<select className="inp" value={ready_} onChange={e => setReady_(e.target.value)}><option value="">{t('No change', 'بدون تغيير')}</option><option value="yes">{t('Ready design: no upload', 'تصميم جاهز: بدون رفع')}</option><option value="no">{t('Needs the customer’s file', 'يحتاج ملف العميل')}</option></select></label>
        <label>{t('Add tags', 'إضافة وسوم')}<input className="inp" value={addTag} onChange={e => setAddTag(e.target.value)} placeholder={t('ramadan, gift', 'رمضان، هدية')} /></label>
        <label>{t('Remove tag', 'حذف وسم')}<select className="inp" value={delTag} onChange={e => setDelTag(e.target.value)}><option value="">{t('None', 'لا شيء')}</option>{allTags.map(g => <option key={g} value={g}>{g}</option>)}</select></label>
        <button type="button" className="btn primary" disabled={!ready || busy} onClick={() => { void apply(); }}>{busy ? t('Applying…', 'جارٍ التطبيق…') : t(`Apply to ${ids.length}`, `تطبيق على ${ids.length}`)}</button>
      </div>
    </div>
  );
}

/* ============================== LIST ============================== */
export function ProductsPage() {
  const { t, tx } = useLang();
  const money = useMoney();
  const { products, live, can, notify, refresh } = useAdmin();
  const [textsAsk, setTextsAsk] = useState(false), [textsBusy, setTextsBusy] = useState(false);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'published' | 'draft' | 'private'>('all');
  const [catF, setCatF] = useState('all');
  const [tagF, setTagF] = useState('all');
  const [sel, setSel] = useState<number[]>([]);
  const allTags = [...new Set(products.flatMap(p => p.tags ?? []))].sort();
  const [view, setView] = useState<'cards' | 'list'>(() => { try { return localStorage.getItem('prime-products-view') === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } });
  const [by, setBy] = useState<'category' | 'all'>(() => { try { return localStorage.getItem('prime-products-by') === 'all' ? 'all' : 'category'; } catch { return 'category'; } });
  const remember = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* optional */ } };
  const list = products.filter(p => (tab === 'all' || p.status === tab) && (catF === 'all' || p.cat === catF) && (tagF === 'all' || (p.tags ?? []).includes(tagF)) && (!q || p.name.en.toLowerCase().includes(q.toLowerCase()) || p.name.ar.includes(q)));
  const known = categories.map(c => c.id) as string[];
  const sorted = [...list].sort((x, y) => x.name.en.localeCompare(y.name.en));
  const groups = by === 'all' ? (sorted.length ? [{ id: 'all', img: '', name: { en: 'All products', ar: 'كل المنتجات' }, items: sorted }] : []) : [...categories.map(c => ({ id: c.id, name: c.name, img: c.img, items: list.filter(p => p.cat === c.id) })), { id: 'other', img: '', name: { en: 'Other', ar: 'أخرى' }, items: list.filter(p => !known.includes(p.cat)) }]
    .filter(g => g.items.length)
    .map(g => ({ ...g, items: [...g.items].sort((x, y) => x.name.en.localeCompare(y.name.en)) }));
  return (
    <>
      <PageHead title={t('Products', 'المنتجات')} sub={t('Write each product once, in English. Arabic is generated automatically.', 'اكتب المنتج مرة واحدة بالإنجليزي، والعربي يُولَّد تلقائياً.')}
        actions={<>{live && can('products.edit') && <button type="button" className="btn ghost" onClick={() => setTextsAsk(true)}><Download size={16} />{t('Import texts from WordPress', 'استيراد النصوص من ووردبريس')}</button>}<button type="button" className="btn primary" onClick={() => go('products/new')}><Plus size={16} />{t('Add product', 'إضافة منتج')}</button></>} />
      <Modal open={textsAsk} onClose={() => setTextsAsk(false)} title={t('Import product texts from WordPress?', 'استيراد نصوص المنتجات من ووردبريس؟')}
        footer={<><button type="button" className="btn ghost" onClick={() => setTextsAsk(false)}>{t('Cancel', 'إلغاء')}</button>
          <button type="button" className="btn primary" disabled={textsBusy} onClick={() => { setTextsBusy(true); void api.post<{ updated: number }>('/staff/products/import-texts', {}).then(r => { notify(t(`${r.updated} products updated`, `تم تحديث ${r.updated} منتج`)); setTextsAsk(false); void refresh(); }).catch(e => notify(e instanceof Error ? e.message : t('Could not import', 'تعذّر الاستيراد'))).finally(() => setTextsBusy(false)); }}>{textsBusy ? t('Importing…', 'جارٍ الاستيراد…') : t('Import', 'استيراد')}</button></>}>
        <p className="muted">{t('Copies the Arabic names, short texts and descriptions (both languages) from the old WordPress site. It only fills what WordPress has, and replaces the current text of those products. Safe to repeat.', 'ينسخ الأسماء العربية والنصوص المختصرة والأوصاف (باللغتين) من موقع ووردبريس القديم. يملأ فقط ما هو موجود في ووردبريس ويستبدل النص الحالي لهذه المنتجات. يمكن تكراره.')}</p>
      </Modal>
      <div className="filters">
        <Tabs value={tab} onChange={setTab} items={[{ id: 'all', label: t('All', 'الكل'), n: products.length }, { id: 'published', label: t('Live', 'منشور'), n: products.filter(p => p.status === 'published').length }, { id: 'private', label: t('Private', 'خاص'), n: products.filter(p => p.status === 'private').length }, { id: 'draft', label: t('Drafts', 'مسودات'), n: products.filter(p => p.status === 'draft').length }]} />
        <input className="inp" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search products', 'ابحث عن منتج')} aria-label={t('Search products', 'ابحث عن منتج')} />
        <select className="inp" value={catF} onChange={e => { setCatF(e.target.value); setSel([]); }} aria-label={t('Filter by category', 'تصفية حسب الفئة')}><option value="all">{t('All categories', 'كل الفئات')}</option>{categories.map(c => <option key={c.id} value={c.id}>{tx(c.name)} ({products.filter(p => p.cat === c.id).length})</option>)}</select>
        <select className="inp" value={tagF} onChange={e => { setTagF(e.target.value); setSel([]); }} aria-label={t('Filter by tag', 'تصفية حسب الوسم')} disabled={!allTags.length}><option value="all">{t('All tags', 'كل الوسوم')}</option>{allTags.map(g => <option key={g} value={g}>{g}</option>)}</select>
        {(catF !== 'all' || tagF !== 'all') && <button type="button" className="linkbtn" onClick={() => { setCatF('all'); setTagF('all'); }}>{t('Clear filters', 'مسح التصفية')}</button>}
        <div className="seg-sm" role="radiogroup" aria-label={t('Group', 'التجميع')}>
          <button type="button" role="radio" aria-checked={by === 'category'} className={by === 'category' ? 'on' : ''} onClick={() => { setBy('category'); remember('prime-products-by', 'category'); }}>{t('By category', 'حسب الفئة')}</button>
          <button type="button" role="radio" aria-checked={by === 'all'} className={by === 'all' ? 'on' : ''} onClick={() => { setBy('all'); remember('prime-products-by', 'all'); }}>{t('All together', 'الكل معاً')}</button>
        </div>
        <div className="seg-sm" role="radiogroup" aria-label={t('View', 'العرض')}>
          <button type="button" role="radio" aria-checked={view === 'cards'} className={view === 'cards' ? 'on' : ''} onClick={() => { setView('cards'); remember('prime-products-view', 'cards'); }}><LayoutGrid size={16} />{t('Cards', 'بطاقات')}</button>
          <button type="button" role="radio" aria-checked={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => { setView('list'); remember('prime-products-view', 'list'); }}><ListIcon size={16} />{t('List', 'قائمة')}</button>
        </div>
      </div>
      {sel.length > 0 && <BulkBar ids={sel} shown={list.length} onSelectShown={() => setSel(list.map(p => p.id))} onClear={() => setSel([])} allTags={allTags} />}
      {sel.length === 0 && list.length > 0 && <div className="bulk-hint"><button type="button" className="linkbtn" onClick={() => setSel(list.map(p => p.id))}>{t(`Select all ${list.length} shown for bulk edit`, `تحديد كل المعروض (${list.length}) للتعديل الجماعي`)}</button></div>}
      {groups.map(g => (
        <section key={g.id} className="pgroup" aria-labelledby={`pg-${g.id}`}>
          <h2 id={`pg-${g.id}`} className={`pgroup-h ${by === 'all' ? 'sr-only' : ''}`}>{g.img && <img src={img(g.img)} alt="" className="pgroup-img" />}{tx(g.name)} <span className="count num">{g.items.length}</span></h2>
          {view === 'list' ? (
          <div className="tscroll"><table className="tbl plist">
            <thead><tr><th style={{ width: 36 }}><input type="checkbox" aria-label={t('Select all shown', 'تحديد كل المعروض')} checked={sel.length > 0 && list.every(p => sel.includes(p.id))} onChange={e => setSel(e.target.checked ? list.map(p => p.id) : [])} /></th><th>{t('Product', 'المنتج')}</th><th>{t('Category', 'الفئة')}</th><th>{t('Type', 'النوع')}</th><th className="end">{t('From', 'يبدأ من')}</th><th className="end">{t('Sold', 'المبيع')}</th><th>{t('Status', 'الحالة')}</th><th>{t('Arabic', 'العربي')}</th></tr></thead>
            <tbody>{g.items.map(p => (
              <tr key={p.id}>
                <td><input type="checkbox" checked={sel.includes(p.id)} onChange={e => setSel(x => (e.target.checked ? [...x, p.id] : x.filter(i => i !== p.id)))} aria-label={t(`Select ${p.name.en}`, `تحديد ${p.name.ar}`)} /></td>
                <td><A to={`products/${p.slug}`} className="plist-n"><img src={img(p.images[0] ?? 'logo-navy.png')} alt="" /><b>{tx(p.name)}</b></A></td>
                <td>{tx(categories.find(c => c.id === p.cat)?.name ?? '')}</td>
                <td>{p.kind === 'digital' ? t('Digital', 'رقمي') : p.kind === 'simple' ? t('Simple', 'بسيط') : t('Variable', 'متعدد الخيارات')}</td>
                <td className="end num">{money(p.tiers[0][1])}</td>
                <td className="end num">{p.sold.toLocaleString('en-US')}</td>
                <td><StatusSwitch product={p} compact /></td>
                <td><DeleteProduct product={p} /></td>
                <td><span className={`ar-badge ${p.arStatus}`}><Languages size={13} />{p.arStatus === 'auto' ? t('auto', 'تلقائي') : p.arStatus === 'edited' ? t('edited', 'معدّل') : t('reviewed', 'مراجع')}</span></td>
              </tr>
            ))}</tbody>
          </table></div>
          ) : (
          <div className="pgrid">
            {g.items.map(p => (
      <div key={p.id} className={`pcard-w st-${p.status} ${sel.includes(p.id) ? 'picked' : ''}`}><label className="pick"><input type="checkbox" checked={sel.includes(p.id)} onChange={e => setSel(x => (e.target.checked ? [...x, p.id] : x.filter(i => i !== p.id)))} aria-label={t(`Select ${p.name.en}`, `تحديد ${p.name.ar}`)} /></label><A to={`products/${p.slug}`} className="pitem">
        <img src={img(p.images[0] ?? 'logo-navy.png')} alt="" />
        <div className="pitem-b">
          <div className="pitem-t"><b>{tx(p.name)}</b>{p.kind === 'digital' && <Pill tone="info">{t('Digital', 'رقمي')}</Pill>}{p.kind === 'simple' && <Pill tone="muted">{t('Simple', 'بسيط')}</Pill>}</div>
          <small className="muted">{by === 'all' && <>{tx(categories.find(c => c.id === p.cat)?.name ?? '')} · </>}{t('from', 'من')} <span className="num">{money(p.tiers[0][1])}</span></small>
          <div className="pitem-f">
            <span className="muted small num">{p.sold.toLocaleString('en-US')} {t('sold', 'مبيع')}</span>
            <span className={`ar-badge ${p.arStatus}`}><Languages size={13} />{p.arStatus === 'auto' ? t('Arabic: auto', 'العربي: تلقائي') : p.arStatus === 'edited' ? t('Arabic: edited', 'العربي: معدّل') : t('Arabic: reviewed', 'العربي: تمت مراجعته')}</span>
          </div>
        </div>
      </A><StatusSwitch product={p} compact /><DeleteProduct product={p} /></div>
            ))}
          </div>
          )}
        </section>
      ))}
      {!groups.length && <p className="muted">{t('No products match.', 'لا توجد منتجات مطابقة.')}</p>}
    </>
  );
}

/* ============================== EDITOR ============================== */
const PRESETS: OptionGroup[] = [
  { id: 'size', label: 'Size', values: [{ id: 'a', label: '9 × 5 cm' }] },
  { id: 'paper', label: 'Paper', values: [{ id: 'm350', label: 'Matte 350gsm' }, { id: 'g350', label: 'Gloss 350gsm' }] },
  { id: 'sides', label: 'Sides', values: [{ id: 's1', label: 'Single-sided' }, { id: 's2', label: 'Double-sided', mult: 1.35 }] },
  { id: 'finish', label: 'Finishing', values: [{ id: 'none', label: 'None' }, { id: 'spot', label: 'Spot UV', add: 6 }] },
  { id: 'lam', label: 'Lamination', values: [{ id: 'none', label: 'None' }, { id: 'ml', label: 'Matte lamination', mult: 1.15 }] },
];

/** Tiers are stored as the total for the quantity; the page edits them as a price per piece. */
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const perPiece = (q: number, total: number) => (q > 0 ? Math.round((total / q) * 10000) / 10000 : 0);
function blankProduct(): Product {
  return { id: Date.now(), slug: 'new', cat: 'stationery', status: 'draft', stock: 'in', sold: 0, arStatus: 'auto', name: { en: '', ar: '' }, short: { en: '', ar: '' }, images: ['digital-download.jpg'], tiers: [[100, 5], [250, 9], [500, 15]], options: [PRESETS[1]], turnaround: 2, designer: true };
}

type SampleFn = { json: (input: string, opts?: { modelTier?: 'quick' | 'default' | 'complex'; cache?: boolean }) => Promise<unknown> };
declare global { interface Window { claude?: { use: (name: string) => Promise<unknown> } } }
const BRANDS = /^(Prime|Deema|KNET|UPayments|Apple|Pay|Visa|Mastercard|PDF|CMYK|UV|DTF|A[3-6])$/i;

/** Real translation through the page's `sample` capability (the viewer's
 *  Claude). The glossary is passed as required terminology; exact catalogue
 *  matches skip the call. Falls back to the glossary-only preview when the
 *  capability is not available in this view. */
async function translateWithClaude(en: { name: string; short: string }): Promise<{ name: string; short: string; unsure: string[] } | null> {
  const sample = (await window.claude?.use('sample').catch(() => null)) as SampleFn | null;
  if (!sample) return null;
  const prompt = [
    'Translate this product copy for a print shop in Kuwait from English into natural, clear Modern Standard Arabic (not stiff, not overly formal). It will appear on the Arabic storefront.',
    'Rules:',
    '- When an English term from the glossary appears, use its Arabic exactly as given.',
    '- Keep numbers and sizes as Western digits; write cm as سم and gsm as غم.',
    '- Keep brand names in Latin letters (Prime, Deema, KNET, Apple Pay).',
    '- No English words may remain except those brand names.',
    '- Return only JSON: {"name": string, "short": string, "unsure": string[]} where "unsure" lists any English words or phrases whose Arabic you are not certain of (empty if none).',
    `Glossary (English → Arabic): ${JSON.stringify(GLOSSARY)}`,
    `Product name: ${JSON.stringify(en.name)}`,
    `Short description: ${JSON.stringify(en.short)}`,
  ].join('\n');
  const out = await sample.json(prompt, { modelTier: 'default' }) as { name?: unknown; short?: unknown; unsure?: unknown };
  const name = typeof out?.name === 'string' ? out.name : '';
  const short = typeof out?.short === 'string' ? out.short : '';
  const unsure = Array.isArray(out?.unsure) ? out.unsure.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  // Safety net: flag any Latin word left behind that is not a brand.
  const left = `${name} ${short}`.match(/[A-Za-z][A-Za-z'-]+/g)?.filter(w => !BRANDS.test(w)) ?? [];
  return { name, short, unsure: [...new Set([...unsure, ...left])] };
}

function ArabicPanel({ en, ar, status, onChange }: { en: { name: string; short: string }; ar: { name: string; short: string }; status: Product['arStatus']; onChange: (ar: { name: string; short: string }, status: Product['arStatus']) => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [unsure, setUnsure] = useState<string[]>([]);
  const [mode, setMode] = useState<'ai' | 'glossary' | 'catalogue' | null>(null);
  const [err, setErr] = useState('');
  const [source, setSource] = useState(`${en.name}|${en.short}`);
  const stale = `${en.name}|${en.short}` !== source && status !== 'edited';
  const empty = !en.name.trim() && !en.short.trim();

  const run = async () => {
    if (empty || busy) return;
    setErr(''); setBusy(true);
    const key = `${en.name}|${en.short}`;
    try {
      if ((!en.name || KNOWN[en.name]) && (!en.short || KNOWN[en.short])) {
        onChange({ name: KNOWN[en.name] ?? '', short: KNOWN[en.short] ?? '' }, 'auto'); setUnsure([]); setMode('catalogue');
      } else {
        const r = await translateWithClaude(en);
        if (r) { onChange({ name: r.name, short: r.short }, 'auto'); setUnsure(r.unsure); setMode('ai'); }
        else {
          const n = translate(en.name), s = translate(en.short);
          onChange({ name: n.ar, short: s.ar }, 'auto'); setUnsure([...n.unknown, ...s.unknown]); setMode('glossary');
        }
      }
      setSource(key);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      setErr(code === 'not_granted' ? t('Translation was not allowed in this view. You can still type the Arabic with “Edit Arabic”.', 'لم يُسمح بالترجمة في هذا العرض. يمكنك كتابة العربي عبر «تعديل العربي».')
        : code === 'rate_limited' ? t('Too many requests. Try again in a minute.', 'طلبات كثيرة، حاول بعد دقيقة.')
        : t('Translation failed. Try again.', 'تعذّرت الترجمة، حاول مجدداً.'));
    } finally { setBusy(false); }
  };

  const badge = busy ? <span className="muted small"><RefreshCw size={14} className="spin" /> {t('Translating…', 'جارٍ الترجمة…')}</span>
    : status === 'edited' ? <Pill tone="info">{t('Edited by hand, locked', 'معدّل يدوياً، مقفل')}</Pill>
    : stale ? <Pill tone="warn">{t('English changed', 'تغيّر الإنجليزي')}</Pill>
    : unsure.length ? <Pill tone="warn">{t(`${unsure.length} to review`, `${unsure.length} للمراجعة`)}</Pill>
    : status === 'reviewed' ? <Pill tone="ok">{t('Reviewed', 'تمت المراجعة')}</Pill>
    : ar.name ? <Pill tone="ok">{t('Translated', 'مترجم')}</Pill> : null;

  return (
    <Card className="ar-panel" title={<span className="ar-title"><Languages size={18} />{t('Arabic (automatic)', 'العربية (تلقائي)')}</span>} action={badge}>
      <div dir="rtl" lang="ar" className={`ar-body ${busy ? 'busy' : ''}`}>
        {edit ? (
          <>
            <Field label="اسم المنتج"><input className="inp" value={ar.name} onChange={e => onChange({ ...ar, name: e.target.value }, 'edited')} /></Field>
            <Field label="الوصف المختصر"><textarea className="inp" rows={3} value={ar.short} onChange={e => onChange({ ...ar, short: e.target.value }, 'edited')} /></Field>
          </>
        ) : (
          <>
            <p className="ar-name">{ar.name || <span className="muted">اكتب الاسم بالإنجليزي ثم اضغط «ترجم للعربية»</span>}</p>
            <p className="muted">{ar.short || 'ويظهر الوصف العربي هنا.'}</p>
          </>
        )}
      </div>
      {stale && !busy && !empty && <p className="xs warn-t">{t('The English changed after the last translation. Translate again before publishing.', 'تغيّر النص الإنجليزي بعد آخر ترجمة. ترجم مجدداً قبل النشر.')}</p>}
      {unsure.length > 0 && !stale && status !== 'edited' && <p className="xs warn-t">{t('Please check:', 'يرجى مراجعة:')} {unsure.map(u => <code key={u}>{u}</code>)} — {t('add a term once in Settings › Languages and every product reuses it.', 'أضف المصطلح مرة واحدة في الإعدادات › اللغات وتستخدمه كل المنتجات.')}</p>}
      {mode === 'glossary' && <p className="xs muted">{t('Translation service is not available in this view, so this is a glossary-only preview. Full sentences are translated when the page runs inside Claude.', 'خدمة الترجمة غير متاحة في هذا العرض، فهذه معاينة من المسرد فقط. تُترجم الجمل كاملة عند فتح الصفحة داخل Claude.')}</p>}
      {err && <p className="xs warn-t" role="alert">{err}</p>}
      <div className="btns">
        <button type="button" className={`btn sm ${stale || !ar.name ? 'primary' : 'ghost'}`} disabled={busy || empty} onClick={() => { if (status === 'edited') onChange(ar, 'auto'); run(); }}>
          <Languages size={14} />{ar.name ? t('Translate again', 'إعادة الترجمة') : t('Translate to Arabic', 'ترجم للعربية')}</button>
        <button type="button" className="btn ghost sm" onClick={() => setEdit(!edit)}>{edit ? t('Done', 'تم') : t('Edit Arabic', 'تعديل العربي')}</button>
        {status !== 'reviewed' && !edit && ar.name && !stale && <button type="button" className="btn ghost sm" onClick={() => { onChange(ar, 'reviewed'); setUnsure([]); }}><Check size={14} />{t('Mark reviewed', 'تمت المراجعة')}</button>}
      </div>
      <p className="muted xs">{t('Option names (paper, finish, sizes) come from the glossary, so they are always exact. Titles and descriptions are translated by Claude with the glossary as required terms. The storefront shows the saved Arabic and never translates on the fly.', 'أسماء الخيارات (الورق والتشطيب والمقاسات) تأتي من المسرد فتكون دقيقة دائماً. العنوان والوصف يترجمهما Claude مع إلزامه بمصطلحات المسرد. والمتجر يعرض العربي المحفوظ ولا يترجم أثناء العرض.')}</p>
    </Card>
  );
}

/** Shrinks a picture in the browser (longest side 1600 px, JPEG on white) so uploads are quick and product pages stay light. */
async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('unreadable')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
    const g = c.getContext('2d'); if (!g) throw new Error('no canvas');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}
/** Real product photos on the connected site: upload, remove, and choose the main one. Each change is saved at once. */
function ProductPhotos({ productId, images, onChange }: { productId: number | null; images: string[]; onChange: (images: string[]) => void }) {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  if (productId == null) return <p className="muted small">{t('Create the product first (button at the top), then add its photos here.', 'أنشئي المنتج أولًا (الزر في الأعلى)، ثم أضيفي صوره هنا.')}</p>;
  const fail = (e: unknown) => notify(e instanceof ApiError ? e.message : t('Could not save the photo', 'تعذّر حفظ الصورة'));
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); let list = images;
    for (const f of Array.from(files).slice(0, 12)) {
      try { const r = await api.post<{ images: string[] }>(`/staff/products/${productId}/photos`, { data: await shrinkPhoto(f) }); list = r.images; onChange(list); }
      catch (e) { fail(e instanceof Error && e.message === 'unreadable' ? new ApiError(422, 'BAD_FILE', t(`“${f.name}” is not a picture this browser can read. Use JPG or PNG.`, `«${f.name}» ليست صورة يمكن قراءتها. استخدمي JPG أو PNG.`)) : e); }
    }
    setBusy(false);
  };
  const set = async (list: string[]) => { setBusy(true); try { onChange((await api.post<{ images: string[] }>(`/staff/products/${productId}/photos/set`, { images: list })).images); } catch (e) { fail(e); } setBusy(false); };
  return (
    <>
      <div className="photos" aria-busy={busy}>
        {images.map((s, i) => (
          <div key={s} className="ph">
            <img src={img(s)} alt="" />
            {i === 0 ? <span className="ph-main">{t('Main', 'الرئيسية')}</span> : <button type="button" className="ph-main as-btn" disabled={busy} onClick={() => { void set([s, ...images.filter(x => x !== s)]); }}>{t('Make main', 'اجعلها الرئيسية')}</button>}
            <button type="button" className="ph-x" disabled={busy} aria-label={t('Remove photo', 'حذف الصورة')} onClick={() => { void set(images.filter(x => x !== s)); }}><X size={14} /></button>
          </div>
        ))}
        {images.length < 12 && <label className="ph add"><ImagePlus size={22} /><span className="small">{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Add photos', 'إضافة صور')}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={busy} onChange={e => { const fl = e.target.files; void add(fl).then(() => { e.target.value = ''; }); }} /></label>}
      </div>
      <p className="xs muted">{t('Photos are saved as soon as you add them. The first one is the main photo. Up to 12.', 'الصور تُحفظ فور إضافتها. الأولى هي الصورة الرئيسية. الحد 12 صورة.')}</p>
    </>
  );
}

/** Type the values of an option in one go, like WooCommerce: A5 | A4 | A6 (or one per line). */
function QuickValues({ onAdd }: { onAdd: (labels: string[]) => void }) {
  const { t } = useLang();
  const [v, setV] = useState('');
  const go = () => { const l = [...new Set(v.split(/[|\n,،]/).map(x => x.trim()).filter(Boolean))]; if (l.length) { onAdd(l); setV(''); } };
  return (
    <div className="quick-vals">
      <input className="inp" dir="auto" value={v} placeholder={t('Add values: A5 | A4 | A6', 'أضيفي القيم: A5 | A4 | A6')} aria-label={t('Add values, separated by |', 'أضيفي القيم مفصولة بـ |')}
        onChange={e => setV(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }} />
      <button type="button" className="btn ghost sm" disabled={!v.trim()} onClick={go}><Plus size={14} />{t('Add', 'إضافة')}</button>
    </div>
  );
}

/** A picture for one value (a colour, a size…). On the product page it shows on the choice button and in the gallery when picked. */
function ValuePhoto({ productId, image, onChange }: { productId: number | null; image?: string; onChange: (image: string | undefined) => void }) {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  if (productId == null) return <span className="vph off" title={t('Save the product first to add pictures', 'احفظي المنتج أولاً لإضافة الصور')}><ImagePlus size={16} /></span>;
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { onChange((await api.post<{ image: string }>(`/staff/products/${productId}/option-photo`, { data: await shrinkPhoto(f) })).image); }
    catch (e) { notify(e instanceof ApiError ? e.message : t('Could not save the picture', 'تعذّر حفظ الصورة')); }
    setBusy(false);
  };
  return (
    <span className="vph-w">
      <label className={`vph ${image ? 'has' : ''}`} aria-busy={busy} title={t('Picture of this choice', 'صورة هذا الاختيار')}>
        {image ? <img src={img(image)} alt="" /> : busy ? <RefreshCw size={15} className="spin" /> : <ImagePlus size={16} />}
        <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={e => { void pick(e.target.files?.[0]).then(() => { e.target.value = ''; }); }} />
      </label>
      {image && <button type="button" className="vph-x" aria-label={t('Remove picture', 'حذف الصورة')} onClick={() => onChange(undefined)}><X size={11} /></button>}
    </span>
  );
}

export function ProductEditor({ id }: { id: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { products, saveProduct, notify, live, refresh } = useAdmin();
  const existing = products.find(p => p.slug === id) ?? products.find(p => p.oldSlugs?.includes(id));
  const [p, setP] = useState<Product>(() => existing ? structuredClone(existing) : blankProduct());
  const [tab, setTab] = useState<'details' | 'options' | 'pricing'>('details');
  const kind: ProductKind = p.kind ?? 'variable';
  const single = kind !== 'variable';
  const price = p.price ?? p.tiers[0]?.[1] ?? 0;
  const [mode, setMode] = useState<'matrix' | 'formula'>('matrix');
  const [sel, setSel] = useState<Selection>(() => defaultSelection(p));
  const [dirty, setDirty] = useState(false);
  const [openSpecs, setOpenSpecs] = useState<string[]>([]);
  const calcPriced = !!(p.calc || p.bag || (p.pricingModel && p.pricingModel !== 'tiered'));
  const [slugIn, setSlugIn] = useState(existing?.slug ?? '');
  // a product made a moment ago (or in another tab) is not in the list yet: load it
  useEffect(() => { if (live && id !== 'new' && !existing) void refresh(); }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // opened by its link before the product list arrived: fill the page once it does (never over unsaved edits)
  useEffect(() => { if (existing && !dirty && p.id !== existing.id) { setP(structuredClone(existing)); setSlugIn(existing.slug); setSel(defaultSelection(existing)); } }, [existing]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cleanSlug = (v: string) => v.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  const up = (patch: Partial<Product>) => { setP(x => ({ ...x, ...patch })); setDirty(true); };
  useEffect(() => { setSel(s => ({ ...defaultSelection(p), ...s })); }, [p.options, p.tiers]); // eslint-disable-line
  const preview = useMemo(() => priceOf(p, { ...defaultSelection(p), ...sel, qty: p.tiers.some(x => String(x[0]) === sel.qty) ? sel.qty : String(p.tiers[0][0]) }), [p, sel]);
  const paper = p.options.find(o => o.id === 'paper' || o.label === 'Material' || o.label === 'Paper') ?? p.options[0];

  const setGroup = (gi: number, g: OptionGroup) => up({ options: p.options.map((x, i) => (i === gi ? g : x)) });
  const setKind = (k: ProductKind) => {
    up({ kind: k, ...(k === 'variable' && kind !== 'variable' ? { tiers: p.tiers.map(([q]) => [q, 0] as [number, number]) } : {}), ...(k !== 'variable' && p.price === undefined ? { price: p.tiers[0]?.[1] ?? 0 } : {}), ...(k === 'digital' ? { designer: false, proof: false, digital: p.digital ?? { downloadLimit: 5, expiryDays: 30 } } : {}) });
    if (k !== 'variable' && tab === 'options') setTab('details');
  };
  const save = (publish?: boolean) => {
    if (kind === 'variable' && !calcPriced) {
      const g = p.options.find(o => !o.label.trim() || o.values.some(v => !v.label.trim()));
      if (g) {
        setTab('options');
        notify(!g.label.trim() ? t('Type a name for each option, for example Size.', 'اكتبي اسماً لكل خيار، مثل المقاس.') : t(`Type a name for each value of “${g.label}”, or remove the empty one.`, `اكتبي اسماً لكل قيمة في «${g.labelAr || g.label}» أو احذفي الفارغة.`));
        return;
      }
    }
    const slug = p.slug === 'new' ? (p.name.en || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : p.slug;
    const out: Product = { ...p, slug, kind, status: publish ? 'published' as const : p.status, ...(single ? { tiers: [[1, price]] as [number, number][], options: [] } : {}) };
    if (live) {   // connected site: the product is created (as a draft) and its texts, details and table prices are stored on the server
      void (async () => {
        try {
          const isNew = p.slug === 'new';
          const made = isNew ? await api.post<{ id: number; slug: string }>('/staff/products', { name: p.name.en.trim(), kind }) : { id: p.id, slug: p.slug };
          const saved: Product = { ...out, id: made.id, slug: made.slug, status: isNew ? 'draft' : p.status, images: isNew ? [] : out.images };
          await api.post(`/staff/products/${made.id}/texts`, { name: saved.name, short: saved.short, description: { en: saved.desc?.en ?? '', ar: saved.desc?.ar ?? '' } });
          const cat = categories.some(c => c.id === saved.cat) ? saved.cat : null;
          const r = await api.post<{ prices: 'saved' | 'calculator' | 'unchanged' }>(`/staff/products/${made.id}/details`, {
            ...(!isNew ? { kind } : {}), category: cat, turnaround: Math.max(0, Math.round(saved.turnaround || 0)), readyOn: saved.readyOn || null, ...(kind !== 'digital' ? { pack: saved.pack && saved.pack > 1 ? Math.round(saved.pack) : null, packUnit: (saved.pack && saved.pack > 1 && saved.packUnit) || null, packIn: (saved.pack && saved.pack > 1 && saved.packIn) || null } : {}), designer: !!saved.designer, upload: saved.upload !== false, later: saved.later !== false, ...(kind === 'simple' ? { allowArtwork: !!saved.allowArtwork } : {}), proof: !!saved.proof, inStock: saved.stock === 'in', tags: saved.tags ?? [], sale: saved.sale && saved.sale.value > 0 ? saved.sale : null,
            tiers: saved.tiers.filter(x => x[0] >= 1).map(x => [Math.round(x[0]), Math.max(0, +x[1] || 0)]),
          });
          // choices (attributes): table-priced variable products. Generated ids are not sent, so the server names them from the English label.
          let optsSaved = false;
          if (!isNew && kind === 'variable' && !calcPriced) {
            const gen = (id: string) => /^[gv]\d{9,}$/.test(id) ? undefined : id;
            const qtys = new Set(saved.tiers.map(x => x[0]));
            const groups = saved.options.filter(g => g.label.trim() && g.values.some(v => v.label.trim())).map(g => ({
              key: gen(g.id), label: { en: g.label.trim(), ar: (g.labelAr || glossaryAr(g.label)).trim() },
              values: g.values.filter(v => v.label.trim()).map(v => ({
                key: gen(v.id), label: { en: v.label.trim(), ar: (v.labelAr || glossaryAr(v.label)).trim() }, mult: v.mult ?? 1, add: v.add ?? 0, unit: v.unit ?? 0, isDefault: !!v.isDefault, image: v.image ?? null,
                tiers: v.tiers?.length ? v.tiers.filter(([q, b]) => qtys.has(q) && b > 0) : null,
                details: v.details && (v.details.en.trim() || v.details.ar.trim()) ? v.details : null,
              })),
            }));
            await api.post('/staff/products/' + made.id + '/options', { groups });
            optsSaved = true;
          }
          // the link: the old one keeps working and redirects
          let slugNow = saved.slug;
          if (!isNew && slugIn && cleanSlug(slugIn) !== saved.slug) {
            const r2 = await api.post<{ slug: string; oldSlugs: string[] }>('/staff/products/' + made.id + '/slug', { slug: cleanSlug(slugIn) });
            slugNow = r2.slug; saved.oldSlugs = r2.oldSlugs;
          }
          saved.slug = slugNow; setSlugIn(slugNow);
          saveProduct(saved); setP(saved); setDirty(false);
          if (optsSaved) void refresh();   // server-made keys for new options
          if (slugNow !== made.slug) go(`products/${slugNow}`);
          notify(isNew ? t('Product created as a draft. Add its photos, then publish it from the status button.', 'أُنشئ المنتج كمسودة. أضيفي صوره ثم انشريه من زر الحالة.') : r.prices === 'calculator' ? t('Saved. This product is priced by its calculator, so its prices were not changed.', 'تم الحفظ. هذا المنتج يُسعَّر بحاسبته، فلم تتغير أسعاره.') : t('Saved', 'تم الحفظ'));
          if (isNew) go(`products/${made.slug}`);
        } catch (e) { setDirty(true); notify(e instanceof ApiError ? e.message : t('Could not save', 'تعذّر الحفظ')); }
      })();
      return;
    }
    saveProduct(out); setP(out); setDirty(false);
    notify(publish ? t('Published in English and Arabic', 'نُشر بالإنجليزي والعربي') : t('Saved', 'تم الحفظ'));
    if (p.slug === 'new') go(`products/${slug}`);
  };

  return (
    <>
      <button type="button" className="back" onClick={() => go('products')}><ArrowLeft size={16} className="flip" />{t('Products', 'المنتجات')}</button>
      <PageHead title={p.name.en || t('New product', 'منتج جديد')} sub={(existing?.status ?? p.status) === 'draft' ? t('Draft · not visible in the store', 'مسودة · غير ظاهرة في المتجر') : (existing?.status ?? p.status) === 'private' ? t('Private · hidden from the store, kept for later', 'خاص · مخفي عن المتجر ومحفوظ لوقت لاحق') : t('Live in the store', 'منشور في المتجر')}
        actions={<>
          {dirty && <span className="muted small">{t('Unsaved changes', 'تغييرات غير محفوظة')}</span>}
          {(!live || existing) && <button type="button" className={dirty ? 'btn primary' : 'btn ghost'} disabled={live && !dirty} onClick={() => save()}>{t('Save', 'حفظ')}</button>}
          {existing ? <><StatusSwitch product={existing} /><DeleteProduct product={existing} label after={() => go('products')} /></> : <button type="button" className="btn primary" disabled={!p.name.en.trim()} onClick={() => save(!live)}>{live ? t('Create product', 'إنشاء المنتج') : t('Publish', 'نشر')}</button>}
        </>} />
      {live && <div className="banner info"><Info size={18} />{t('Save stores the texts, link, category, ready-in days, the switches, tags, options and prices. Photos are saved as you add them.', 'الحفظ يخزّن النصوص والرابط والفئة ومدة التجهيز والمفاتيح والوسوم والخيارات والأسعار. الصور تُحفظ فور إضافتها.')}</div>}
      <Tabs value={tab} onChange={setTab} items={[{ id: 'details', label: t('Details', 'التفاصيل') }, ...(single ? [] : [{ id: 'options' as const, label: t('Print options', 'خيارات الطباعة'), n: p.options.length }]), { id: 'pricing', label: t('Pricing', 'التسعير') }]} />

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .18 }}>
          {tab === 'details' && (
            <div className="g-2-1 start">
              <div className="stack-g">
                <Card title={t('Product type', 'نوع المنتج')}>
                  <div className="kinds" role="radiogroup" aria-label={t('Product type', 'نوع المنتج')}>
                    {([
                      ['simple', <Tag size={18} key="i" />, t('Simple product', 'منتج بسيط'), t('One price, no choices. Good for ready items.', 'سعر واحد بدون خيارات. مناسب للمنتجات الجاهزة.')],
                      ['variable', <Layers size={18} key="i" />, t('Variable product', 'منتج متعدد الخيارات'), t('Customer picks size, paper, finish and quantity. The price follows the choices.', 'يختار العميل المقاس والورق والتشطيب والكمية، ويتغيّر السعر حسب اختياره.')],
                      ['digital', <FileDown size={18} key="i" />, t('Digital product', 'منتج رقمي'), t('A file the customer downloads after paying. Nothing is printed or delivered.', 'ملف يحمّله العميل بعد الدفع، بدون طباعة أو توصيل.')],
                    ] as [ProductKind, ReactNode, string, string][]).map(([k, icon, title, sub]) => (
                      <button key={k} type="button" role="radio" aria-checked={kind === k} className={`kind ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>
                        <span className="kind-i">{icon}</span><b>{title}</b><small className="muted">{sub}</small>
                      </button>
                    ))}
                  </div>
                </Card>
                <Card title={t('Product (English)', 'المنتج (بالإنجليزي)')}>
                  <div className="form" dir="ltr" lang="en">
                    <Field label="Name" wide><input className="inp" value={p.name.en} placeholder="e.g. Business cards" onChange={e => up({ name: { ...p.name, en: e.target.value } })} /></Field>
                    <Field label="Short description" wide><textarea className="inp" rows={3} value={p.short.en} placeholder="One or two sentences customers read first." onChange={e => up({ short: { ...p.short, en: e.target.value } })} /></Field>
                    <Field label="Description" wide><textarea className="inp" rows={9} value={p.desc?.en ?? ''} placeholder={'Shown on the product page under the short text.\nLeave an empty line between paragraphs. Start a line with "- " for a bullet.'} onChange={e => up({ desc: { en: e.target.value, ar: p.desc?.ar ?? '' } })} /></Field>
                  </div>
                  <div className="form">
                    <Field label={t('Category', 'الفئة')}><select className="inp" value={p.cat} onChange={e => up({ cat: e.target.value })}>{categories.map(c => <option key={c.id} value={c.id}>{tx(c.name)}</option>)}</select></Field>
                    {kind !== 'digital' && (<Field label={t('Ready in (working days after proof)', 'الجاهزية (أيام عمل بعد البروفة)')}><NumberInput className="inp num" min={1} value={p.turnaround} onChange={e => up({ turnaround: +e.target.value })} /></Field>)}
                    {kind !== 'digital' && <Field label={t('Sold as a pack of', 'ينباع بالباكج: كم فيه')} hint={t('Optional. Customers see it beside the price, for example “Pack of 4 pieces”. Leave it empty if the product is a single item.', 'اختياري. يطلع للعميل عند السعر، مثل «باكج من 4 قطع». خله فاضي إذا المنتج حبة وحدة.')}><span style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}><select className="inp" aria-label={t('Packed in', 'نوع التغليف')} value={p.packIn ?? ''} onChange={e => up({ packIn: e.target.value === 'carton' ? 'carton' : undefined })}><option value="">{t('Pack', 'باكج')}</option><option value="carton">{t('Carton', 'كرتون')}</option></select><NumberInput aria-label={t('How many', 'العدد')} className="inp num" min={0} max={10000} value={p.pack ?? ''} onChange={e => up({ pack: +e.target.value || undefined })} /><select className="inp" aria-label={t('Counted in', 'العدد بـ')} value={p.packUnit ?? ''} onChange={e => up({ packUnit: (e.target.value || undefined) as 'set' | 'cup' | undefined })}><option value="">{t('pieces', 'قطعة')}</option><option value="set">{t('sets', 'طقم')}</option><option value="cup">{t('cups', 'كوب')}</option></select></span></Field>}
                    {kind !== 'digital' && <Field label={t('Pre-order: ready on', 'طلب مسبق: جاهز بتاريخ')} hint={t('Optional. Until this day, customers see this date and orders count down to it. Leave it empty for the usual working days.', 'اختياري. حتى هذا اليوم يشاهد العملاء هذا التاريخ وتُحسب الطلبات عليه. اتركه فارغاً لأيام العمل المعتادة.')}><input className="inp num" type="date" value={p.readyOn ?? ''} onChange={e => up({ readyOn: e.target.value || undefined })} /></Field>}
                  </div>
                  {existing && (
                    <div className="form one">
                      <Field label={t('Product link', 'رابط المنتج')} hint={t('Letters, numbers and dashes. The old link keeps working and opens the new one.', 'أحرف إنجليزية وأرقام وشرطات. الرابط القديم يبقى شغّالاً ويفتح الجديد.')}>
                        <div className="slug-in" dir="ltr"><span className="muted">primekw.net/product/</span><input className="inp" value={slugIn} onChange={e => { setSlugIn(e.target.value.toLowerCase().replace(/\s+/g, '-')); setDirty(true); }} onBlur={() => setSlugIn(v => cleanSlug(v) || p.slug)} aria-label={t('Product link', 'رابط المنتج')} /></div>
                      </Field>
                      {!!p.oldSlugs?.length && <p className="xs muted">{t('Earlier links (redirect here):', 'روابط سابقة (تحوّل إلى هنا):')} {p.oldSlugs.map(x => <code key={x}>{x}</code>)}</p>}
                    </div>
                  )}
                  {kind !== 'digital' && <Toggle checked={!!p.proof} onChange={v => up({ proof: v })} label={t('Send a proof for the customer to approve', 'إرسال بروفة لموافقة العميل')} sub={t('Optional. Off: we check the file and print. On: printing waits for the customer’s approval. You can still ask for a proof on any single order.', 'اختياري. إيقاف: نراجع الملف ونطبع. تشغيل: تنتظر الطباعة موافقة العميل. ويمكنك طلب بروفة لأي طلب منفرد.')} />}
                  <Toggle checked={p.stock === 'in'} onChange={v => up({ stock: v ? 'in' : 'out' })} label={t('Available to order', 'متاح للطلب')} sub={t('Turn off to hide the Add to cart button', 'أوقفه لإخفاء زر الإضافة للسلة')} />
                </Card>
                {kind !== 'digital' && (
                  <Card title={t('Customer design', 'تصميم العميل')}>
                    <p className="muted small">{t('How the customer gives you the design on this product page. Only the ones switched on are shown.', 'كيف يعطيك العميل التصميم في صفحة هذا المنتج. تظهر فقط الطرق المفعّلة.')}</p>
                    {(() => {
                      // a simple product has no design step until one way is switched on (allowArtwork); a variable one has it by default
                      const simple = kind === 'simple', open = !simple || !!p.allowArtwork;
                      const isOn = { upload: open && p.upload !== false, designer: open && !!p.designer, later: open && p.later !== false };
                      const flip = (k: 'upload' | 'designer' | 'later', v: boolean) => {
                        const next = { ...isOn, [k]: v };
                        up({ upload: next.upload, designer: next.designer, later: next.later, ...(simple ? { allowArtwork: next.upload || next.designer || next.later } : {}) });
                      };
                      return (<>
                        <Toggle checked={isOn.upload} onChange={v => flip('upload', v)} label={t('Upload my file', 'ارفع ملفي')} sub={t('PDF, AI or image, checked before printing', 'PDF أو AI أو صورة، يُراجع قبل الطباعة')} />
                        <Toggle checked={isOn.designer} onChange={v => flip('designer', v)} label={t('Design it online (Prime Designer)', 'صمّمه أونلاين (Prime Designer)')} sub={t('Stickers and die-cut cards: the editor opens at the chosen size', 'للملصقات والبطاقات المقصوصة: يفتح المصمم بالمقاس المختار')} />
                        <Toggle checked={isOn.later} onChange={v => flip('later', v)} label={t('Upload it later', 'يرفعه لاحقاً')} sub={t('From the order page after ordering', 'من صفحة الطلب بعد إتمامه')} />
                        {!isOn.upload && !isOn.designer && !isOn.later && <p className="xs warn-t">{t('All off: the product page has no design step (for ready-made items).', 'الكل مغلق: صفحة المنتج بدون خطوة تصميم (للمنتجات الجاهزة).')}</p>}
                      </>);
                    })()}
                  </Card>
                )}
                <Card title={t('Photos', 'الصور')}>
                  {live ? <ProductPhotos productId={existing ? p.id : null} images={p.images} onChange={images => { setP(x => ({ ...x, images })); if (existing) saveProduct({ ...existing, images }); }} /> : (
                  <div className="photos">
                    {p.images.map((s, i) => <div key={s + i} className="ph"><img src={img(s)} alt="" />{i === 0 && <span className="ph-main">{t('Main', 'الرئيسية')}</span>}<button type="button" className="ph-x" aria-label={t('Remove photo', 'حذف الصورة')} onClick={() => up({ images: p.images.filter((_, k) => k !== i) })}><X size={14} /></button></div>)}
                    <label className="ph add"><ImagePlus size={22} /><span className="small">{t('Add photos', 'إضافة صور')}</span><input type="file" accept="image/*" hidden onChange={() => up({ images: [...p.images, 'gifts-printing.jpg'] })} /></label>
                  </div>
                  )}
                </Card>
                {kind === 'digital' && (
                  <DigitalFile id={p.slug === 'new' || (existing && existing.kind !== 'digital') ? null : p.id} digital={p.digital} onChange={digital => setP(x => ({ ...x, digital }))} />
                )}
              </div>
              <ArabicPanel en={{ name: p.name.en, short: p.short.en }} ar={{ name: p.name.ar, short: p.short.ar }} status={p.arStatus}
                onChange={(ar, status) => { setP(x => ({ ...x, name: { ...x.name, ar: ar.name }, short: { ...x.short, ar: ar.short }, arStatus: status })); setDirty(true); }} />
              <Card title={t('Description (Arabic)', 'الوصف (عربي)')}>
                <div className="form one" dir="rtl" lang="ar">
                  <Field label="الوصف"><textarea className="inp" rows={9} value={p.desc?.ar ?? ''} placeholder={'يظهر في صفحة المنتج تحت الوصف المختصر.\nاتركي سطرًا فارغًا بين الفقرات، وابدئي السطر بـ "- " لعمل نقطة.'} onChange={e => up({ desc: { en: p.desc?.en ?? '', ar: e.target.value } })} /></Field>
                </div>
              </Card>
            </div>
          )}

          {tab === 'options' && (
            <div className="stack-g">
              {calcPriced ? (
                <Card title={t('Priced by a calculator', 'يُسعَّر بحاسبة')}><p className="muted">{t('This product’s size, material and quantity are set by its calculator (stickers, bags, UV DTF…), so its choices are not edited here.', 'المقاس والخامة والكمية لهذا المنتج تحددها حاسبته (ملصقات، أكياس، UV DTF…)، فلا تُعدَّل خياراته هنا.')}</p></Card>
              ) : (<>
              <div className="banner info"><Info size={18} />{t('Like WooCommerce attributes: add an option (Size, Paper, Cover…) and its values. A value can change the price by a percentage or a fixed amount, or have its own price for each quantity, plus its own specs shown to the customer.', 'مثل خصائص ووكومرس: أضيفي خياراً (المقاس، الورق، الغلاف…) وقيمه. القيمة تغيّر السعر بنسبة أو مبلغ ثابت، أو يكون لها سعرها الخاص لكل كمية، مع مواصفاتها التي يراها العميل.')}</div>
              {p.options.map((g, gi) => {
                const ownHere = g.values.some(v => v.tiers?.length);
                const ownElsewhere = !ownHere && p.options.some((o, k) => k !== gi && o.values.some(v => v.tiers?.length));
                return (
                <Card key={gi} title={<span className="og-h"><input className="inp bare" value={g.label} placeholder={t('Option name, e.g. Size', 'اسم الخيار، مثل Size')} onChange={e => setGroup(gi, { ...g, label: e.target.value })} aria-label={t('Option name (English)', 'اسم الخيار (إنجليزي)')} dir="ltr" />
                  <input className="inp bare ar" dir="rtl" lang="ar" value={g.labelAr ?? ''} placeholder={glossaryAr(g.label) !== g.label ? glossaryAr(g.label) : 'الاسم بالعربي'} onChange={e => setGroup(gi, { ...g, labelAr: e.target.value })} aria-label={t('Option name (Arabic)', 'اسم الخيار (عربي)')} /></span>}
                  action={<span className="og-acts">
                    <button type="button" className="ibtn" disabled={gi === 0} aria-label={t('Move up', 'تحريك لأعلى')} onClick={() => up({ options: p.options.map((x, i) => (i === gi - 1 ? g : i === gi ? p.options[gi - 1] : x)) })}><ArrowUp size={15} /></button>
                    <button type="button" className="ibtn" aria-label={t('Delete option', 'حذف الخيار')} onClick={() => up({ options: p.options.filter((_, i) => i !== gi) })}><Trash2 size={16} /></button>
                  </span>}>
                  <div className="vals">
                    {g.values.map((v, vi) => {
                      const setV = (nv: OptionValue) => setGroup(gi, { ...g, values: g.values.map((x, k) => (k === vi ? nv : x)) });
                      const eff = v.tiers?.length ? 'own' : v.unit !== undefined ? 'unit' : v.add ? 'add' : v.mult ? 'mult' : 'none';
                      const key = `${gi}-${vi}`, open = openSpecs.includes(key);
                      return (
                        <div key={vi} className={`val ${eff === 'own' ? 'own' : ''}`}>
                          <div className="val-row">
                            <label className="val-def" title={t('Chosen first', 'المختار أولاً')}><input type="radio" name={`def-${gi}`} checked={!!v.isDefault || (!g.values.some(x => x.isDefault) && vi === 0)} onChange={() => setGroup(gi, { ...g, values: g.values.map((x, k) => ({ ...x, isDefault: k === vi })) })} /><span className="sr-only">{t('Default', 'الافتراضي')}</span></label>
                            <ValuePhoto productId={existing && live ? p.id : null} image={v.image} onChange={image => setV({ ...v, image })} />
                            <input className="inp" dir="ltr" value={v.label} placeholder="A5" aria-label={t('Value (English)', 'القيمة (إنجليزي)')} onChange={e => setV({ ...v, label: e.target.value })} />
                            <input className="inp" dir="rtl" lang="ar" value={v.labelAr ?? ''} placeholder={glossaryAr(v.label) !== v.label ? glossaryAr(v.label) : 'بالعربي'} aria-label={t('Value (Arabic)', 'القيمة (عربي)')} onChange={e => setV({ ...v, labelAr: e.target.value })} />
                            <div className="effect">
                              <select className="inp" value={eff} aria-label={t('Price', 'السعر')} onChange={e => {
                                const k = e.target.value; const base = { id: v.id, label: v.label, labelAr: v.labelAr, isDefault: v.isDefault, image: v.image, details: v.details };
                                setV(k === 'own' ? { ...base, tiers: p.tiers.map(([q, b]) => [q, b] as [number, number]) } : k === 'unit' ? { ...base, unit: 0 } : k === 'add' ? { ...base, add: 1 } : k === 'mult' ? { ...base, mult: 1.1 } : base);
                              }}>
                                <option value="unit">{t('Price per piece', 'سعر الحبة')}</option>
                                <option value="none">{t('No price change', 'بدون سعر')}</option>
                                <option value="mult">{t('+ % of price', '+ نسبة من السعر')}</option>
                                <option value="add">{t('+ fixed KWD per order', '+ مبلغ ثابت للطلب')}</option>
                                {!ownElsewhere && <option value="own">{t('Own price per quantity', 'سعر خاص لكل كمية')}</option>}
                              </select>
                              {eff === 'unit' && <NumberInput className="inp num sm" min={0} step={0.005} value={v.unit ?? 0} onChange={e => setV({ ...v, unit: Math.max(0, +e.target.value || 0) })} aria-label={t('KWD per piece', 'د.ك للحبة')} />}
                              {eff === 'mult' && <NumberInput className="inp num sm" step={5} value={Math.round(((v.mult ?? 1) - 1) * 100)} onChange={e => setV({ ...v, mult: 1 + +e.target.value / 100 })} aria-label="%" />}
                              {eff === 'add' && <NumberInput className="inp num sm" step={0.5} value={v.add} onChange={e => setV({ ...v, add: +e.target.value })} aria-label="KWD" />}
                            </div>
                            <button type="button" className={`btn ghost sm ${v.details?.en || v.details?.ar ? 'has' : ''}`} aria-expanded={open} onClick={() => setOpenSpecs(s => (open ? s.filter(x => x !== key) : [...s, key]))}>{t('Description', 'الوصف')}{(v.details?.en || v.details?.ar) && <Check size={13} />}</button>
                            <button type="button" className="ibtn" aria-label={t('Remove value', 'حذف القيمة')} disabled={g.values.length < 2} onClick={() => setGroup(gi, { ...g, values: g.values.filter((_, k) => k !== vi) })}><X size={15} /></button>
                          </div>
                          {eff === 'own' && (
                            <div className="val-prices">
                              <small className="muted">{t('Price per piece for each quantity', 'سعر الحبة لكل كمية')}</small>
                              <div className="vp-grid">{p.tiers.map(([q]) => {
                                const total = v.tiers?.find(x => x[0] === q)?.[1] ?? 0;
                                return (
                                  <label key={q} className="vp"><span className="num">{q.toLocaleString('en-US')} {t('pcs', 'حبة')}</span>
                                    <NumberInput className="inp num sm" min={0} step={0.005} value={perPiece(q, total)} onChange={e => setV({ ...v, tiers: p.tiers.map(([qq, b]) => [qq, qq === q ? r3(qq * (+e.target.value || 0)) : v.tiers?.find(x => x[0] === qq)?.[1] ?? b] as [number, number]) })} />
                                    <small className="muted num">= {money(total)}</small></label>
                                );
                              })}</div>
                              <small className="muted xs">{t('Quantities come from the Pricing tab. A quantity left at 0 uses the product’s own tier price.', 'الكميات من تبويب التسعير. الكمية المتروكة 0 تستخدم سعر شريحة المنتج.')}</small>
                            </div>
                          )}
                          {open && (
                            <div className="val-specs">
                              <Field label="Description (English)"><textarea className="inp" dir="ltr" rows={4} value={v.details?.en ?? ''} placeholder={'100 sheets, 80gsm\nHard cover, spiral binding'} onChange={e => setV({ ...v, details: { en: e.target.value, ar: v.details?.ar ?? '' } })} /></Field>
                              <Field label="الوصف (عربي)"><textarea className="inp" dir="rtl" lang="ar" rows={4} value={v.details?.ar ?? ''} placeholder={'100 ورقة، 80 غم\nغلاف مقوّى، تجليد سلك'} onChange={e => setV({ ...v, details: { en: v.details?.en ?? '', ar: e.target.value } })} /></Field>
                              <small className="muted xs">{t('One line per point. The customer sees it under the choice when they pick it.', 'كل نقطة في سطر. يراه العميل تحت الاختيار عند اختياره.')}</small>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <QuickValues onAdd={labels => {
                    const have = new Set(g.values.map(v => v.label.trim().toLowerCase()));
                    const fresh = labels.filter(l => !have.has(l.toLowerCase())).map((l, k) => ({ id: `v${Date.now() + k}`, label: l, ...(ownHere ? { tiers: p.tiers.map(([q, b]) => [q, b] as [number, number]) } : { unit: 0 }) }));
                    const kept = g.values.filter(v => v.label.trim());   // the empty starter row goes
                    if (fresh.length) setGroup(gi, { ...g, values: [...kept, ...fresh] });
                  }} />
                </Card>
                );
              })}
              <Card title={t('Add an option', 'إضافة خيار')}>
                <div className="presets">{PRESETS.filter(x => !p.options.some(o => o.id === x.id)).map(x => <button key={x.id} type="button" className="chip-btn" onClick={() => up({ options: [...p.options, structuredClone(x)] })}><Plus size={14} />{tx(x.label)}</button>)}
                  <button type="button" className="chip-btn" onClick={() => up({ options: [...p.options, { id: `g${Date.now()}`, label: 'Size', values: [{ id: `v${Date.now()}`, label: '', unit: 0 }] }] })}><Plus size={14} />{t('Custom', 'مخصص')}</button></div>
              </Card>
              </>)}
            </div>
          )}

          {tab === 'pricing' && single && (
            <div className="g-2-1 start">
              <Card title={t('Price', 'السعر')}>
                <div className="form"><Field label={t('Price (KWD)', 'السعر (د.ك)')} hint={t('Three decimals, for example 4.500. Customers choose the quantity in the cart.', 'ثلاث خانات عشرية مثل 4.500. يختار العميل الكمية في السلة.')}><NumberInput className="inp num" min={0} step={0.001} value={price} onChange={e => up({ price: Math.max(0, +e.target.value || 0) })} /></Field></div>
              </Card>
              <SaleCard product={p} normal={price} single onChange={sale => up({ sale })} />
              <Card title={<span className="ar-title"><Sparkles size={17} />{t('Live preview', 'معاينة مباشرة')}</span>}>
                <div className="pv-total"><span className="muted">{t('Customer pays', 'يدفع العميل')}</span><b className="num">{money(onSale({ ...p, kind }, price))}</b>{onSale({ ...p, kind }, price) < price && <small className="muted num"><s>{money(price)}</s></small>}</div>
              </Card>
            </div>
          )}
          {tab === 'pricing' && !single && (
            <div className="g-2-1 start">
              <div className="stack-g">
                <Card title={t('Quantities and base price per piece', 'الكميات والسعر الأساسي للحبة')} action={<button type="button" className="btn ghost sm" onClick={() => up({ tiers: [...p.tiers, [p.tiers[p.tiers.length - 1][0] * 2, Math.round(p.tiers[p.tiers.length - 1][1] * 1.7 * 1000) / 1000]] })}><Plus size={14} />{t('Add tier', 'إضافة شريحة')}</button>}>
                  <div className="tiers">{p.tiers.map(([q, b], i) => (
                    <div key={i} className="tier">
                      <Field label={t('Quantity', 'الكمية')}><NumberInput className="inp num" min={1} value={q} onChange={e => { const n = +e.target.value; up({ tiers: p.tiers.map((x, k) => (k === i ? [n, n > 0 && q > 0 ? r3(n * perPiece(q, b)) : x[1]] : x)) }); }} /></Field>
                      <Field label={t('Base per piece (KWD)', 'الأساسي للحبة (د.ك)')} hint={i === 0 ? t('Keep 0 when the options carry the price.', 'اتركيه 0 إذا كانت الخيارات تحدد السعر.') : undefined}><NumberInput className="inp num" min={0} step={0.005} value={perPiece(q, b)} onChange={e => up({ tiers: p.tiers.map((x, k) => (k === i ? [x[0], r3(Math.max(1, x[0]) * (+e.target.value || 0))] : x)) })} /></Field>
                      <div className="tier-total"><small className="muted">{t('Total', 'الإجمالي')}</small><b className="num">{money(b)}</b></div>
                      <button type="button" className="ibtn" aria-label={t('Remove tier', 'حذف الشريحة')} disabled={p.tiers.length < 2} onClick={() => up({ tiers: p.tiers.filter((_, k) => k !== i) })}><Trash2 size={15} /></button>
                    </div>
                  ))}</div>
                </Card>
                <SaleCard product={p} normal={0} single={false} onChange={sale => up({ sale })} />
                <Card title={t('Price table', 'جدول الأسعار')} action={<div className="seg-sm"><button type="button" className={mode === 'matrix' ? 'on' : ''} onClick={() => setMode('matrix')}>{t('Matrix', 'مصفوفة')}</button><button type="button" className={mode === 'formula' ? 'on' : ''} onClick={() => setMode('formula')}>{t('Formula', 'معادلة')}</button></div>}>
                  {mode === 'matrix' ? (
                    <>
                      <p className="muted small">{t(`Final price by quantity and ${paper?.label.toLowerCase() ?? 'option'}, with the other options at their first value.`, `السعر النهائي حسب الكمية و${glossaryAr(paper?.label ?? 'option')}، مع بقية الخيارات على قيمتها الأولى.`)}</p>
                      <div className="tscroll"><table className="tbl matrix"><thead><tr><th>{t('Qty', 'الكمية')}</th>{paper?.values.map(v => <th key={v.id}>{tx(v.label)}</th>)}</tr></thead>
                        <tbody>{p.tiers.map(([q]) => <tr key={q}><th className="num">{q.toLocaleString('en-US')}</th>{paper?.values.map(v => { const pr = priceOf(p, { ...defaultSelection(p), qty: String(q), [paper.id]: v.id } as Selection); return <td key={v.id} className="num">{pr.total.toFixed(3)}</td>; })}</tr>)}</tbody></table></div>
                    </>
                  ) : (
                    <div className="formula">
                      <code dir="ltr">price = base(qty) {p.options.filter(o => o.values.some(v => v.mult)).map(o => `× ${o.label.toLowerCase()}%`).join(' ')} {p.options.filter(o => o.values.some(v => v.add)).map(o => `+ ${o.label.toLowerCase()}`).join(' ')}</code>
                      <p className="muted small">{t('Percent options multiply the base; fixed options are added once per order. Edit the numbers in Print options and Quantity tiers.', 'خيارات النسبة تضرب السعر الأساسي، والخيارات الثابتة تُضاف مرة واحدة للطلب. عدّل الأرقام من خيارات الطباعة وشرائح الكمية.')}</p>
                      <button type="button" className="btn ghost sm" onClick={() => notify(t('Formula copied', 'تم نسخ المعادلة'))}><Copy size={14} />{t('Copy', 'نسخ')}</button>
                    </div>
                  )}
                </Card>
              </div>
              <Card title={<span className="ar-title"><Sparkles size={17} />{t('Live preview', 'معاينة مباشرة')}</span>}>
                <div className="form">
                  {p.options.map(o => <Field key={o.id} label={tx(o.label)}><select className="inp" value={sel[o.id] ?? o.values[0]?.id} onChange={e => setSel(s => ({ ...s, [o.id]: e.target.value }))}>{o.values.map(v => <option key={v.id} value={v.id}>{tx(v.label) || '—'}</option>)}</select></Field>)}
                  <Field label={t('Quantity', 'الكمية')}><select className="inp" value={preview.qty} onChange={e => setSel(s => ({ ...s, qty: e.target.value }))}>{p.tiers.map(([q]) => <option key={q} value={q}>{q}</option>)}</select></Field>
                </div>
                <div className="pv-total"><span className="muted">{t('Customer pays', 'يدفع العميل')}</span><b className="num">{money(preview.total)}</b><small className="muted num">{money(preview.unit)} / {t('pc', 'قطعة')} · Deema {money(preview.total / 4)} × 4</small></div>
              </Card>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  );
}
