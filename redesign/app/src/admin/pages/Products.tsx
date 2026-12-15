import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, Copy, ImagePlus, Languages, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { GLOSSARY, glossaryAr } from '../../shared/glossary';
import { categories, defaultSelection, img, priceOf, products as seed, type OptionGroup, type Product, type Selection } from '../../shared/data';
import { go } from '../../shared/router';
import { A, Card, Field, PageHead, Pill, Tabs, Toggle, useAdmin } from '../ui';

/* ---------- auto-translation (prototype stand-in) ----------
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

/* ============================== LIST ============================== */
export function ProductsPage() {
  const { t, tx } = useLang();
  const money = useMoney();
  const { products } = useAdmin();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'published' | 'draft'>('all');
  const list = products.filter(p => (tab === 'all' || p.status === tab) && (!q || p.name.en.toLowerCase().includes(q.toLowerCase()) || p.name.ar.includes(q)));
  return (
    <>
      <PageHead title={t('Products', 'المنتجات')} sub={t('Write each product once, in English. Arabic is generated automatically.', 'اكتب المنتج مرة واحدة بالإنجليزي، والعربي يُولَّد تلقائياً.')}
        actions={<button type="button" className="btn primary" onClick={() => go('products/new')}><Plus size={16} />{t('Add product', 'إضافة منتج')}</button>} />
      <div className="filters">
        <Tabs value={tab} onChange={setTab} items={[{ id: 'all', label: t('All', 'الكل'), n: products.length }, { id: 'published', label: t('Live', 'منشور'), n: products.filter(p => p.status === 'published').length }, { id: 'draft', label: t('Drafts', 'مسودات'), n: products.filter(p => p.status === 'draft').length }]} />
        <input className="inp" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search products', 'ابحث عن منتج')} aria-label={t('Search products', 'ابحث عن منتج')} />
      </div>
      <div className="pgrid">
        {list.map(p => (
          <A key={p.id} to={`products/${p.slug}`} className="pitem">
            <img src={img(p.images[0])} alt="" />
            <div className="pitem-b">
              <div className="pitem-t"><b>{tx(p.name)}</b>{p.status === 'draft' ? <Pill tone="muted">{t('Draft', 'مسودة')}</Pill> : <Pill tone="ok">{t('Live', 'منشور')}</Pill>}</div>
              <small className="muted">{tx(categories.find(c => c.id === p.cat)?.name ?? '')} · {t('from', 'من')} <span className="num">{money(p.tiers[0][1])}</span></small>
              <div className="pitem-f">
                <span className="muted small num">{p.sold.toLocaleString('en-US')} {t('sold', 'مبيع')}</span>
                <span className={`ar-badge ${p.arStatus}`}><Languages size={13} />{p.arStatus === 'auto' ? t('Arabic: auto', 'العربي: تلقائي') : p.arStatus === 'edited' ? t('Arabic: edited', 'العربي: معدّل') : t('Arabic: reviewed', 'العربي: تمت مراجعته')}</span>
              </div>
            </div>
          </A>
        ))}
      </div>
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

function blankProduct(): Product {
  return { id: Date.now(), slug: 'new', cat: 'stationery', status: 'draft', stock: 'in', sold: 0, arStatus: 'auto', name: { en: '', ar: '' }, short: { en: '', ar: '' }, images: ['digital-download.jpg'], tiers: [[100, 5], [250, 9], [500, 15]], options: [PRESETS[1]], turnaround: 2, designer: true };
}

function ArabicPanel({ en, ar, status, onChange }: { en: { name: string; short: string }; ar: { name: string; short: string }; status: Product['arStatus']; onChange: (ar: { name: string; short: string }, status: Product['arStatus']) => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const [unknown, setUnknown] = useState<string[]>([]);
  const run = () => {
    setBusy(true);
    const n = translate(en.name), s = translate(en.short);
    window.setTimeout(() => { setBusy(false); setUnknown([...n.unknown, ...s.unknown]); onChange({ name: n.ar, short: s.ar }, 'auto'); }, 650);
  };
  // Re-translate automatically when the English changes, unless Arabic was edited by hand (locked).
  const first = useRef(`${en.name}|${en.short}`);
  useEffect(() => {
    if (status === 'edited' || `${en.name}|${en.short}` === first.current) return;
    first.current = '';
    const id = window.setTimeout(run, 700);
    return () => window.clearTimeout(id);
  }, [en.name, en.short]); // eslint-disable-line
  return (
    <Card className="ar-panel" title={<span className="ar-title"><Languages size={18} />{t('Arabic (automatic)', 'العربية (تلقائي)')}</span>}
      action={busy ? <span className="muted small"><RefreshCw size={14} className="spin" /> {t('Translating…', 'جارٍ الترجمة…')}</span>
        : status === 'edited' ? <Pill tone="info">{t('Edited by hand, locked', 'معدّل يدوياً، مقفل')}</Pill>
        : unknown.length ? <Pill tone="warn">{t(`${unknown.length} terms to review`, `${unknown.length} مصطلحات للمراجعة`)}</Pill>
        : <Pill tone="ok">{t('Glossary-checked', 'مطابق للمسرد')}</Pill>}>
      <div dir="rtl" lang="ar" className="ar-body">
        {edit ? (
          <>
            <Field label="اسم المنتج"><input className="inp" value={ar.name} onChange={e => onChange({ ...ar, name: e.target.value }, 'edited')} /></Field>
            <Field label="الوصف المختصر"><textarea className="inp" rows={3} value={ar.short} onChange={e => onChange({ ...ar, short: e.target.value }, 'edited')} /></Field>
          </>
        ) : (
          <>
            <p className="ar-name">{ar.name || <span className="muted">يظهر الاسم العربي هنا تلقائياً</span>}</p>
            <p className="muted">{ar.short || 'ويظهر الوصف بعد كتابته بالإنجليزي.'}</p>
          </>
        )}
      </div>
      {unknown.length > 0 && status !== 'edited' && <p className="xs warn-t">{t('Not in the glossary yet:', 'غير موجودة في المسرد بعد:')} {unknown.map(u => <code key={u}>{u}</code>)} — {t('add them once in Settings › Languages and every product reuses them.', 'أضفها مرة واحدة في الإعدادات › اللغات وتُستخدم لكل المنتجات.')}</p>}
      <div className="btns">
        <button type="button" className="btn ghost sm" onClick={() => setEdit(!edit)}>{edit ? t('Done', 'تم') : t('Edit Arabic', 'تعديل العربي')}</button>
        <button type="button" className="btn ghost sm" onClick={() => { onChange(ar, 'auto'); run(); }}><RefreshCw size={14} />{t('Re-translate', 'إعادة الترجمة')}</button>
        {status !== 'reviewed' && !edit && <button type="button" className="btn ghost sm" onClick={() => onChange(ar, 'reviewed')}><Check size={14} />{t('Mark reviewed', 'تمت المراجعة')}</button>}
      </div>
      <p className="muted xs">{t('Option names (paper, finish, sizes) come from the glossary, so they are always exact. The storefront never translates on the fly.', 'أسماء الخيارات (الورق والتشطيب والمقاسات) تأتي من المسرد، فتكون دقيقة دائماً. ولا يترجم المتجر أثناء العرض.')}</p>
    </Card>
  );
}

export function ProductEditor({ id }: { id: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { products, saveProduct, notify } = useAdmin();
  const existing = products.find(p => p.slug === id);
  const [p, setP] = useState<Product>(() => existing ? structuredClone(existing) : blankProduct());
  const [tab, setTab] = useState<'details' | 'options' | 'pricing'>('details');
  const [mode, setMode] = useState<'matrix' | 'formula'>('matrix');
  const [sel, setSel] = useState<Selection>(() => defaultSelection(p));
  const [dirty, setDirty] = useState(false);
  const up = (patch: Partial<Product>) => { setP(x => ({ ...x, ...patch })); setDirty(true); };
  useEffect(() => { setSel(s => ({ ...defaultSelection(p), ...s })); }, [p.options, p.tiers]); // eslint-disable-line
  const preview = useMemo(() => priceOf(p, { ...defaultSelection(p), ...sel, qty: p.tiers.some(x => String(x[0]) === sel.qty) ? sel.qty : String(p.tiers[0][0]) }), [p, sel]);
  const paper = p.options.find(o => o.id === 'paper' || o.label === 'Material' || o.label === 'Paper') ?? p.options[0];

  const setGroup = (gi: number, g: OptionGroup) => up({ options: p.options.map((x, i) => (i === gi ? g : x)) });
  const save = (publish?: boolean) => {
    const slug = p.slug === 'new' ? (p.name.en || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : p.slug;
    const out = { ...p, slug, status: publish ? 'published' as const : p.status };
    saveProduct(out); setP(out); setDirty(false);
    notify(publish ? t('Published in English and Arabic', 'نُشر بالإنجليزي والعربي') : t('Saved', 'تم الحفظ'));
    if (p.slug === 'new') go(`products/${slug}`);
  };

  return (
    <>
      <button type="button" className="back" onClick={() => go('products')}><ArrowLeft size={16} className="flip" />{t('Products', 'المنتجات')}</button>
      <PageHead title={p.name.en || t('New product', 'منتج جديد')} sub={p.status === 'draft' ? t('Draft · not visible in the store', 'مسودة · غير ظاهرة في المتجر') : t('Live in the store', 'منشور في المتجر')}
        actions={<>
          {dirty && <span className="muted small">{t('Unsaved changes', 'تغييرات غير محفوظة')}</span>}
          <button type="button" className="btn ghost" onClick={() => save()}>{t('Save', 'حفظ')}</button>
          {p.status === 'draft' && <button type="button" className="btn primary" disabled={!p.name.en} onClick={() => save(true)}>{t('Publish', 'نشر')}</button>}
        </>} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'details', label: t('Details', 'التفاصيل') }, { id: 'options', label: t('Print options', 'خيارات الطباعة'), n: p.options.length }, { id: 'pricing', label: t('Pricing', 'التسعير') }]} />

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .18 }}>
          {tab === 'details' && (
            <div className="g-2-1 start">
              <div className="stack-g">
                <Card title={t('Product (English)', 'المنتج (بالإنجليزي)')}>
                  <div className="form" dir="ltr" lang="en">
                    <Field label="Name" wide><input className="inp" value={p.name.en} placeholder="e.g. Business cards" onChange={e => up({ name: { ...p.name, en: e.target.value } })} /></Field>
                    <Field label="Short description" wide><textarea className="inp" rows={3} value={p.short.en} placeholder="One or two sentences customers read first." onChange={e => up({ short: { ...p.short, en: e.target.value } })} /></Field>
                  </div>
                  <div className="form">
                    <Field label={t('Category', 'الفئة')}><select className="inp" value={p.cat} onChange={e => up({ cat: e.target.value })}>{categories.map(c => <option key={c.id} value={c.id}>{tx(c.name)}</option>)}</select></Field>
                    <Field label={t('Ready in (working days after proof)', 'الجاهزية (أيام عمل بعد البروفة)')}><input className="inp num" type="number" min={1} value={p.turnaround} onChange={e => up({ turnaround: +e.target.value })} /></Field>
                  </div>
                  <Toggle checked={p.designer} onChange={v => up({ designer: v })} label={t('Allow “Design online” (Prime Designer)', 'السماح بـ«صمّم أونلاين» (Prime Designer)')} />
                  <Toggle checked={p.stock === 'in'} onChange={v => up({ stock: v ? 'in' : 'out' })} label={t('Available to order', 'متاح للطلب')} sub={t('Turn off to hide the Add to cart button', 'أوقفه لإخفاء زر الإضافة للسلة')} />
                </Card>
                <Card title={t('Photos', 'الصور')}>
                  <div className="photos">
                    {p.images.map((s, i) => <div key={s + i} className="ph"><img src={img(s)} alt="" />{i === 0 && <span className="ph-main">{t('Main', 'الرئيسية')}</span>}<button type="button" className="ph-x" aria-label={t('Remove photo', 'حذف الصورة')} onClick={() => up({ images: p.images.filter((_, k) => k !== i) })}><X size={14} /></button></div>)}
                    <label className="ph add"><ImagePlus size={22} /><span className="small">{t('Add photos', 'إضافة صور')}</span><input type="file" accept="image/*" hidden onChange={() => up({ images: [...p.images, 'gifts-printing.jpg'] })} /></label>
                  </div>
                </Card>
              </div>
              <ArabicPanel en={{ name: p.name.en, short: p.short.en }} ar={{ name: p.name.ar, short: p.short.ar }} status={p.arStatus}
                onChange={(ar, status) => { setP(x => ({ ...x, name: { ...x.name, ar: ar.name }, short: { ...x.short, ar: ar.short }, arStatus: status })); setDirty(true); }} />
            </div>
          )}

          {tab === 'options' && (
            <div className="stack-g">
              {p.options.map((g, gi) => (
                <Card key={gi} title={<span className="og-h"><input className="inp bare" value={g.label} onChange={e => setGroup(gi, { ...g, label: e.target.value })} aria-label={t('Option name', 'اسم الخيار')} dir="ltr" /><small className="muted">{glossaryAr(g.label)}</small></span>}
                  action={<button type="button" className="ibtn" aria-label={t('Delete option', 'حذف الخيار')} onClick={() => up({ options: p.options.filter((_, i) => i !== gi) })}><Trash2 size={16} /></button>}>
                  <div className="tscroll">
                    <table className="tbl compact">
                      <thead><tr><th>{t('Value (English)', 'القيمة (إنجليزي)')}</th><th>{t('Arabic', 'العربي')}</th><th>{t('Price effect', 'أثر السعر')}</th><th /></tr></thead>
                      <tbody>{g.values.map((v, vi) => {
                        const setV = (nv: typeof v) => setGroup(gi, { ...g, values: g.values.map((x, k) => (k === vi ? nv : x)) });
                        const kind = v.add ? 'add' : v.mult ? 'mult' : 'none';
                        return (
                          <tr key={vi}>
                            <td><input className="inp" dir="ltr" value={v.label} onChange={e => setV({ ...v, label: e.target.value })} /></td>
                            <td dir="rtl" className={glossaryAr(v.label) === v.label && /[a-z]/i.test(v.label) ? 'warn-t small' : 'small'}>{glossaryAr(v.label)}</td>
                            <td><div className="effect">
                              <select className="inp" value={kind} onChange={e => setV({ id: v.id, label: v.label, ...(e.target.value === 'add' ? { add: 1 } : e.target.value === 'mult' ? { mult: 1.1 } : {}) })} aria-label={t('Effect type', 'نوع الأثر')}>
                                <option value="none">{t('No change', 'بدون تغيير')}</option><option value="mult">{t('+ % of price', '+ نسبة من السعر')}</option><option value="add">{t('+ fixed KWD', '+ مبلغ ثابت')}</option>
                              </select>
                              {kind === 'mult' && <input className="inp num sm" type="number" step={5} value={Math.round(((v.mult ?? 1) - 1) * 100)} onChange={e => setV({ ...v, mult: 1 + +e.target.value / 100 })} aria-label="%" />}
                              {kind === 'add' && <input className="inp num sm" type="number" step={0.5} value={v.add} onChange={e => setV({ ...v, add: +e.target.value })} aria-label="KWD" />}
                            </div></td>
                            <td><button type="button" className="ibtn" aria-label={t('Remove value', 'حذف القيمة')} onClick={() => setGroup(gi, { ...g, values: g.values.filter((_, k) => k !== vi) })}><X size={15} /></button></td>
                          </tr>
                        );
                      })}</tbody>
                    </table>
                  </div>
                  <button type="button" className="btn ghost sm" onClick={() => setGroup(gi, { ...g, values: [...g.values, { id: `v${Date.now()}`, label: '' }] })}><Plus size={14} />{t('Add value', 'إضافة قيمة')}</button>
                </Card>
              ))}
              <Card title={t('Add an option', 'إضافة خيار')}>
                <div className="presets">{PRESETS.filter(x => !p.options.some(o => o.id === x.id)).map(x => <button key={x.id} type="button" className="chip-btn" onClick={() => up({ options: [...p.options, structuredClone(x)] })}><Plus size={14} />{tx(x.label)}</button>)}
                  <button type="button" className="chip-btn" onClick={() => up({ options: [...p.options, { id: `g${Date.now()}`, label: 'New option', values: [{ id: 'a', label: '' }] }] })}><Plus size={14} />{t('Custom', 'مخصص')}</button></div>
              </Card>
            </div>
          )}

          {tab === 'pricing' && (
            <div className="g-2-1 start">
              <div className="stack-g">
                <Card title={t('Quantity tiers (base price)', 'شرائح الكمية (السعر الأساسي)')} action={<button type="button" className="btn ghost sm" onClick={() => up({ tiers: [...p.tiers, [p.tiers[p.tiers.length - 1][0] * 2, Math.round(p.tiers[p.tiers.length - 1][1] * 1.7 * 1000) / 1000]] })}><Plus size={14} />{t('Add tier', 'إضافة شريحة')}</button>}>
                  <div className="tiers">{p.tiers.map(([q, b], i) => (
                    <div key={i} className="tier">
                      <Field label={t('Quantity', 'الكمية')}><input className="inp num" type="number" value={q} onChange={e => up({ tiers: p.tiers.map((x, k) => (k === i ? [+e.target.value, x[1]] : x)) })} /></Field>
                      <Field label={t('Base (KWD)', 'الأساسي (د.ك)')}><input className="inp num" type="number" step={0.25} value={b} onChange={e => up({ tiers: p.tiers.map((x, k) => (k === i ? [x[0], +e.target.value] : x)) })} /></Field>
                      <span className="muted xs num">{money(b / q)} / {t('pc', 'قطعة')}</span>
                      <button type="button" className="ibtn" aria-label={t('Remove tier', 'حذف الشريحة')} disabled={p.tiers.length < 2} onClick={() => up({ tiers: p.tiers.filter((_, k) => k !== i) })}><Trash2 size={15} /></button>
                    </div>
                  ))}</div>
                </Card>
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
