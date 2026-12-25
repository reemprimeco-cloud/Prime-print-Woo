import NumberInput from '../../shared/NumberInput';
import { useCallback, useEffect, useState } from 'react';
import { Copy, Mail, Phone, Send } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { useDate, useLang, useMoney, type L10n } from '../../shared/i18n';
import { img } from '../../shared/data';
import { A, Card, Field, PageHead, Pill, useAdmin } from '../ui';

type Quote = { id: number; number: string; state: 'open' | 'quoted' | 'expired' | 'paid' | 'declined'; token: string; name: string; email: string; phone: string; product: L10n; image: string | null; qty: number; spec: { value: L10n }[]; message: string | null; total: number | null; note: string | null; validUntil: string | null; createdAt: string; sitePrice: number | null; order: { id: number; number: string } | null };
const STATE: Record<Quote['state'], { l: L10n; tone: 'info' | 'warn' | 'ok' | 'muted' }> = {
  open: { l: { en: 'Needs a price', ar: 'بانتظار السعر' }, tone: 'warn' }, quoted: { l: { en: 'Price sent', ar: 'أُرسل السعر' }, tone: 'info' }, expired: { l: { en: 'Expired', ar: 'منتهي' }, tone: 'muted' },
  paid: { l: { en: 'Paid', ar: 'مدفوع' }, tone: 'ok' }, declined: { l: { en: 'Declined', ar: 'مرفوض' }, tone: 'muted' },
};

function QuoteCard({ q, reload }: { q: Quote; reload: () => Promise<void> }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const date = useDate();
  const { notify } = useAdmin();
  const [edit, setEdit] = useState(q.state === 'open');
  const [total, setTotal] = useState(q.total != null ? String(q.total) : '');
  const [note, setNote] = useState(q.note ?? '');
  const [days, setDays] = useState('14');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const link = `${location.origin}/#/quote/${q.token}`;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f(); await reload(); } catch (e) { setErr(e instanceof ApiError ? e.message : t('Could not save.', 'تعذّر الحفظ.')); } setBusy(false); };
  const send = () => run(async () => {
    const r = await api.post<{ mailed: boolean }>(`/staff/quotes/${q.id}/answer`, { total: Math.round(Number(total) * 1000) / 1000, note: note.trim() || undefined, days: Math.min(90, Math.max(1, Math.round(Number(days) || 14))) });
    setEdit(false);
    notify(r.mailed ? t('Price sent to the customer with a payment link.', 'أُرسل السعر للعميل مع رابط الدفع.') : t('Price saved, but the email did not go out. Copy the link and send it yourself.', 'حُفظ السعر لكن الإيميل لم يُرسل. انسخي الرابط وأرسليه.'));
  });
  return (
    <Card title={`${q.number} · ${q.name}`} action={<Pill tone={STATE[q.state].tone}>{tx(STATE[q.state].l)}</Pill>}>
      <div className="qt">
        <div className="qt-p">{q.image && <img src={img(q.image)} alt="" />}<div><b>{tx(q.product)} <span className="muted num">× {q.qty.toLocaleString('en-US')}</span></b>{q.spec.length > 0 && <p className="muted small">{q.spec.map(s => tx(s.value)).join(' · ')}</p>}<p className="muted xs">{date(q.createdAt, true)}{q.sitePrice != null && <> · {t('Site price for these choices', 'سعر الموقع لنفس الخيارات')}: <span className="num">{money(q.sitePrice)}</span></>}</p></div></div>
        {q.message && <p className="qt-m"><bdi>{q.message}</bdi></p>}
        <p className="small qt-c"><a className="link" href={`tel:${q.phone}`} dir="ltr"><Phone size={14} /> {q.phone}</a><a className="link" href={`mailto:${q.email}`} dir="ltr"><Mail size={14} /> {q.email}</a></p>
        {!edit && q.total != null && <p className="qt-t"><b className="num">{money(q.total)}</b>{q.validUntil && q.state !== 'paid' && <span className="muted small"> · {t('until', 'حتى')} {date(q.validUntil)}</span>}{q.order && <A to={`orders/${q.order.id}`} className="link num"> {q.order.number}</A>}</p>}
        {edit && q.state !== 'paid' && <div className="form">
          <Field label={t('Total price (KWD)', 'السعر الإجمالي (د.ك)')}><NumberInput className="inp num" min={0} step={0.5} value={total} onChange={e => setTotal(e.target.value)} /></Field>
          <Field label={t('Valid for (days)', 'صالح لمدة (أيام)')}><NumberInput className="inp num" min={1} max={90} value={days} onChange={e => setDays(e.target.value)} /></Field>
          <Field label={t('Note to the customer (optional)', 'ملاحظة للعميل (اختياري)')} wide><textarea className="inp" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></Field>
        </div>}
        {err && <p className="small bad-t" role="alert">{err}</p>}
        {q.state !== 'paid' && <div className="qt-a">
          {edit ? <button type="button" className="btn primary" disabled={busy || !(Number(total) > 0)} onClick={() => { void send(); }}><Send size={16} />{t('Send the price', 'أرسل السعر')}</button> : <button type="button" className="btn ghost" onClick={() => setEdit(true)}>{q.state === 'quoted' ? t('Change the price', 'تعديل السعر') : t('Send a new price', 'أرسل سعراً جديداً')}</button>}
          {q.state === 'quoted' && <button type="button" className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(link).then(() => notify(t('Link copied', 'تم نسخ الرابط')), () => notify(link)); }}><Copy size={16} />{t('Copy the payment link', 'نسخ رابط الدفع')}</button>}
          {(q.state === 'open' || q.state === 'quoted') && <button type="button" className="btn danger-ghost" disabled={busy} onClick={() => { void run(() => api.post(`/staff/quotes/${q.id}/decline`, {})); }}>{t('Decline', 'رفض')}</button>}
        </div>}
      </div>
    </Card>
  );
}

/** Quote requests from the site: answer with one price, the customer gets an email with a link that leads to payment. */
export default function QuotesPage({ onCount }: { onCount?: (n: number) => void }) {
  const { t } = useLang();
  const [list, setList] = useState<Quote[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => { try { const r = await api.get<{ quotes: Quote[] }>('/staff/quotes'); setList(r.quotes); setErr(''); onCount?.(r.quotes.filter(q => q.state === 'open').length); } catch (e) { setErr(e instanceof ApiError ? e.message : t('Could not load the quotes.', 'تعذّر تحميل عروض الأسعار.')); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  return (
    <>
      <PageHead title={t('Quotes', 'عروض الأسعار')} sub={t('Requests from the site. Send a price and the customer pays from their link.', 'طلبات من الموقع. أرسلي السعر ويدفع العميل من رابطه.')} />
      {err && <p className="banner bad" role="alert">{err}</p>}
      {!list && !err ? <p className="muted">{t('Loading…', 'جارٍ التحميل…')}</p> : list?.length === 0 ? <Card title={t('No requests yet', 'لا توجد طلبات بعد')}><p className="muted small">{t('A request shows here, and on your phone if alerts are on, as soon as a customer sends it.', 'يظهر الطلب هنا، وعلى جوالك إذا كانت التنبيهات مفعّلة، فور إرساله.')}</p></Card>
        : <div className="qt-list">{list?.map(q => <QuoteCard key={`${q.id}-${q.state}-${q.total}`} q={q} reload={load} />)}</div>}
    </>
  );
}
