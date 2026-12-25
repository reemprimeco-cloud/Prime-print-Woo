import { InvoiceDoc } from '../InvoiceDoc';
import { OrderDigitalFiles } from '../DigitalFile';
import ProofCard from '../ProofCard';
import EditContact from '../EditContact';
import PaymentRefs from '../PaymentRefs';
import OrderCard, { byUrgency, newestFirst, orderedAt } from '../OrderCard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, CreditCard, Download, FileText, Kanban, List, MapPin, MessageCircle, Pencil, Phone, Printer, Receipt, Scissors, Send, XCircle, Copy, Ruler } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { findGov, flowFor, img, STAGES, stageLabel, type Order, type Stage } from '../../shared/data';
import { go } from '../../shared/router';
import { api, ApiError } from '../../shared/api';
import { saveBlob, saveCsv } from '../download';
import { A, Card, ConfirmModal, Modal, PageHead, Pill, StagePill, useAdmin, waLink } from '../ui';

const PAY: Record<Order['payment']['method'], { en: string; ar: string }> = { knet: { en: 'KNET', ar: 'كي نت' }, card: { en: 'Card', ar: 'بطاقة' }, deema: { en: 'Deema', ar: 'ديما' } };
const nextStage = (o: Order): Stage | null => { if (o.shipping.method === 'digital') return null; const f = flowFor(o).filter(s => o.shipping.method !== 'pickup' || s !== 'delivery'); const i = f.indexOf(o.stage); if (i < 0 || i >= f.length - 1) return null; if (o.proof === 'sent' || o.proof === 'changes') return f[i + 1]; return f.slice(i + 1).find(s => !OPTIONAL_STAGES.includes(s)) ?? f[i + 1]; };
/** Artwork check, proof sent and approved are optional: the main button goes straight to the next required step; these stay available as side steps. */
const OPTIONAL_STAGES: Stage[] = ['artwork', 'proof', 'approved'];
const sideStages = (o: Order): Stage[] => { if (o.shipping.method === 'digital') return []; const f = flowFor(o); const i = f.indexOf(o.stage), n = nextStage(o); const j = n ? f.indexOf(n) : -1; return i < 0 || j < 0 ? [] : f.slice(i + 1, j).filter(s => s === 'artwork'); };

/* ============================== PIPELINE ============================== */
export function OrdersPage() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { orders, queueMoves, notify, customerOf, loadError, refresh, live } = useAdmin();
  const [making, setMaking] = useState(false);
  const [view, setView] = useState<'board' | 'table'>('board');   // three stages fit every screen: side by side on a computer, one under another on a phone
  const [allDone, setAllDone] = useState(false);
  const [q, setQ] = useState('');
  const [pay, setPay] = useState<'all' | Order['payment']['method']>('all');
  const [stage, setStage] = useState<'all' | Stage>('all');
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [sel, setSel] = useState<number[]>([]);

  const filtered = useMemo(() => orders.filter(o => {
    const c = customerOf(o);
    const s = q.trim().toLowerCase();
    return (!s || o.number.toLowerCase().includes(s) || c.name.toLowerCase().includes(s) || c.nameAr.includes(s) || c.phone.replace(/\D/g, '').includes(s.replace(/\D/g, '') || '§')
        || s.length > 5 && [o.payment.tranId, o.payment.trackId, o.payment.ref].some(x => x?.toLowerCase().includes(s)))
      && (pay === 'all' || o.payment.method === pay)
      && (stage === 'all' || o.stage === stage);
  }), [orders, q, pay, stage]);

  const drop = (s: Stage) => {
    if (dragId == null) return;
    const o = orders.find(x => x.id === dragId);
    if (o && o.stage !== s) queueMoves([{ id: dragId, to: s }], t(`${o.number} → ${stageLabel[s].en}`, `${o.number} ← ${stageLabel[s].ar}`));
    setDragId(null); setOver(null);
  };
  const cols: Stage[] = [...STAGES];
  // the hours left on the cards keep counting while the board stays open
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const advanceOf = (o: Order) => {
    const to = nextStage(o); if (!to) return undefined;
    return { label: to === 'production' ? t('Start production', 'ابدأ الإنتاج') : to === 'delivered' ? t('Mark completed', 'علّم كمكتمل') : `${t('Move to', 'انقل إلى')} ${tx(stageLabel[to])}`,
      run: () => queueMoves([{ id: o.id, to }], t(`${o.number} → ${stageLabel[to].en}`, `${o.number} ← ${stageLabel[to].ar}`)) };
  };
  const name = (o: Order) => (lang === 'ar' ? customerOf(o).nameAr : customerOf(o).name);

  // the ticked orders, in the order the table shows them
  const picked = () => orders.filter(o => sel.includes(o.id));
  const fileTag = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(new Date());
  const invoices = async () => {
    const list = picked();
    if (!list.length || making) return;
    if (list.length > 100) { notify(t('Choose up to 100 orders at a time', 'اختر 100 طلب كحد أقصى في المرة')); return; }
    setMaking(true);
    try {
      const r = await fetch('/staff/orders/invoices', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: list.map(o => o.id) }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? t('Could not make the invoices', 'تعذّر تجهيز الفواتير'));
      saveBlob(list.length === 1 ? `invoice-${list[0].number}.pdf` : `prime-invoices-${list.length}-orders-${fileTag()}.pdf`, await r.blob());
    } catch (e) { notify(e instanceof Error ? e.message : t('Could not make the invoices', 'تعذّر تجهيز الفواتير')); }
    setMaking(false);
  };
  const exportList = () => {
    const how = { delivery: t('Delivery', 'توصيل'), pickup: t('Pickup', 'استلام'), digital: t('Digital', 'رقمي') };
    saveCsv(`prime-orders-${fileTag()}.csv`, [
      [t('Order number', 'رقم الطلب'), t('Name', 'الاسم'), t('Products', 'المنتجات'), t('Amount (KWD)', 'المبلغ (د.ك)'), t('Pickup or delivery', 'استلام أو توصيل')],
      ...picked().map(o => [o.number, name(o), o.items.map(i => `${tx(i.name)} × ${i.qty}`).join('; '), o.total.toFixed(3), how[o.shipping.method]]),
    ]);
  };

  return (
    <>
      <PageHead title={t('Orders', 'الطلبات')} sub={t('New paid orders wait in Received. Move one to In production when you start it: it is sent to Prime Flow then. Mark it completed once the customer has it.', 'الطلبات المدفوعة الجديدة تنتظر في «مستلم». انقليها إلى «قيد الإنتاج» عند البدء بها، وعندها تُرسل إلى Prime Flow. علّميها مكتملة بعد أن يستلمها العميل.')}
        actions={<div className="seg-sm" role="radiogroup" aria-label={t('View', 'العرض')}>
          <button type="button" role="radio" aria-checked={view === 'board'} className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}><Kanban size={16} />{t('Board', 'لوحة')}</button>
          <button type="button" role="radio" aria-checked={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}><List size={16} />{t('Table', 'جدول')}</button>
        </div>} />

      {loadError && <div className="banner bad" role="alert"><XCircle size={18} />{t('Could not load orders from the server.', 'تعذّر تحميل الطلبات من الخادم.')}<button type="button" className="btn ghost sm" onClick={() => { void refresh(); }}>{t('Try again', 'حاول مرة أخرى')}</button></div>}
      <div className="filters">
        <input className="inp" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Order, name, phone or transaction no.', 'رقم الطلب أو الاسم أو الجوال أو رقم العملية')} aria-label={t('Search orders', 'بحث في الطلبات')} />
        <select className="inp" value={pay} onChange={e => setPay(e.target.value as typeof pay)} aria-label={t('Payment', 'الدفع')}>
          <option value="all">{t('All payments', 'كل طرق الدفع')}</option><option value="knet">KNET</option><option value="card">{t('Card', 'بطاقة')}</option><option value="deema">Deema</option>
        </select>
        {view === 'table' && <select className="inp" value={stage} onChange={e => setStage(e.target.value as typeof stage)} aria-label={t('Stage', 'المرحلة')}>
          <option value="all">{t('All stages', 'كل المراحل')}</option>{[...STAGES, 'cancelled', 'failed'].map(s => <option key={s} value={s}>{tx(stageLabel[s as Stage])}</option>)}
        </select>}
      </div>

      {view === 'board' ? (
        <>
          <div className="board" role="list">
            {cols.map(s => {
              const full = filtered.filter(o => o.stage === s).sort(s === 'delivered' ? newestFirst : byUrgency);
              const DONE_SHOWN = 6;   // completed orders pile up: show the latest few, the rest on request
              const list = s === 'delivered' && !allDone ? full.slice(0, DONE_SHOWN) : full;
              return (
                <div key={s} className={`col ${over === s ? 'over' : ''}`} role="listitem" onDragOver={e => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)} onDrop={() => drop(s)}>
                  <header><StagePill s={s} /><span className="muted num">{full.length}</span></header>
                  <div className="col-b">
                    <AnimatePresence initial={false}>
                      {list.map(o => (
                        <motion.article key={o.id} layout layoutId={`o-${o.id}`} className="kcard" draggable onDragStart={() => setDragId(o.id)} onDragEnd={() => { setDragId(null); setOver(null); }}
                          initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .96 }} transition={{ duration: .2 }}>
                          <OrderCard o={o} name={name(o)} now={now} action={advanceOf(o)} />
                        </motion.article>
                      ))}
                    </AnimatePresence>
                    {!list.length && <p className="col-empty muted small">{t('Nothing here', 'لا يوجد')}</p>}
                    {s === 'delivered' && full.length > DONE_SHOWN && <button type="button" className="btn ghost sm col-more" onClick={() => setAllDone(v => !v)}>{allDone ? t('Show fewer', 'عرض أقل') : t(`Show all ${full.length} completed`, `عرض كل المكتملة (${full.length})`)}</button>}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="muted small">{t('Cancelled and failed-payment orders are in the table view.', 'الطلبات الملغاة وفاشلة الدفع في عرض الجدول.')}</p>
        </>
      ) : (
        <Card pad={false}>
          {sel.length > 0 && <div className="bulk"><b className="num">{sel.length}</b> {t('selected', 'محدد')}<button type="button" className="btn ghost sm" onClick={() => { const moves = sel.flatMap(id => { const o = orders.find(x => x.id === id); const nx = o && nextStage(o); return nx ? [{ id, to: nx }] : []; }); if (moves.length) queueMoves(moves, t(`${moves.length} moved to the next stage`, `تم نقل ${moves.length} إلى المرحلة التالية`)); setSel([]); }}>{t('Move to next stage', 'نقل للمرحلة التالية')}</button><button type="button" className="btn ghost sm" disabled={making || !live} onClick={() => { void invoices(); }}><FileText size={15} />{making ? t('Preparing…', 'جارٍ التجهيز…') : t('Invoices (PDF)', 'الفواتير (PDF)')}</button><button type="button" className="btn ghost sm" onClick={exportList}><Download size={15} />{t('Orders list (Excel)', 'قائمة الطلبات (Excel)')}</button><button type="button" className="btn ghost sm" onClick={() => setSel([])}>{t('Clear', 'إلغاء التحديد')}</button></div>}
          {sel.length === 0 && filtered.length > 0 && <div className="bulk"><button type="button" className="btn ghost sm" onClick={() => setSel(filtered.map(o => o.id))}>{t(`Select all ${filtered.length} shown`, `تحديد كل المعروض (${filtered.length})`)}</button><span className="muted small">{t('or tick orders, to export invoices or a list', 'أو حدّد طلبات لتصدير الفواتير أو قائمة')}</span></div>}
          <div className="tscroll">
            <table className="tbl stack">
              <thead><tr><th><input type="checkbox" aria-label={t('Select all', 'تحديد الكل')} checked={sel.length === filtered.length && filtered.length > 0} onChange={e => setSel(e.target.checked ? filtered.map(o => o.id) : [])} /></th><th>{t('Order', 'الطلب')}</th><th>{t('Ordered', 'وقت الطلب')}</th><th>{t('Customer', 'العميل')}</th><th>{t('Items', 'المنتجات')}</th><th>{t('Stage', 'المرحلة')}</th><th>{t('Payment', 'الدفع')}</th><th>{t('Due', 'التسليم')}</th><th className="end">{t('Total', 'الإجمالي')}</th></tr></thead>
              <tbody>
                {filtered.map(o => (
                  <tr key={o.id} onClick={e => { if ((e.target as HTMLElement).tagName !== 'INPUT') go(`orders/${o.id}`); }} className="clickable">
                    <td><input type="checkbox" aria-label={o.number} checked={sel.includes(o.id)} onChange={e => setSel(s => e.target.checked ? [...s, o.id] : s.filter(x => x !== o.id))} /></td>
                    <td><b className="num">{o.number}</b>{o.test && <> <Pill tone="info">{t('Test', 'تجريبي')}</Pill></>}</td>
                    <td className="small"><time className="o-when" dateTime={o.created}>{orderedAt(o.created, lang, now)}</time></td>
                    <td>{name(o)}</td>
                    <td className="small">{o.items.map(i => tx(i.name)).join(', ')}</td>
                    <td><StagePill s={o.stage} /></td>
                    <td><span className={`paytag ${o.payment.method}`}>{tx(PAY[o.payment.method])}</span> {o.payment.status !== 'paid' && <Pill tone={o.payment.status === 'failed' ? 'danger' : 'muted'}>{o.payment.status}</Pill>}</td>
                    <td className={o.late ? 'bad' : ''}>{date(o.due)}</td>
                    <td className="end num"><b>{money(o.total)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

/* ============================== ORDER DETAIL ============================== */
type OrderFile = { id: number; original_name: string; expired: boolean; url?: string | null; item_id: number; kind: 'artwork' | 'uv_tiff' | 'pop_print' | 'pop_diecut' | 'pop_proof' | 'print_pdf' | 'cut_file' | 'proof'; source_id: number | null; bytes: number | null; uv_item: boolean; uv_background: boolean | null; pop_item: boolean; card_item: boolean; wrap_item?: boolean; box_item?: boolean; stand_item?: boolean; sheet_item?: boolean; cal_item?: boolean; cup_item: boolean;
  meta: { side?: 'front' | 'back' | 'sides' | 'base' | 'top'; design?: number; face?: 'outside' | 'inside'; copies?: number; piece?: boolean; shapes?: number; dropped?: number; stroke?: boolean; padded?: boolean; card?: { status: string; reason: string }; sheet?: string; sheets?: number; perSheet?: number; drawers?: number; sides?: number; approved?: boolean; laterFiles?: number; name?: string | null; dpi?: number | null; widthCm?: number; heightCm?: number; sourceDpi?: number; lowResolution?: boolean; croppedMm?: number; marginMm?: number; uv?: { status: string; reason: string }; pop?: { status: string; reason: string }; window?: 'traced' | 'plain'; layout?: 'flat' | 'transparent'; background?: boolean; hadTransparency?: boolean; backgroundRemoved?: boolean; windowMm?: [number, number]; nameScale?: number } | null };
/** The customer's files, each with a download. On UV DTF lines the print-ready TIFF made from the artwork sits under it, and can be made again. */
function OrderFiles({ orderId }: { orderId: number }) {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [files, setFiles] = useState<OrderFile[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(() => { api.get<{ order: { files: OrderFile[] } }>(`/staff/orders/${orderId}`).then(r => setFiles(r.order.files)).catch(() => setFiles([])); }, [orderId]);
  useEffect(load, [load]);
  // signed download links last 12 hours: fetch fresh ones when the app comes back to the front
  useEffect(() => { const on = () => { if (document.visibilityState === 'visible') load(); }; document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, [load]);
  if (!files?.length) return null;
  const mb = (b: number | null) => (b ? `${(b / 1048576).toFixed(b < 1048576 ? 2 : 1)} MB` : '');
  const href = (f: OrderFile) => f.url ?? `/staff/orders/${orderId}/files/${f.id}/download`;
  const make = async (f: OrderFile) => {
    setBusy(f.id);
    try { const r = await api.post<{ status: string; reason?: string }>(`/staff/orders/${orderId}/files/${f.id}/uv-tiff`, {}); notify(r.status === 'made' ? t('Print files ready: transparent and with background', 'ملفات الطباعة جاهزة: شفاف ومع الخلفية') : r.reason ?? t('Could not prepare it', 'تعذّر التحضير')); }
    catch (e) { notify(e instanceof ApiError ? e.message : t('Something went wrong', 'حدث خطأ')); }
    setBusy(null); load();
  };
  const makePop = async (f: OrderFile, window: 'auto' | 'traced' | 'plain') => {
    setBusy(f.id);
    try { const r = await api.post<{ status: string; reason?: string }>(`/staff/orders/${orderId}/files/${f.id}/pop-box`, { window }); notify(r.status === 'made' ? t('Print and die-cut files ready. Check the proof.', 'ملفات الطباعة والقص جاهزة. راجعي المعاينة.') : r.reason ?? t('Could not prepare it', 'تعذّر التحضير')); }
    catch (e) { notify(e instanceof ApiError ? e.message : t('Something went wrong', 'حدث خطأ')); }
    setBusy(null); load();
  };
  const makeCard = async (f: OrderFile) => {
    setBusy(f.id);
    try { const r = await api.post<{ status: string; reason?: string }>(`/staff/orders/${orderId}/files/${f.id}/card`, {}); notify(r.status === 'made' ? t('Print and cut files ready. Check the proof.', 'ملفات الطباعة والقص جاهزة. راجعي البروفة.') : r.reason ?? t('Could not prepare it', 'تعذّر التحضير')); }
    catch (e) { notify(e instanceof ApiError ? e.message : t('Something went wrong', 'حدث خطأ')); }
    setBusy(null); load();
  };
  return (
    <Card title={t('Files', 'الملفات')}>
      {files.filter(f => f.kind === 'print_pdf' && f.source_id == null && !f.expired).map(f => {   // our own design with the customer's name: no file came from them
        const mine = files.filter(x => x.item_id === f.item_id && x.source_id == null && !x.expired), cut = mine.find(x => x.kind === 'cut_file'), proof = mine.find(x => x.kind === 'proof');
        return (
          <div key={f.id} className="ofile">
            <p>{f.meta?.name ? <>{t('Name on the box', 'الاسم على العلبة')}: <b><bdi>{f.meta.name}</bdi></b></> : t('No name: the design as it is', 'بدون اسم: التصميم مثل ما هو')}</p>
            <div className="ofile-row sub"><Printer size={17} /><span className="ofile-n" dir="ltr">{f.original_name}</span><small className="muted">CMYK · {f.meta?.sheet} {t('cm', 'سم')} · {t(`print ${f.meta?.sheets} sheets, one box on each`, `اطبعي ${f.meta?.sheets} شيت، علبة في كل شيت`)} · {mb(f.bytes)}</small><a className="btn primary sm" href={href(f)}><Download size={15} />{t('Print file', 'ملف الطباعة')}</a></div>
            {cut && <div className="ofile-row sub"><Scissors size={17} /><span className="ofile-n">{t('Cut file, as you sent it', 'ملف القص، مثل ما أرسلتيه')}</span><a className="btn ghost sm" href={href(cut)}><Download size={15} />PDF</a></div>}
            {proof && <div className="ofile-proof"><a href={href(proof)} title={t('Download the proof', 'تحميل البروفة')}><img src={href(proof)} alt={t('Proof: the box with the name', 'البروفة: العلبة مع الاسم')} loading="lazy" /></a></div>}
          </div>
        );
      })}
      {files.filter(f => f.kind === 'artwork').map(f => {
        const tifs = files.filter(x => x.kind === 'uv_tiff' && x.source_id === f.id && !x.expired).sort((a, b) => Number(!!a.meta?.background) - Number(!!b.meta?.background));
        const tif = tifs[0];
        const pop = (k: OrderFile['kind']) => files.find(x => x.kind === k && x.source_id === f.id && !x.expired);
        const sheet = pop('print_pdf'), cuts = files.filter(x => x.kind === 'cut_file' && x.source_id === f.id && !x.expired), cproof = pop('proof');
        const lastArt = !files.some(x => x.kind === 'artwork' && x.item_id === f.item_id && x.id > f.id);   // one button per product line
        const pdf = pop('pop_print'), eps = pop('pop_diecut'), proof = pop('pop_proof');
        return (
          <div key={f.id} className="ofile">
            <div className="ofile-row">
              <FileText size={17} /><span className="ofile-n" dir="ltr">{f.original_name}</span><small className="muted">{f.cup_item && f.meta?.side && files.some(x => x.item_id === f.item_id && (x.meta?.design ?? 1) > 1) ? `${t('Design', 'التصميم')} ${f.meta.design ?? 1} · ` : ''}{f.cal_item && f.meta?.side ? `${t('Picture', 'صورة')} ${f.meta.design ?? 1} · ` : f.meta?.side && !f.wrap_item ? `${f.cup_item ? (f.meta.side === 'front' ? t('Outside', 'الخارج') : t('Inside', 'الداخل')) : f.meta.side === 'front' ? t('Front', 'الوجه') : f.meta.side === 'sides' ? t('Sides', 'الجوانب') : f.meta.side === 'top' ? t('Lid', 'الغطاء') : f.meta.side === 'base' ? t('Background', 'الخلفية') : t('Back', 'الظهر')} · ` : ''}{mb(f.bytes)}</small>
              {f.expired ? <Pill tone="muted">{t('Deleted', 'حُذف')}</Pill> : <a className="btn ghost sm" href={href(f)}><Download size={15} />{t('Download', 'تحميل')}</a>}
            </div>
            {tifs.map(x => (
              <div key={x.id} className="ofile-row sub">
                <Printer size={17} /><span className="ofile-n" dir="ltr">{x.original_name}</span>
                <small className="muted">{x.meta?.design ? `${t('Design', 'التصميم')} ${x.meta.design} · ` : ''}{x.meta?.face ? `${x.meta.face === 'outside' ? t('Outside the cup', 'خارج الفنجان') : t('Inside the cup', 'داخل الفنجان')} · ${t(`print ${x.meta.copies}`, `اطبعي ${x.meta.copies} حبة`)} · ` : ''}{x.meta?.background ? t('With background', 'مع الخلفية') : t('Transparent background', 'خلفية شفافة')} · {x.meta?.widthCm} × {x.meta?.heightCm} {t('cm', 'سم')}{x.meta?.marginMm ? t(` + ${x.meta.marginMm} mm margin`, ` + هامش ${x.meta.marginMm} ملم`) : ''} · {mb(x.bytes)}</small>
                {f.uv_background != null && f.uv_background === !!x.meta?.background && <Pill tone="ok">{t('Customer’s choice', 'اختيار العميل')}</Pill>}
                <a className={`btn sm ${f.uv_background == null || f.uv_background === !!x.meta?.background ? 'primary' : 'ghost'}`} href={href(x)}><Download size={15} />{x.meta?.background ? t('With background', 'مع الخلفية') : t('Transparent', 'شفاف')}</a>
              </div>
            ))}
            {tif && f.uv_item && f.uv_background == null && <p className="xs warn-t">{t('The customer did not say whether to print the background. Ask before printing.', 'العميل ما حدد إذا يبي الخلفية أو لا. اسأليه قبل الطباعة.')}</p>}
            {tif && tif.meta?.hadTransparency === false && tif.meta?.backgroundRemoved === false && <p className="xs muted">{t('No flat background to remove (it looks like a photo), so the transparent file prints the whole image.', 'لا توجد خلفية بلون واحد لإزالتها (تبدو صورة فوتوغرافية)، لذلك الملف الشفاف يطبع الصورة كاملة.')}</p>}
            {tif?.meta?.lowResolution && <p className="xs warn-t">{t(`Low resolution for this size: about ${tif.meta.sourceDpi} DPI. Ask the customer for a larger image.`, `الدقة منخفضة لهذا المقاس: نحو ${tif.meta.sourceDpi} DPI. اطلبي من العميل صورة أكبر.`)}</p>}
            {tif && (tif.meta?.croppedMm ?? 0) > 1 && <p className="xs muted">{t(`The image was cropped by ${tif.meta!.croppedMm} mm to fill the ordered size.`, `قُصّت الصورة ${tif.meta!.croppedMm} ملم لتملأ المقاس المطلوب.`)}</p>}
            {!tif && f.meta?.uv && <p className="xs muted">{t('No print file', 'لا يوجد ملف طباعة')}: {f.meta.uv.reason}</p>}
            {f.sheet_item && files.filter(x => x.kind === 'print_pdf' && x.source_id === f.id && !x.expired).map(x => (
              <div key={x.id} className="ofile-row sub">
                <Printer size={17} /><span className="ofile-n" dir="ltr">{x.original_name}</span>
                <small className="muted">CMYK · {x.meta?.sheet} {t('cm', 'سم')} · {t(`print ${x.meta?.sheets}, ${x.meta?.perSheet} per sheet`, `اطبعي ${x.meta?.sheets} شيت، ${x.meta?.perSheet} في الشيت`)} · {x.meta?.piece ? t('kiss-cut around each sticker', 'قص نصفي حول كل ملصق') : t(`${x.meta?.shapes} stickers in each`, `${x.meta?.shapes} ملصق في كل واحد`)} · {mb(x.bytes)}</small>
                <a className="btn primary sm" href={href(x)}><Download size={15} />{t('Print + cut', 'طباعة وقص')}</a>
                {cuts.filter(y => y.meta?.sheet === x.meta?.sheet).map(y => <a key={y.id} className="btn ghost sm" href={href(y)}><Scissors size={15} />{t('Cut only', 'القص فقط')}</a>)}
              </div>
            ))}
            {f.sheet_item && (cproof?.meta?.dropped ?? 0) > 0 && <p className="xs warn-t">{t(`${cproof!.meta!.dropped} tiny shape(s) are not cut: they would fall off.`, `${cproof!.meta!.dropped} شكل صغير جداً ما ينقص لأنه يطيح من الشيت.`)}</p>}
            {f.sheet_item && cproof?.meta?.stroke === false && <p className="xs muted">{t('The stickers have no white edge, so the line runs just outside the drawing.', 'الملصقات ما لها حد أبيض، فخط القص برّا الرسمة بشوي.')}</p>}
            {f.sheet_item && cproof?.meta?.padded && <p className="xs muted">{t('The file had other proportions: it was centred on the sheet, not stretched.', 'أبعاد الملف تختلف عن الشيت، فانحط في النص بدون تمديد.')}</p>}
            {sheet && !f.sheet_item && (              <div className="ofile-row sub">
                <Printer size={17} /><span className="ofile-n" dir="ltr">{sheet.original_name}</span>
                <small className="muted">CMYK · {sheet.meta?.sheet ?? '33 × 48'} {t('cm', 'سم')} · {t(`print ${sheet.meta?.sheets} sheets, ${sheet.meta?.perSheet} per sheet`, `اطبعي ${sheet.meta?.sheets} شيت، ${sheet.meta?.perSheet} حبة في الشيت`)}{f.cal_item ? ` · ${t(`3 pages, print each ${sheet.meta?.copies} times. Cut along the marks, then stack 1-2-3, 4-5-6, 7-8-9, 10-11-12.`, `3 صفحات، اطبعي كل صفحة ${sheet.meta?.copies} مرة. القص على العلامات.`)}` : ''}{sheet.meta?.drawers ? ` · ${t(`page 1 the sleeves, page 2 the drawer: print ${sheet.meta.drawers} of page 2`, `صفحة 1 الغلاف، وصفحة 2 الدرج: اطبعي منها ${sheet.meta.drawers} شيت`)}` : ''}{sheet.meta?.sides === 2 ? ` · ${t('page 1 front, page 2 back (turn on the long edge)', 'صفحة 1 الوجه، صفحة 2 الظهر (القلب على الطول)')}` : ''} · {mb(sheet.bytes)}</small>
                <a className="btn primary sm" href={href(sheet)}><Download size={15} />{t('Print file', 'ملف الطباعة')}</a>
              </div>
            )}
            {cuts.length > 0 && !f.sheet_item && (
              <div className="ofile-row sub">
                <Scissors size={17} /><span className="ofile-n">{t('Cut file, with registration marks', 'ملف القص، مع علامات التسجيل')}</span>
                {cuts.map(x => <a key={x.id} className="btn ghost sm" href={href(x)}><Download size={15} />{x.original_name.split('.').pop()?.toUpperCase()}</a>)}
              </div>
            )}
            {cproof && (
              <div className="ofile-proof">
                <a href={href(cproof)} title={t('Download the proof', 'تحميل البروفة')}><img src={href(cproof)} alt={f.cal_item ? t('Proof: the three sheets with the 12 pictures', 'البروفة: الأوراق الثلاث وعليها الـ12 صورة') : f.stand_item ? t('Proof: the stand at the door and its cut line', 'البروفة: الستاند عند الباب وخط القص') : f.box_item ? t('Proof: the finished box and the open template', 'البروفة: العلبة الجاهزة والقالب المفتوح') : f.cup_item || f.wrap_item ? t('Proof: the design on the cup', f.wrap_item ? 'البروفة: التصميم على الكوب' : 'البروفة: التصميم على الفنجان') : t('Proof: the design with the cut line over it', 'البروفة: التصميم وفوقه خط القص')} loading="lazy" /></a>
                {cproof.meta?.approved ? <p className="xs muted">{t('The customer approved this placement on the product page.', 'العميل اعتمد هذا الشكل من صفحة المنتج.')}</p>
                  : <p className="xs warn-t">{t('Placed automatically: the customer has not approved it. Check it, or send the proof before printing.', 'انحطّ التصميم تلقائياً والعميل ما اعتمده. راجعيه أو أرسلي البروفة قبل الطباعة.')}</p>}
                {cproof.meta?.lowResolution && <p className="xs warn-t">{t(`Low resolution: about ${cproof.meta.dpi} DPI.`, `الدقة منخفضة: نحو ${cproof.meta.dpi} DPI.`)}</p>}
                {(cproof.meta?.laterFiles ?? 0) > 0 && <p className="xs warn-t">{t('The customer sent another file after approving. It is not in these print files.', 'العميل أرسل ملفاً آخر بعد الاعتماد، وهو غير داخل في ملفات الطباعة هذي.')}</p>}
              </div>
            )}
            {!sheet && !tif && f.meta?.card && <p className="xs warn-t">{t('No print files', 'لا توجد ملفات طباعة')}: {f.meta.card.reason}</p>}
            {(f.card_item || f.cup_item || f.wrap_item || f.box_item || f.stand_item || f.sheet_item || f.cal_item) && lastArt && !f.expired && <button type="button" className="linkbtn xs" disabled={busy === f.id} onClick={() => { void makeCard(f); }}>{busy === f.id ? t('Preparing…', 'جارٍ التحضير…') : f.cup_item ? t('Make the UV files and the proof again', 'أعيدي تحضير ملفات UV والبروفة') : f.cal_item ? t('Make the print file', 'حضّري ملف الطباعة') : files.some(x => x.kind === 'print_pdf' && x.item_id === f.item_id && !x.expired) ? t('Make the print and cut files again', 'أعيدي تحضير ملفات الطباعة والقص') : t('Make the print and cut files', 'حضّري ملفات الطباعة والقص')}</button>}
            {pdf && (
              <div className="ofile-row sub">
                <Printer size={17} /><span className="ofile-n" dir="ltr">{pdf.original_name}</span><small className="muted">CMYK · 33 × 70 {t('cm', 'سم')} · {mb(pdf.bytes)}</small>
                <a className="btn primary sm" href={href(pdf)}><Download size={15} />{t('Print file', 'ملف الطباعة')}</a>
              </div>
            )}
            {eps && (
              <div className="ofile-row sub">
                <Scissors size={17} /><span className="ofile-n" dir="ltr">{eps.original_name}</span>
                <small className="muted">{eps.meta?.layout === 'flat' ? t('Canva layout · ', 'تصميم كانفا · ') : ''}{eps.meta?.window === 'plain' ? t('Straight window', 'نافذة مستقيمة') : t('Window with a curve around the head / bubble', 'نافذة بمنحنى حول الرأس / الفقاعة')}{eps.meta?.windowMm ? ` · ${eps.meta.windowMm[0]} × ${eps.meta.windowMm[1]} ${t('mm', 'ملم')}` : ''}</small>
                <a className="btn primary sm" href={href(eps)}><Download size={15} />{t('Die-cut file', 'ملف القص')}</a>
              </div>
            )}
            {proof && (
              <div className="ofile-proof">
                <a href={href(proof)} title={t('Download the proof', 'تحميل المعاينة')}><img src={href(proof)} alt={t('Proof: the art with the cut lines over it', 'المعاينة: التصميم وفوقه خطوط القص')} loading="lazy" /></a>
                <p className="xs warn-t">{t('Check the proof before production: the art sits inside the red cut lines, the window is in the right place, and nothing important is on a fold.', 'راجعي المعاينة قبل الإنتاج: التصميم داخل خطوط القص الحمراء، النافذة في مكانها، ولا يوجد شيء مهم على خط الطي.')}</p>
                {(proof.meta?.nameScale ?? 1) < 0.999 && <p className="xs muted">{t(`The name column on the right side was scaled to ${Math.round((proof.meta!.nameScale ?? 1) * 100)}% to fit the panel.`, `صُغّر عمود الاسم في الجانب الأيمن إلى ${Math.round((proof.meta!.nameScale ?? 1) * 100)}% ليناسب اللوحة.`)}</p>}
              </div>
            )}
            {!pdf && f.meta?.pop && <p className="xs muted">{t('No POP files', 'لا توجد ملفات POP')}: {f.meta.pop.reason}</p>}
            {f.pop_item && !f.expired && (
              <div className="ofile-row sub ofile-acts">
                {busy === f.id ? <span className="xs muted">{t('Preparing… about 10 seconds', 'جارٍ التحضير… نحو 10 ثوانٍ')}</span> : <>
                  <button type="button" className="linkbtn xs" onClick={() => { void makePop(f, 'auto'); }}>{pdf ? t('Make the POP files again', 'أعد تحضير ملفات POP') : t('Make the POP print and die-cut files', 'حضّر ملفات الطباعة والقص للـPOP')}</button>
                  <button type="button" className="linkbtn xs" onClick={() => { void makePop(f, 'plain'); }}>{t('Straight window only', 'نافذة مستقيمة فقط')}</button>
                  <button type="button" className="linkbtn xs" onClick={() => { void makePop(f, 'traced'); }}>{t('Window with curve (as the skill)', 'نافذة بمنحنى (مثل المهارة)')}</button>
                </>}
              </div>
            )}
            {f.uv_item && !f.expired && <button type="button" className="linkbtn xs" disabled={busy === f.id} onClick={() => { void make(f); }}>{busy === f.id ? t('Preparing…', 'جارٍ التحضير…') : tif ? t('Make the print files again', 'أعد تحضير ملفات الطباعة') : t('Make the UV print files', 'حضّر ملفات طباعة UV')}</button>}
          </div>
        );
      })}
    </Card>
  );
}

export function OrderDetail({ id }: { id: number }) {
  const { t } = useLang();
  const { orders, markSeen } = useAdmin();
  const o = orders.find(x => x.id === id);
  const found = !!o;
  useEffect(() => { if (found) markSeen(id); }, [id, found, markSeen]);
  if (!o) return <><button type="button" className="back" onClick={() => go('orders')}><ArrowLeft size={16} className="flip" />{t('Orders', 'الطلبات')}</button><p className="muted">{t('Order not found.', 'لم يُعثر على الطلب.')}</p></>;
  return <OrderView o={o} />;
}

function OrderView({ o }: { o: Order }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { moveOrder, queueMoves, addNote, cancelOrder, removeOrder, markPaid, notify, can, customerOf, live, refresh } = useAdmin();
  const [cancelReason, setCancelReason] = useState('');
  const [payNote, setPayNote] = useState('');
  const c = customerOf(o);
  const [ticket, setTicket] = useState(false), [editing, setEditing] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [mailAsk, setMailAsk] = useState(false), [mailBusy, setMailBusy] = useState(false);
  const [doneAsk, setDoneAsk] = useState(false), [doneNote, setDoneNote] = useState(''), [doneBusy, setDoneBusy] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [askDel, setAskDel] = useState(false), [delBusy, setDelBusy] = useState(false);
  const [finAsk, setFinAsk] = useState<null | 'ship'>(null), [finBusy, setFinBusy] = useState(false);
  const [note, setNote] = useState('');
  const next = nextStage(o);
  const flow = flowFor(o);
  const addr = c.addresses[0] ?? { id: '', label: '', governorate: '', area: '', block: '', street: '', house: '' };
  const gov = findGov(addr.governorate);
  const idx = flow.indexOf(o.stage);
  const timeline = [
    { at: o.created, l: t('Order placed and paid', 'تم الطلب والدفع') + ` · ${tx(PAY[o.payment.method])}` },
    ...(idx >= 1 ? [{ at: o.created, l: t('Artwork received', 'استلام ملف التصميم') }] : []),
    ...(o.proof !== 'none' ? [{ at: o.created, l: t('Proof sent to the customer', 'أُرسلت البروفة للعميل') }] : []),
    ...(o.proof === 'changes' ? [{ at: o.created, l: t('Customer asked for changes', 'طلب العميل تعديلاً') }] : []),
    ...(o.proof === 'approved' ? [{ at: o.created, l: t('Customer approved the proof', 'وافق العميل على البروفة') }] : []),
    ...o.notes.map(n => ({ at: n.at, l: `${n.by}: ${n.text}` })),
  ].reverse();

  // the job ticket shows the customer's own design on each line (a preview of the first file uploaded), when there is one
  const [ticketThumbs, setTicketThumbs] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!ticket || !live) return;
    let on = true;
    api.get<{ order: { items: { id: number }[]; files: OrderFile[] } }>(`/staff/orders/${o.id}`).then(r => {
      if (!on) return;
      const m: Record<number, string> = {};
      r.order.items.forEach((it, i) => { const f = r.order.files.find(x => x.item_id === it.id && x.kind === 'artwork' && !x.expired); if (f) m[i] = `/staff/orders/${o.id}/files/${f.id}/thumb`; });
      setTicketThumbs(m);
    }).catch(() => undefined);
    return () => { on = false; };
  }, [ticket, live, o.id]);
  // the job ticket: a link that opens this order in the back office, and the WhatsApp message (no customer contact details)
  const [jobPath, setJobPath] = useState('');
  useEffect(() => { if (!ticket || !live) return; api.post<{ path: string }>(`/staff/orders/${o.id}/job-link`, {}).then(r => setJobPath(r.path)).catch(() => undefined); }, [ticket, live, o.id]);
  const staffLink = jobPath ? `${location.origin}${jobPath}` : `${location.origin}/admin/#/orders/${o.id}`;
  const ticketText = [
    `${o.number} · ${t('Due', 'التسليم')} ${date(o.due)}`,
    ...o.items.map(it => `• ${tx(it.name)}${it.spec.length ? ` — ${it.spec.map(s => tx(s)).join(' · ')}` : ''} — ${t('Qty', 'الكمية')} ${it.qty}${it.production ? ` — ${tx(it.production)}` : ''}${it.file ? ` — ${it.file}` : ''}`),
    `${t('Delivery', 'التوصيل')}: ${o.shipping.method}`,
    '',
    `${t('Details and print files', 'التفاصيل وملفات الطباعة')}: ${staffLink}`,
  ].join('\n');
  return (
    <>
      <button type="button" className="back" onClick={() => go('orders')}><ArrowLeft size={16} className="flip" />{t('Orders', 'الطلبات')}</button>
      <PageHead title={o.test ? `${o.number} · ${t('TEST', 'تجريبي')}` : o.number} sub={`${o.test ? t('Test order, no payment taken · ', 'طلب تجريبي بدون دفع · ') : ''}${date(o.created, true)} · ${lang === 'ar' ? c.nameAr : c.name}`}
        actions={<>
          <button type="button" className="btn ghost" onClick={() => setTicket(true)}><Printer size={16} />{t('Job ticket', 'بطاقة العمل')}</button>
          <button type="button" className="btn ghost" onClick={() => setInvoice(true)}><Receipt size={16} />{t('Invoice', 'الفاتورة')}</button>
          {live && can('orders.override') && o.stage !== 'delivered' && o.stage !== 'cancelled' && <button type="button" className="btn ghost" onClick={() => { setDoneNote(''); setDoneAsk(true); }}><Check size={16} />{t('Complete now', 'إنهاء الطلب مباشرة')}</button>}
          {live && <button type="button" className="btn ghost" onClick={() => setMailAsk(true)}><Send size={16} />{t('Resend emails', 'إعادة إرسال الإيميلات')}</button>}
          {live && can('orders.cancel') && <button type="button" className="btn danger-ghost" onClick={() => setAskDel(true)}><XCircle size={16} />{t('Delete', 'حذف')}</button>}
          {can('orders.update') && sideStages(o).map(s => <button key={s} type="button" className="btn ghost" onClick={() => queueMoves([{ id: o.id, to: s }], t(`Moved to ${stageLabel[s].en}`, `نُقل إلى ${stageLabel[s].ar}`))}>{t(`${stageLabel[s].en} (optional)`, `${stageLabel[s].ar} (اختياري)`)}</button>)}
          {next && can('orders.update') && <button type="button" className="btn primary" onClick={() => { if (next === 'delivered') setFinAsk('ship'); else queueMoves([{ id: o.id, to: next }], t(`${o.number} → ${stageLabel[next].en}`, `${o.number} ← ${stageLabel[next].ar}`)); }}>{next === 'delivered' ? <><Check size={16} />{t('Mark completed', 'تعليم كمكتمل')}</> : <>{t('Mark as', 'تحويل إلى')} {tx(stageLabel[next])}</>}</button>}
        </>} />

      {o.stage !== 'cancelled' && o.stage !== 'failed' ? (
        <ol className="stepper" aria-label={t('Stage', 'المرحلة')} style={{ gridTemplateColumns: `repeat(${flow.length}, minmax(84px, 1fr))` }}>
          {flow.map((s, i) => <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''}><span>{i < idx ? <Check size={12} strokeWidth={3} /> : i + 1}</span><small>{tx(stageLabel[s])}</small></li>)}
        </ol>
      ) : <div className="banner bad"><XCircle size={18} />{o.stage === 'failed' ? t('Payment failed. The customer was asked to retry.', 'فشل الدفع، وطُلب من العميل المحاولة مجدداً.') : live ? t('This order was cancelled.', 'أُلغي هذا الطلب.') : t('This order was cancelled and refunded.', 'أُلغي هذا الطلب وأُعيد المبلغ.')}</div>}

      <div className="g-2-1 start">
        <div className="stack-g">
          <Card title={t('Items and artwork', 'المنتجات والتصاميم')} pad={false}>
            {o.items.map((it, i) => (
              <div key={i} className="item">
                <div className="art"><img src={img(it.img)} alt="" />{it.artwork !== 'none' && <span className={`art-tag ${it.artwork}`}>{it.artwork === 'uploaded' ? 'PDF' : it.artwork === 'designer' ? 'Designer' : t('No file yet', 'بدون ملف')}</span>}</div>
                <div className="item-b">
                  <b>{tx(it.name)} <span className="muted num">× {it.qty.toLocaleString('en-US')}</span></b>
                  <div className="chips">{it.spec.map((s, k) => <span key={k} className="chip">{tx(s)}</span>)}</div>
                  {it.production && <p className="make-line"><Ruler size={14} />{tx(it.production)}</p>}
                  {it.file && <a className="file" href="#" onClick={e => e.preventDefault()}><FileText size={15} />{it.file}<Download size={14} /></a>}
                </div>
                <b className="num">{money(it.total)}</b>
              </div>
            ))}
            {!!o.production?.length && <dl className="sum make-sum"><div className="make-h"><dt>{t('Material for this order', 'مواد هذا الطلب')}</dt></div>{o.production.map(m => <div key={m.material.en}><dt>{tx(m.material)}</dt><dd className="num">{tx(m.amount)}</dd></div>)}</dl>}
            <dl className="sum">
              <div><dt>{t('Subtotal', 'المجموع')}</dt><dd className="num">{money(o.subtotal)}</dd></div>
              {o.discount > 0 && <div><dt>{t('Discount', 'الخصم')}{o.coupon && <> · <span className="num">{o.coupon}</span></>}</dt><dd className="num">−{money(o.discount)}</dd></div>}
              <div><dt>{o.shipping.method === 'digital' ? t('Download', 'التحميل') : o.shipping.method === 'pickup' ? t('Pick up', 'استلام') : t('Delivery', 'التوصيل')}</dt><dd className="num">{money(o.delivery)}</dd></div>
              <div className="tot"><dt>{t('Total', 'الإجمالي')}</dt><dd className="num">{money(o.total)}</dd></div>
            </dl>
          </Card>

          {live && can('products.edit') && <OrderDigitalFiles productIds={o.items.map(i => Number(i.productId))} />}
          {live && o.shipping.method !== 'digital' && <ProofCard orderId={o.id} canSend={can('orders.update') && o.stage === 'new'} onChange={() => { void refresh(); }} />}
          {live && <OrderFiles orderId={o.id} />}


          <Card title={t('Notes and timeline', 'الملاحظات والسجل')}>
            <form className="note" onSubmit={e => { e.preventDefault(); const text = note.trim(); if (!text) return; void addNote(o.id, text).then(ok => { if (ok) setNote(''); }); }}>
              <input className="inp" value={note} onChange={e => setNote(e.target.value)} placeholder={t('Internal note (not shown to the customer)', 'ملاحظة داخلية (لا تظهر للعميل)')} aria-label={t('Internal note', 'ملاحظة داخلية')} />
              <button type="submit" className="btn ghost">{t('Add', 'إضافة')}</button>
            </form>
            <ol className="tl">{timeline.map((e, i) => <li key={i}><span className="tl-d" /><div><p>{e.l}</p><small className="muted">{date(e.at, true)}</small></div></li>)}</ol>
          </Card>
        </div>

        <div className="stack-g">
          <Card title={t('Customer', 'العميل')} action={live && can('customers') && <button type="button" className="btn ghost sm" onClick={() => setEditing(true)}><Pencil size={14} />{t('Edit', 'تعديل')}</button>}>
            {live ? <div className="cust"><span className="av">{c.name[0]}</span><span><b>{lang === 'ar' ? c.nameAr : c.name}</b>{c.company && <small className="muted">{c.company}</small>}</span></div>
              : <A to={`customers/${c.id}`} className="cust"><span className="av">{c.name[0]}</span><span><b>{lang === 'ar' ? c.nameAr : c.name}</b>{c.company && <small className="muted">{c.company}</small>}</span></A>}
            <ul className="kv">
              <li><Phone size={15} /><span dir="ltr" className="num">{c.phone}</span></li>
              {o.shipping.method === 'delivery' && (o.extra?.address ? <li><MapPin size={15} /><span>{tx(o.extra.address)}{o.contact?.address?.notes && <small className="muted block" dir="auto">{o.contact.address.notes}</small>}</span></li> : <li><MapPin size={15} /><span>{gov ? tx(gov.name) : addr.governorate} · {[addr.area, addr.block && `${t('Block', 'قطعة')} ${addr.block}`, addr.street && `${t('St', 'شارع')} ${addr.street}`, addr.house && `${t('House', 'منزل')} ${addr.house}`].filter(Boolean).join(', ')}</span></li>)}
              {o.shipping.mapUrl && <li><MapPin size={15} /><a className="link" href={o.shipping.mapUrl} target="_blank" rel="noreferrer">{t('Open the delivery pin in Google Maps', 'افتح موقع التوصيل في خرائط جوجل')}</a></li>}
              <li><MessageCircle size={15} /><span>{c.whatsapp ? t('WhatsApp updates: yes', 'تحديثات واتساب: نعم') : t('WhatsApp updates: no', 'تحديثات واتساب: لا')}</span></li>
              {o.companyInvoice && <li><Receipt size={15} /><span>{t('Company invoice', 'فاتورة شركة')}: {o.companyInvoice.name}</span></li>}
            </ul>
            <a className="btn wa block" href={waLink(c.phone, `Hello ${c.name.split(' ')[0]}, about your order ${o.number}`)} target="_blank" rel="noreferrer"><MessageCircle size={16} />{t('WhatsApp customer', 'مراسلة العميل على واتساب')}</a>
            <p className="muted xs center" dir="ltr">{c.phone}</p>
          </Card>

          <Card title={t('Payment', 'الدفع')} action={<Pill tone={o.payment.status === 'paid' ? 'ok' : o.payment.status === 'failed' ? 'danger' : 'muted'}>{o.payment.status === 'paid' ? t('Paid', 'مدفوع') : o.payment.status === 'failed' ? t('Failed', 'فشل') : o.payment.status === 'refunded' ? t('Refunded', 'مسترد') : t('Pending', 'معلّق')}</Pill>}>
            <div className="paybox"><CreditCard size={18} /><div><b>{o.payment.method === 'deema' ? 'Deema' : live ? tx(PAY[o.payment.method]) : `UPayments · ${tx(PAY[o.payment.method])}`}</b>{!live && <small className="muted num block">{o.payment.ref}</small>}</div><b className="num">{money(o.total)}</b></div>
            {live && <PaymentRefs o={o} />}
            {live && o.payment.status === 'pending' && can('revenue') && (
              <div className="inst">
                <p className="muted xs">{t('Use this only after you saw the money arrive, for example a bank transfer. Say how you know.', 'استخدمه فقط بعد التأكد من وصول المبلغ، مثل حوالة بنكية، واذكر كيف تأكدت.')}</p>
                <input className="inp" value={payNote} maxLength={300} onChange={e => setPayNote(e.target.value)} placeholder={t('e.g. transfer seen in the bank app', 'مثال: الحوالة ظاهرة في تطبيق البنك')} aria-label={t('How you confirmed payment', 'كيف تأكدت من الدفع')} />
                <button type="button" className="btn ghost block" disabled={!payNote.trim()} onClick={() => { void markPaid(o.id, payNote.trim()).then(ok => { if (ok) { setPayNote(''); notify(t('Payment recorded.', 'تم تسجيل الدفع.')); } }); }}><Check size={16} />{t('Record payment received', 'تسجيل استلام الدفعة')}</button>
              </div>
            )}
            {o.payment.method === 'deema' && (
              <div className="inst">{[0, 1, 2, 3].map(i => <span key={i} className={i < (o.payment.instalmentsPaid ?? 0) ? 'paid' : ''}><i />{i === 0 ? t('Today', 'اليوم') : `${t('Month', 'شهر')} ${i}`}</span>)}
                <p className="muted xs">{t('Deema pays Prime in full; the customer repays Deema.', 'تدفع ديما المبلغ كاملاً لبرايم، والعميل يسدّد لديما.')}</p></div>
            )}
          </Card>

          <Card title={o.shipping.method === 'digital' ? t('Download', 'التحميل') : o.shipping.method === 'pickup' ? t('Pick up', 'الاستلام') : t('Delivery', 'التوصيل')}>
            {o.shipping.method === 'digital' ? <p className="muted small">{t('Downloads only: no printing or delivery. The link is issued automatically when the payment is confirmed, and the order closes itself.', 'تحميلات فقط: بلا طباعة أو توصيل. يصدر الرابط تلقائياً عند تأكيد الدفع ويُغلق الطلب وحده.')}</p> : o.shipping.method === 'pickup' ? <p className="muted small">{t('Customer collects from the shop. Mark Ready to send them a message.', 'يستلم العميل من المحل. حوّله إلى «جاهز» لإرسال رسالة له.')}</p>
              : <p className="muted small">{(o.shipping.method as string) === 'pickup'
                ? t('Prime Flow tells the customer when the order is ready to collect. Mark it completed here once it is picked up.', 'يُبلغ Prime Flow العميل عندما يصبح الطلب جاهزاً للاستلام. علّمه مكتملاً هنا بعد استلامه.')
                : t('Prime Flow assigns the driver and keeps the customer updated. Mark it completed here once it is delivered.', 'يعيّن Prime Flow المندوب ويُبقي العميل على اطلاع. علّمه مكتملاً هنا بعد توصيله.')}</p>}
          </Card>

          {can('orders.cancel') && !['cancelled', 'delivered', 'failed'].includes(o.stage) && <button type="button" className="btn danger-ghost block" onClick={() => setCancel(true)}><XCircle size={16} />{live ? t('Cancel order', 'إلغاء الطلب') : t('Cancel and refund', 'إلغاء واسترداد')}</button>}
        </div>
      </div>

      <Modal open={ticket} onClose={() => setTicket(false)} title={t('Job ticket', 'بطاقة العمل')} wide footer={<>
        <button type="button" className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(staffLink).then(() => notify(t('Link copied', 'تم نسخ الرابط')), () => notify(staffLink)); }}><Copy size={16} />{t('Copy link', 'نسخ الرابط')}</button>
        <button type="button" className="btn ghost" onClick={() => window.print()}><Printer size={16} />{t('Print', 'طباعة')}</button>
        <a className={`btn primary ${live && !jobPath ? 'disabled' : ''}`} aria-disabled={live && !jobPath} href={`https://wa.me/?text=${encodeURIComponent(ticketText)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />{t('Send by WhatsApp', 'إرسال بالواتساب')}</a>
      </>}>
        <p className="xs muted tk-hint">{t('WhatsApp sends the job with a link to its job page: the products, choices, quantities, the customer’s design and the print files to download. No sign-in, no customer details or prices. The link works for 30 days.', 'الواتساب يرسل العمل مع رابط صفحة العمل: المنتجات والاختيارات والكميات وتصميم العميل وملفات الطباعة للتحميل. بدون تسجيل دخول، وبدون بيانات العميل أو الأسعار. الرابط صالح 30 يوماً.')}</p>
        <div className="ticket ticket-print">
          <div className="tk-h"><img src={img('logo-navy.png')} alt="" /><div><b className="num">{o.number}</b><small>{t('Due', 'التسليم')} {date(o.due)}</small></div></div>
          {o.items.map((it, i) => (
            <div key={i} className={`tk-item ${ticketThumbs[i] ? 'has-art' : ''}`}>{ticketThumbs[i] ? <a href={ticketThumbs[i]} target="_blank" rel="noreferrer" className="tk-art" title={t('The customer’s design', 'تصميم العميل')}><img src={ticketThumbs[i]} alt={t('The customer’s design', 'تصميم العميل')} onError={e => { (e.currentTarget as HTMLImageElement).src = img(it.img); }} /></a> : <img src={img(it.img)} alt="" />}<div><b>{it.name.en}</b><p>{it.spec.map(s => tx(s)).join(' · ')}</p>{it.production && <p><b>{tx(it.production)}</b></p>}<p><b className="num">{t('Qty', 'الكمية')} {it.qty}</b> · {t('File', 'الملف')}: {it.file ?? '—'}</p></div></div>
          ))}
          <div className="tk-grid"><span>{t('Delivery', 'التوصيل')}: <b>{o.shipping.method}</b></span><span>{t('Operator', 'المشغّل')}: ________</span><span>{t('QC', 'الجودة')}: ________</span></div>
        </div>
      </Modal>

      <Modal open={doneAsk} onClose={() => setDoneAsk(false)} title={t('Complete this order now', 'إنهاء الطلب مباشرة')}>
        <p className="muted">{t('Skips In production and marks the order as completed. Use it for orders that need no artwork or were handled outside the system. The reason is saved in the order history.', 'يتجاوز فحص الملف والبروفة والإنتاج والمندوب ويضع الطلب كمكتمل. استخدمه للطلبات التي لا تحتاج تصميماً أو تمت خارج النظام. يُحفظ السبب في سجل الطلب.')}</p>
        <label className="field" style={{ display: 'grid', gap: 6, marginTop: 10 }}><span>{t('Reason', 'السبب')}</span>
          <input className="inp" value={doneNote} maxLength={200} onChange={e => setDoneNote(e.target.value)} placeholder={t('For example: ready stock item, handed over', 'مثال: منتج جاهز من المخزون وتم تسليمه')} /></label>
        <div className="btns" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" className="btn ghost" onClick={() => setDoneAsk(false)}>{t('Cancel', 'إلغاء')}</button>
          <button type="button" className="btn primary" disabled={doneBusy || doneNote.trim().length < 3} onClick={() => { setDoneBusy(true); void moveOrder(o.id, 'delivered', { note: doneNote.trim() }).then(ok => { if (ok) { notify(t('Order completed.', 'تم إنهاء الطلب.')); setDoneAsk(false); } }).finally(() => setDoneBusy(false)); }}><Check size={16} />{t('Complete order', 'إنهاء الطلب')}</button>
        </div>
      </Modal>
      <Modal open={mailAsk} onClose={() => setMailAsk(false)} title={t('Resend emails', 'إعادة إرسال الإيميلات')}>
        <p className="muted">{t('Sends the order emails again, with the invoice PDF attached. The customer email is the payment confirmation; the owner email is the new-order alert with the customer’s files.', 'يعيد إرسال إيميلات الطلب ومعها فاتورة PDF. إيميل العميل هو تأكيد الدفع، وإيميل المالكة هو تنبيه الطلب الجديد مع ملفات العميل.')}</p>
        <div className="btns" style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {([['both', t('Send both', 'إرسال الاثنين')], ['customer', t('Customer only', 'للعميل فقط')], ['owners', t('Owner only', 'للمالكة فقط')]] as const).map(([who, label]) => (
            <button key={who} type="button" className={`btn ${who === 'both' ? 'primary' : 'ghost'}`} disabled={mailBusy} onClick={() => {
              setMailBusy(true);
              void api.post<{ customer: { ok: boolean; error?: string } | null; owners: { ok: boolean; error?: string } | null; error?: string }>(`/staff/orders/${o.id}/resend-emails`, { who })
                .then(r => { const bad = [r.customer, r.owners].find(x => x && !x.ok); notify(r.error ?? bad?.error ?? t('Emails sent.', 'تم إرسال الإيميلات.')); setMailAsk(false); })
                .catch(e => notify(e instanceof Error ? e.message : t('Could not send', 'تعذّر الإرسال')))
                .finally(() => setMailBusy(false));
            }}><Send size={16} />{label}</button>
          ))}
        </div>
      </Modal>
      <Modal open={invoice} onClose={() => setInvoice(false)} title={t('Invoice', 'الفاتورة')} wide footer={<><span className="xs muted">{t('In the print window choose “Save as PDF”.', 'من نافذة الطباعة اختر «حفظ بصيغة PDF».')}</span><button type="button" className="btn primary" onClick={() => window.print()}><Download size={16} />{t('Save as PDF', 'حفظ PDF')}</button></>}>
        <InvoiceDoc o={o} c={c} />
      </Modal>

      <ConfirmModal open={finAsk !== null} onClose={() => { if (!finBusy) setFinAsk(null); }} busy={finBusy} tone="primary" cancelLabel={t('Not yet', 'ليس بعد')} busyLabel={t('Completing…', 'جارٍ الإكمال…')}
        title={t(`Mark ${o.number} completed?`, `تعليم ${o.number} كمكتمل؟`)} confirmLabel={t('Mark completed', 'تعليم كمكتمل')}
        body={<p>{t('Do this once the customer has the order, picked up or delivered. A day later the customer gets one email asking for a review.', 'افعل ذلك بعد أن يستلم العميل طلبه، سواء من المحل أو بالتوصيل. بعد يوم يصل العميل بريد واحد يطلب تقييمه.')}</p>}
        onConfirm={async () => { setFinBusy(true); const ok = await moveOrder(o.id, 'delivered'); setFinBusy(false); if (ok) { setFinAsk(null); notify(t(`${o.number} completed.`, `اكتمل ${o.number}.`)); } }} />
      {editing && <EditContact o={o} onClose={() => setEditing(false)} />}
      <ConfirmModal open={askDel} onClose={() => setAskDel(false)} busy={delBusy} busyLabel={t('Deleting…', 'جارٍ الحذف…')} title={t(`Delete order ${o.number}?`, `حذف الطلب ${o.number}؟`)} confirmLabel={t('Delete order', 'حذف الطلب')}
        body={<p>{t('The order, its files, payments and history are removed. Orders with a payment are kept as accounting records: the server refuses unless this is the test site. To stop a real order, cancel it instead.', 'يُحذف الطلب وملفاته ومدفوعاته وسجله. الطلبات المدفوعة تُحفظ كسجلات محاسبية: يرفض الخادم الحذف إلا في الموقع التجريبي. لإيقاف طلب حقيقي ألغِه بدل حذفه.')}</p>}
        onConfirm={async () => { setDelBusy(true); const ok = await removeOrder(o.id); setDelBusy(false); if (ok) { setAskDel(false); notify(t('Order deleted.', 'تم حذف الطلب.')); go('orders'); } }} />
      <Modal open={cancel} onClose={() => setCancel(false)} title={t(`Cancel ${o.number}?`, `إلغاء ${o.number}؟`)} footer={<><button type="button" className="btn ghost" onClick={() => setCancel(false)}>{t('Keep order', 'إبقاء الطلب')}</button><button type="button" className="btn danger" disabled={live && !cancelReason.trim()} onClick={() => { void cancelOrder(o.id, cancelReason.trim() || 'Cancelled from the back office').then(ok => { if (ok) { setCancel(false); setCancelReason(''); notify(live ? t('Order cancelled.', 'تم إلغاء الطلب.') : t('Cancelled. Refund sent through the gateway.', 'تم الإلغاء وإرسال الاسترداد عبر بوابة الدفع.')); } }); }}>{live ? t('Cancel order', 'إلغاء الطلب') : <>{t('Cancel and refund', 'إلغاء واسترداد')} {money(o.total)}</>}</button></>}>
        {live ? <>
          <p>{t('Say why. The reason is saved on the order. Refunds are made by hand in the payment gateway for now.', 'اكتب السبب وسيُحفظ في الطلب. الاسترداد يتم يدوياً من بوابة الدفع حالياً.')}</p>
          <input className="inp" value={cancelReason} maxLength={300} onChange={e => setCancelReason(e.target.value)} placeholder={t('Reason for cancelling', 'سبب الإلغاء')} aria-label={t('Reason', 'السبب')} />
        </> : <p>{t(`The refund goes back through ${o.payment.method === 'deema' ? 'Deema' : 'UPayments'} and the customer gets an email and WhatsApp message.`, `يُعاد المبلغ عبر ${o.payment.method === 'deema' ? 'ديما' : 'UPayments'} ويصل للعميل إيميل ورسالة واتساب.`)}</p>}
      </Modal>
    </>
  );
}

