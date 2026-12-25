import NumberInput from '../../shared/NumberInput';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, FileText, Pencil, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { byPiece, defaultSelection, img, onSale, priceOf, products, type Product, type Selection } from '../../shared/data';
import { useLang, useMoney, type L10n } from '../../shared/i18n';
import { go } from '../../shared/router';
import BagCalculator, { type BagResult } from '../BagCalculator';
import { backgroundSpec } from '../UvBackground';
import CardCalculator, { cardInitial } from '../CardCalculator';
import StickerCalculator, { stickerInitial, type StickerResult } from '../StickerCalculator';
import { useStore, type CartLine, type ReorderResponse } from '../state';
import { UPLOAD_MAX_MB, limitLabel, shrinkToHeight } from '../uploadArtwork';
import { UploadBar, beginUpload } from '../uploads';
import { A, QtyStep, Segmented } from '../ui';

type Line = ReorderResponse['lines'][number];
type Custom = NonNullable<CartLine['custom']>;
/** One line of the earlier order as it will go to the cart. `edit` is set once the customer changes something. */
type Row = { src: Line; p: Product; keep: boolean; edit: (Custom & { valid: boolean; error?: string }) | null; newFile: { name: string; uploadId?: string; tooBig?: number } | null };

const ACCEPT = ['pdf', 'ai', 'eps', 'png', 'jpg', 'jpeg', 'tif', 'tiff'];
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const apiOf = (l: Line) => { const { productId: _p, qty: _q, ...rest } = l.line; return rest as Record<string, unknown>; };
const original = (l: Line): Custom => ({ total: l.total, qty: l.qty, spec: (l.spec ?? []).map(s => s.value), api: apiOf(l) });
const editable = (p: Product) => p.kind !== 'digital';

/** What the extra fields of the earlier order (gift box, printed name…) add to the price: they stay as they were. */
function extrasFee(p: Product, given: unknown): number {
  const g = (given ?? {}) as Record<string, string | string[]>;
  return (p.extras ?? []).reduce((s, f) => s + ([] as string[]).concat(g[f.key] ?? []).reduce((x, k) => x + (f.options?.find(o => o.key === k)?.price ?? 0), 0), 0);
}
function extrasSpec(p: Product, given: unknown): L10n[] {
  const g = (given ?? {}) as Record<string, string | string[]>;
  return (p.extras ?? []).filter(f => f.type !== 'note').flatMap(f => ([] as string[]).concat(g[f.key] ?? []).filter(Boolean).map(k => { const o = f.options?.find(x => x.key === k)?.label; return { en: `${f.label.en}: ${o?.en ?? k}`, ar: `${f.label.ar}: ${o?.ar ?? k}` }; }));
}

/** The approved design still fits: same size and shape. */
const samePiece = (a: unknown, b: unknown) => { const k = (x: unknown) => { const d = (x ?? {}) as { w?: number; h?: number; shape?: string }; return `${d.w}|${d.h}|${d.shape}`; }; return k(a) === k(b); };

/** Size, choices and quantity of one line, starting from what was ordered before. */
function Editor({ row, onChange }: { row: Row; onChange: (e: Row['edit']) => void }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { p, src } = row;
  const from = row.edit ?? original(src);
  const api0 = from.api ?? {};
  const [sel, setSel] = useState<Selection>(() => ({ ...defaultSelection(p), ...((api0.options ?? {}) as Record<string, string>), qty: String(from.qty) }));
  const fee = extrasFee(p, api0.extras), exSpec = extrasSpec(p, api0.extras);
  const keepExtras = api0.extras ? { extras: api0.extras } : {};

  if (p.card) return <CardCalculator card={p.card} initial={cardInitial(api0, from.qty)} onChange={(r: StickerResult) => onChange({ total: onSale(p, r.total), qty: r.qty, spec: r.spec, api: { ...r.api, ...(api0.design ? { design: api0.design } : {}) } /* the approved design stays */, valid: r.valid, error: r.error })} />;
  const bg = (api0.sticker as { background?: boolean } | undefined)?.background;   // UV DTF: what was confirmed for the earlier order stays
  if (p.calc) return <StickerCalculator model={p.calc} list={p.sheetList} initial={stickerInitial(p.calc, api0, from.qty)} onChange={(r: StickerResult) => onChange({ total: onSale(p, r.total), qty: r.qty, spec: typeof bg === 'boolean' ? [...r.spec, backgroundSpec(bg)] : r.spec, api: typeof bg === 'boolean' ? { ...r.api, sticker: { ...(r.api.sticker as object), background: bg } } : { ...r.api, ...(api0.design && samePiece(api0.diecut, r.api.diecut) ? { design: api0.design } : {}) }, valid: r.valid, error: r.error })} />;
  if (p.bag || p.slug === 'paper-bags') return <BagCalculator initial={{ ...(api0.bag as object | undefined), qty: from.qty }} onChange={(b: BagResult) => onChange({
    total: onSale(p, b.total), qty: b.qty, spec: [`${b.input.w} × ${b.input.h} × ${b.input.d} cm`, b.paper.label, b.handle.label], valid: b.valid && !b.quote, error: b.valid && !b.quote ? undefined : t('Check the bag size and quantity.', 'راجع مقاس الكيس والكمية.'),
    api: { bag: { w: b.input.w, h: b.input.h, d: b.input.d, paper: b.input.paper, handle: b.input.handle } } })} />;

  if (p.kind === 'simple') {
    const setQty = (n: number) => { const q = Math.min(1_000_000, Math.max(1, Math.round(n) || 1)); onChange({ total: r3(onSale(p, p.price ?? p.tiers[0]?.[1] ?? 0) * q + fee), qty: q, spec: exSpec, api: api0, valid: true }); };
    return (
      <div className="opt"><div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div>
        <div className="bag-num big"><span className="bag-num-in" dir="ltr">
          <button type="button" onClick={() => setQty(from.qty - 1)} aria-label={t('One less', 'إنقاص واحد')}>−</button>
          <NumberInput keep inputMode="numeric" min={1} value={from.qty} aria-label={t('Quantity', 'الكمية')} onChange={e => setQty(parseInt(e.target.value, 10))} />
          <button type="button" onClick={() => setQty(from.qty + 1)} aria-label={t('One more', 'زيادة واحد')}>+</button></span></div>
      </div>);
  }
  const pick = (patch: Record<string, string>) => {
    const n = { ...sel, ...patch } as Selection; setSel(n);
    const pr = priceOf(p, n);
    onChange({ total: r3(pr.total + fee), qty: pr.qty, spec: [...pr.lines.map(l => l.value), ...exSpec], valid: true, api: { options: Object.fromEntries(Object.entries(n).filter(([k]) => k !== 'qty')), ...keepExtras } });
  };
  return (
    <>
      {p.options.filter(o => o.values.length > 1).map(o => (
        <div className="opt" key={o.id}><div className="opt-h"><span>{tx(o.label)}</span></div>
          <Segmented label={tx(o.label)} value={sel[o.id]} onChange={v => pick({ [o.id]: v })} options={o.values.map(v => ({ id: v.id, label: tx(v.label) }))} /></div>
      ))}
      <div className="opt"><div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div>
        {byPiece(p) ? <QtyStep value={Number(sel.qty) || 1} onChange={q => pick({ qty: String(q) })} /> : <div className="qty-grid" role="radiogroup" aria-label={t('Quantity', 'الكمية')}>
          {p.tiers.map(([q]) => { const pr = priceOf(p, { ...sel, qty: String(q) }), on = sel.qty === String(q); return (
            <button key={q} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => pick({ qty: String(q) })}><b className="num">{q.toLocaleString('en-US')}</b><span className="num">{money(r3(pr.total + fee))}</span></button>); })}
        </div>}{p.anyQty && <div className="qty-any"><span>{t('Or any number', 'أو اختر أي عدد')}</span><QtyStep value={Number(sel.qty) || 1} onChange={q => pick({ qty: String(q) })} /></div>}</div>
    </>
  );
}

/** Order again: the earlier order, ready to repeat as it was or after changing sizes, quantities, files, or leaving items out. */
export default function ReorderPage({ number, token }: { number: string; token?: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { addLines, showToast } = useStore();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [skipped, setSkipped] = useState<ReorderResponse['skipped']>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const auth = token && token !== '-' ? `?token=${encodeURIComponent(token)}` : '';

  useEffect(() => {
    let on = true;
    api.post<ReorderResponse>(`/orders/${encodeURIComponent(number)}/reorder${auth}`, {}).then(r => {
      if (!on) return;
      const known = r.lines.flatMap(src => { const p = products.find(x => x.id === src.line.productId); return p ? [{ src, p, keep: true, edit: null, newFile: null }] : []; });
      setRows(known);
      setSkipped([...r.skipped, ...r.lines.filter(l => !products.some(x => x.id === l.line.productId)).map(l => ({ name: l.name, reason: '' }))]);
    }).catch(e => { if (on) setErr(e instanceof ApiError && e.status === 404 ? t('We could not find this order. Sign in, or open it from the link in your email.', 'لم نجد هذا الطلب. سجّل الدخول أو افتحه من الرابط في بريدك.') : t('Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.')); });
    return () => { on = false; };
  }, [number, auth]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (i: number, p: Partial<Row>) => setRows(rs => rs && rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const changed = !!rows?.some(r => !r.keep || r.edit || r.newFile);
  const kept = useMemo(() => (rows ?? []).filter(r => r.keep), [rows]);
  const total = r3(kept.reduce((s, r) => s + (r.edit ?? r.src).total, 0));
  const reset = () => { setOpen(null); setErr(''); setRows(rs => rs && rs.map(r => ({ ...r, keep: true, edit: null, newFile: null }))); };

  const chooseFile = async (i: number, f0: File) => {
    let f = f0; const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ACCEPT.includes(ext)) { setErr(t('This file type is not supported. Upload a PDF, AI, EPS, TIFF, PNG or JPG.', 'نوع الملف غير مدعوم. ارفع ملف PDF أو AI أو EPS أو TIFF أو PNG أو JPG.')); return; }
    setErr('');
    if (rows![i].p.printPrep === 'pop_box') f = (await shrinkToHeight(f)).file;
    if (f.size > UPLOAD_MAX_MB * 1048576) { patch(i, { newFile: { name: f.name, tooBig: f.size } }); return; }
    patch(i, { newFile: { name: f.name, uploadId: beginUpload(f) } });
  };
  const add = () => {
    const bad = (rows ?? []).findIndex(r => r.keep && r.edit && !r.edit.valid);
    if (bad >= 0) { setOpen(bad); setErr(rows![bad].edit!.error || t('Check the size and quantity.', 'راجع المقاس والكمية.')); return; }
    addLines(kept.map(r => {
      const { valid: _v, error: _e, ...custom } = r.edit ?? { ...original(r.src), valid: true, error: undefined };
      const artwork: CartLine['artwork'] = r.newFile ? (r.newFile.tooBig ? { kind: 'later', file: r.newFile.name, tooBig: r.newFile.tooBig } : { kind: 'upload', file: r.newFile.name, uploadId: r.newFile.uploadId })
        : r.src.reuse ? { kind: 'upload', file: r.src.files.join('، '), reuse: r.src.reuse } : { kind: 'later' };
      if (r.newFile && (custom.api?.design || custom.api?.cup || custom.api?.stand || custom.api?.months)) { const { design: _d, cup: _c, stand: _s, months: _m, ...rest } = custom.api; custom.api = rest; }   // another file: the earlier placement does not belong to it
      return { productId: r.p.id, sel: { qty: String(custom.qty) } as Selection, artwork, custom };
    }));
    showToast(t('Added to your cart', 'أُضيف إلى سلتك'));
    go('cart');
  };

  if (!rows) return <div className="wrap page narrow">{err ? <><p className="field-err" role="alert"><AlertCircle size={14} />{err}</p><A to="account" className="btn ghost">{t('My account', 'حسابي')}</A></> : <p className="muted">{t('Loading…', 'جارٍ التحميل…')}</p>}</div>;
  return (
    <div className="wrap page narrow reorder">
      <div className="page-h"><h1>{t('Order again', 'إعادة الطلب')}</h1>
        <p className="muted">{t('Repeat order', 'كرّر الطلب')} <span className="num">{number}</span> {t('as it was, or change what you need first. Prices are today’s.', 'كما هو، أو عدّل ما تريد أولاً. الأسعار حسب اليوم.')}</p></div>
      {skipped.length > 0 && <p className="info-note">{t('No longer available: ', 'لم يعد متوفراً: ')}{skipped.map(s => tx(s.name)).join(t(', ', '، '))}</p>}
      <div className="lines">
        {rows.map((r, i) => {
          const now = r.edit ?? original(r.src), isOpen = open === i && r.keep;
          const takesFile = r.p.kind !== 'digital' && !r.p.readyMade && (r.p.kind !== 'simple' || r.p.allowArtwork) && r.p.upload !== false;
          return (
            <article key={r.src.reuse?.item ?? i} className={`re-item ${r.keep ? '' : 'off'}`}>
              <div className="re-top">
                <img src={img(r.p.images[0])} alt="" />
                <div className="line-b">
                  <div className="line-top"><h3>{tx(r.p.name)}</h3><b className="num">{money(now.total)}</b></div>
                  <p className="muted small">{now.spec.map(x => tx(x)).filter(Boolean).join(' · ')}{now.spec.length ? ' · ' : ''}<span className="num">{now.qty.toLocaleString('en-US')}</span> {t('pcs', 'قطعة')}</p>
                  {r.keep && takesFile && (r.newFile ? <><span className="art-chip"><FileText size={14} /><bdi>{r.newFile.name}</bdi></span><UploadBar id={r.newFile.uploadId} compact /></>
                    : r.src.reuse ? <span className="art-chip"><Check size={14} />{t('Your earlier design: ', 'تصميمك السابق: ')}<bdi>{r.src.files.join('، ')}</bdi></span>
                      : r.src.filesGone ? <p className="small warn-t">{t('We no longer keep the earlier design file. Upload it again, or send it after ordering.', 'لم يعد ملف التصميم السابق محفوظاً لدينا. ارفعه مجدداً أو أرسله بعد الطلب.')}</p> : null)}
                </div>
              </div>
              <div className="re-acts">
                {r.keep ? <>
                  {editable(r.p) && <button type="button" className="btn ghost sm" aria-expanded={isOpen} onClick={() => { setErr(''); setOpen(isOpen ? null : i); }}>{isOpen ? <Check size={15} /> : <Pencil size={15} />}{isOpen ? t('Done', 'تم') : r.p.calc || r.p.bag ? t('Size and quantity', 'المقاس والكمية') : t('Change', 'تعديل')}</button>}
                  {takesFile && <><button type="button" className="linkbtn" onClick={() => inputs.current[i]?.click()}>{r.src.reuse || r.newFile ? t('Use another file', 'ملف آخر') : t('Upload the design', 'رفع التصميم')}</button>
                    <input ref={el => { inputs.current[i] = el; }} type="file" hidden accept={ACCEPT.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void chooseFile(i, f); }} /></>}
                  <button type="button" className="linkbtn danger" onClick={() => { patch(i, { keep: false }); if (open === i) setOpen(null); }}><Trash2 size={15} />{t('Leave out', 'إزالة')}</button>
                </> : <button type="button" className="linkbtn" onClick={() => patch(i, { keep: true })}><RotateCcw size={15} />{t('Put it back', 'إرجاعه')}</button>}
              </div>
              {isOpen && <div className="re-edit"><Editor key={i} row={r} onChange={edit => {
                // the same line as before (just opened, or changed and set back) is not a change
                const same = !!edit && edit.valid && edit.qty === r.src.qty && edit.total === r.src.total && JSON.stringify(norm(edit.api)) === JSON.stringify(norm(apiOf(r.src)));
                patch(i, { edit: same ? null : edit });
              }} /></div>}
            </article>
          );
        })}
      </div>
      {rows.length === 0 && <p className="muted">{t('None of these items can be ordered again right now.', 'لا يمكن إعادة طلب أي من هذه المنتجات حالياً.')}</p>}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {rows.length > 0 && <div className="re-bar">
        <div className="re-sum"><span className="muted">{t('Total', 'الإجمالي')}</span><b className="num" aria-live="polite">{money(total)}</b></div>
        <button type="button" className="btn primary" disabled={!kept.length} onClick={add}><RefreshCw size={16} />{changed ? t('Add to cart with changes', 'أضف إلى السلة مع التعديلات') : t('Order again as it was', 'أعد الطلب كما هو')}</button>
        {changed && <button type="button" className="linkbtn" onClick={reset}><RotateCcw size={15} />{t('Undo all changes', 'تراجع عن كل التعديلات')}</button>}
      </div>}
      {rows.some(r => r.newFile?.tooBig) && <p className="muted small">{t(`Files above ${limitLabel()} are sent by email or WhatsApp after ordering.`, `الملفات الأكبر من ${limitLabel()} تُرسل بالإيميل أو واتساب بعد الطلب.`)}</p>}
    </div>
  );
}

/** Inputs in one order and without empty or false values, so an untouched line compares equal to the earlier one. */
function norm(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined && x !== false && x !== '' && !(x && typeof x === 'object' && !Object.keys(x).length)).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, norm(x)]));
}
