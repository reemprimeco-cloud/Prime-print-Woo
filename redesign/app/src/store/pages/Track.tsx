import { useEffect, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, FileUp } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { ApiError, api } from '../../shared/api';
import { go } from '../../shared/router';
import { limitLabel, markSendLater } from '../uploadArtwork';
import { beginUpload, UploadBar, useUploads } from '../uploads';
import { SendLaterBox } from '../SendLater';
import { A, DownloadList, type DownloadItem } from '../ui';

type View = {
  number: string; stage: string; flow: string[]; deliveryMethod: 'delivery' | 'pickup' | 'digital'; proof: { required: boolean; status: string; version: number | null; comment: string | null; pdf: boolean };
  totals: { subtotal: number; discount: number; delivery: number; total: number }; payment: { method: string; status: string } | null;
  downloads?: DownloadItem[];
  items: { id: number; canUpload: boolean; takesFile?: boolean; files: { name: string; expired: boolean; expiresAt: string }[]; name: { en: string; ar: string }; qty: number; total: number; spec: { group: { en: string; ar: string }; value: { en: string; ar: string } }[] }[];
};
const LABEL: Record<string, { en: string; ar: string }> = {
  new: { en: 'Order received', ar: 'استلمنا الطلب' }, artwork: { en: 'Artwork check', ar: 'مراجعة الملف' }, proof: { en: 'Proof for your approval', ar: 'بروفة لموافقتك' },
  approved: { en: 'Proof approved', ar: 'تم اعتماد البروفة' }, production: { en: 'In production', ar: 'قيد الإنتاج' }, ready: { en: 'Ready', ar: 'جاهز' },
  delivery: { en: 'Out for delivery', ar: 'خرج للتوصيل' }, delivered: { en: 'Completed', ar: 'مكتمل' }, cancelled: { en: 'Cancelled', ar: 'ملغي' },
};

const ACCEPT = '.pdf,.png,.jpg,.jpeg,.svg,.psd,.ai,.eps,.tif,.tiff,.zip';
/** Customer artwork for one item. The file goes straight to storage; we keep it for a limited time and then delete it. */
function ArtworkBox({ number, token, item, onDone }: { number: string; token: string; item: View['items'][number]; onDone: () => void }) {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [later, setLater] = useState<string | null>(null);
  const [upId, setUpId] = useState<string | null>(null);
  const get = useUploads(); const up = get(upId ?? undefined);
  const pick = (f: File | undefined) => { if (!f) return; setMsg(''); setLater(null); setBusy(true); setUpId(beginUpload(f)); };
  // when the upload reaches 100%, attach it to this order line; too large: send it by email or WhatsApp
  useEffect(() => {
    if (!up || !upId) return;
    if (up.status === 'failed') { setBusy(false); return; }
    if (up.status === 'toobig') { setBusy(false); setLater(up.name); void markSendLater(number, token, item.id, up.file); setUpId(null); return; }
    if (up.status !== 'done' || !up.key || !up.token) return;
    const { key, token: ut, name } = up; setUpId(null);
    api.post(`/orders/${encodeURIComponent(number)}/items/${item.id}/files/attach?token=${encodeURIComponent(token)}`, { key, token: ut, fileName: name })
      .then(() => onDone())
      .catch(e => setMsg(e instanceof ApiError ? e.message : t('The upload did not finish. Check your connection and try again.', 'لم يكتمل الرفع. تأكد من الاتصال وحاول مرة أخرى.')))
      .finally(() => setBusy(false));
  }, [up?.status]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="art-box">
      {item.files.map((f, i) => <p key={i} className="small"><Check size={13} /> <span dir="ltr">{f.name}</span> <span className="muted">{f.expired ? t('· removed to save space', '· حُذف لتوفير المساحة') : t('· kept until 2 weeks after delivery', '· محفوظ حتى أسبوعين بعد التسليم')}</span></p>)}
      {item.canUpload && <>
        <label className="btn ghost sm"><input type="file" accept={ACCEPT} hidden disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />{busy ? t('Uploading…', 'جارٍ الرفع…') : item.files.some(f => !f.expired) ? t('Add another file', 'إضافة ملف آخر') : t('Upload your design', 'ارفع تصميمك')}</label>
        <small className="muted">{t(`PDF, PNG, JPG, SVG, AI, PSD, EPS, TIFF or ZIP, up to ${limitLabel()}. We keep your file until two weeks after your order is delivered, then delete it.`, `PDF أو PNG أو JPG أو SVG أو AI أو PSD أو EPS أو TIFF أو ZIP حتى ${limitLabel()}. نحتفظ بملفك حتى أسبوعين بعد تسليم طلبك، ثم نحذفه.`)}</small>
      </>}
      {upId && <UploadBar id={upId} />}
      {later && <SendLaterBox number={number} files={[later]} compact />}
      {msg && <p className="field-err" role="alert"><AlertCircle size={14} />{msg}</p>}
    </div>
  );
}

/** The proof, on the order page itself: look at it, approve it or say what to change. */
function ProofBox({ number, token, proof, busy, onDecide }: { number: string; token: string; proof: View['proof']; busy: boolean; onDecide: (b: { decision: 'approved' | 'changes'; comment?: string }) => Promise<void> }) {
  const { t } = useLang();
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState('');
  const base = `/orders/${encodeURIComponent(number)}/proof`, q = `?token=${encodeURIComponent(token)}&v=${proof.version}`;
  const waiting = proof.status === 'sent';
  return (
    <section className="co-sec proof" aria-label={t('Your proof', 'البروفة')}>
      <h2>{waiting ? t('Your proof is ready', 'بروفتك جاهزة') : t('Your proof', 'البروفة')}</h2>
      <a href={`${base}/file${q}`} className="proof-img" aria-label={t('Open the proof', 'افتح البروفة')}><img src={`${base}/image${q}`} alt={t('Proof of your design', 'بروفة تصميمك')} /></a>
      <a href={`${base}/file${q}`} className="link small">{proof.pdf ? t('Download the PDF', 'تحميل ملف PDF') : t('Download full size', 'تحميل بالحجم الكامل')}</a>
      {waiting ? <>
        <p className="muted small">{t('Check the text, colours and size. We print after you approve.', 'راجع النصوص والألوان والمقاس. نطبع بعد موافقتك.')}</p>
        {!edit ? <div className="btns">
          <button type="button" className="btn primary" disabled={busy} onClick={() => { void onDecide({ decision: 'approved' }); }}><Check size={16} />{t('Approve', 'أوافق')}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setEdit(true)}>{t('I want a change', 'أريد تعديلاً')}</button>
        </div> : <form className="field" onSubmit={e => { e.preventDefault(); if (text.trim()) void onDecide({ decision: 'changes', comment: text.trim() }); }}>
          <label htmlFor="pf-c">{t('What should we change?', 'ما الذي تريد تعديله؟')}</label>
          <textarea id="pf-c" rows={3} maxLength={1000} value={text} onChange={e => setText(e.target.value)} autoFocus />
          <div className="btns"><button type="submit" className="btn primary" disabled={busy || !text.trim()}>{t('Send', 'إرسال')}</button><button type="button" className="btn ghost" onClick={() => setEdit(false)}>{t('Back', 'رجوع')}</button></div>
        </form>}
      </> : proof.status === 'approved' ? <p className="ok-note"><CheckCircle2 size={16} />{t('You approved this proof.', 'اعتمدت هذه البروفة.')}</p>
        : <p className="muted small">{t('You asked for a change. The new proof will appear here.', 'طلبت تعديلاً، وستظهر البروفة الجديدة هنا.')}{proof.comment && <> <bdi>«{proof.comment}»</bdi></>}</p>}
    </section>
  );
}

/** Follow an order with the link from the confirmation: no account needed. */
export default function TrackPage({ number, token }: { number: string; token: string }) {
  const { t, lang } = useLang();
  const money = useMoney();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get<{ order: View }>(`/orders/${encodeURIComponent(number)}?token=${encodeURIComponent(token)}`).then(r => setV(r.order)).catch(e => setErr(e instanceof ApiError && e.status === 404 ? t('We could not find this order. Check the link in your confirmation.', 'لم نجد هذا الطلب. تأكد من الرابط في رسالة التأكيد.') : t('Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.')));
  useEffect(() => { void load(); }, [number, token]); // eslint-disable-line
  const act = async (path: string, body: unknown) => { setBusy(true); setErr(''); try { await api.post(`/orders/${encodeURIComponent(number)}/${path}?token=${encodeURIComponent(token)}`, body); await load(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Error'); } setBusy(false); };

  if (err && !v) return <div className="wrap page narrow"><p className="field-err" role="alert"><AlertCircle size={14} />{err}</p><A to="" className="btn ghost">{t('Back to the shop', 'العودة للمتجر')}</A></div>;
  if (!v) return <div className="wrap page narrow"><p className="muted">{t('Loading…', 'جارٍ التحميل…')}</p></div>;
  const idx = v.flow.indexOf(v.stage);
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{t('Order', 'الطلب')} <span className="num">{v.number}</span></h1><p className="muted">{LABEL[v.stage] ? (lang === 'ar' ? LABEL[v.stage].ar : LABEL[v.stage].en) : v.stage}{v.payment ? ` · ${v.payment.status === 'paid' ? t('Paid', 'مدفوع') : t('Payment pending', 'الدفع معلّق')}` : ''}</p></div>
      {v.stage !== 'cancelled' && (
        <ol className="track-steps" aria-label={t('Order progress', 'تقدّم الطلب')}>
          {v.flow.map((s, i) => <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''} aria-current={i === idx ? 'step' : undefined}><span>{i < idx ? <Check size={14} /> : i + 1}</span>{lang === 'ar' ? LABEL[s]?.ar : LABEL[s]?.en}</li>)}
        </ol>
      )}
      {v.proof.version && v.stage !== 'cancelled' && <ProofBox number={number} token={token} proof={v.proof} busy={busy} onDecide={body => act('proof', body)} />}
      {v.payment?.status === 'paid' && v.items.some(i => i.canUpload && i.takesFile && !i.files.length) && <div className="info-card" role="status"><FileUp size={20} /><div><b>{t('Your design file is still needed', 'بقي ملف التصميم')}</b><p className="muted small">{t('Upload it below, next to the product. Printing starts once it arrives.', 'ارفعه أدناه بجانب المنتج. تبدأ الطباعة بعد وصوله.')}</p></div></div>}
      {v.downloads && v.downloads.length > 0 && <DownloadList items={v.downloads} />}
      <section className="co-sec">
        {v.items.map((i, k) => (
          <div key={k} className="track-item"><b>{lang === 'ar' ? i.name.ar : i.name.en}</b> <span className="muted num">× {i.qty}</span><span className="num">{money(i.total)}</span>
            <small className="muted">{i.spec.map(s => `${lang === 'ar' ? s.value.ar : s.value.en}`).join(' · ')}</small>
            {(i.canUpload || i.files.length > 0) && <ArtworkBox number={number} token={token} item={i} onDone={() => { void load(); }} />}</div>
        ))}
        <dl className="totals">
          <div><dt>{t('Subtotal', 'المجموع الفرعي')}</dt><dd className="num">{money(v.totals.subtotal)}</dd></div>
          {v.totals.discount > 0 && <div className="disc"><dt>{t('Discount', 'الخصم')}</dt><dd className="num">−{money(v.totals.discount)}</dd></div>}
          <div><dt>{v.deliveryMethod === 'digital' ? t('Download', 'التحميل') : v.deliveryMethod === 'pickup' ? t('Pick up', 'الاستلام') : t('Delivery', 'التوصيل')}</dt><dd className="num">{v.totals.delivery ? money(v.totals.delivery) : t('Free', 'مجاناً')}</dd></div>
          <div className="grand"><dt>{t('Total', 'الإجمالي')}</dt><dd className="num">{money(v.totals.total)}</dd></div>
        </dl>
      </section>
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      <div className="btns">
        {v.stage === 'new' && !(v.deliveryMethod === 'digital' && v.payment?.status === 'paid') && <button type="button" className="btn danger-ghost" disabled={busy} onClick={() => { if (confirm(t('Cancel this order?', 'إلغاء هذا الطلب؟'))) void act('cancel', {}); }}>{t('Cancel order', 'إلغاء الطلب')}</button>}
        <button type="button" className="btn primary" disabled={busy} onClick={() => go(`reorder/${number}/${token}`)}>{t('Order again', 'أعد الطلب')}</button>
        <button type="button" className="btn ghost" onClick={() => go('shop')}>{t('Keep shopping', 'متابعة التسوّق')}</button>
      </div>
    </div>
  );
}
