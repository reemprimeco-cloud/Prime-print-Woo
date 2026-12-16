import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Info, ShieldCheck } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { api, ApiError } from '../../shared/api';
import { Field, Modal, PageHead, Pill, useAdmin } from '../ui';

/** The real "Integrations" page: the owner types keys here, the server stores them encrypted and never sends them back. */
type FieldView = { key: string; label: { en: string; ar: string }; secret: boolean; options?: string[]; placeholder?: string; optional: boolean; set: boolean; value?: string; last4?: string };
type Provider = { id: string; name: string; purpose: { en: string; ar: string }; usedBy: 'payments' | 'email' | 'marketing'; ready: boolean; fields: FieldView[] };
type Payload = { integrations: Provider[]; urls: { upaymentsWebhook: string; deemaWebhook: string } | null; testMode: boolean };

const GROUPS: { id: Provider['usedBy']; en: string; ar: string }[] = [
  { id: 'payments', en: 'Payment gateways', ar: 'بوابات الدفع' }, { id: 'email', en: 'Email', ar: 'البريد الإلكتروني' }, { id: 'marketing', en: 'Marketing and tracking', ar: 'التسويق والتتبّع' },
];
const MARK: Record<string, { m: string; c: string }> = { upayments: { m: 'U', c: '#1A73E8' }, deema: { m: 'D', c: '#D9576A' }, resend: { m: '@', c: '#10254A' }, meta: { m: 'f', c: '#1877F2' } };
const OPTION_LABEL: Record<string, { en: string; ar: string }> = {
  test: { en: 'Test mode', ar: 'وضع الاختبار' }, live: { en: 'Live', ar: 'مباشر' }, sandbox: { en: 'Sandbox (test)', ar: 'تجريبي' }, production: { en: 'Production (live)', ar: 'مباشر' },
  hosted: { en: 'UPayments page', ar: 'صفحة UPayments' }, whitelabel: { en: 'Our own buttons (white-label)', ar: 'أزرارنا (white-label)' },
};

export function LiveIntegrationsPage() {
  const { t, tx } = useLang();
  const { notify } = useAdmin();
  const [data, setData] = useState<Payload | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Provider | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [clear, setClear] = useState<string[]>([]);
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => { try { setData(await api.get<Payload>('/staff/integrations')); setErr(''); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not load'); } }, []);
  useEffect(() => { void load(); }, [load]);

  const start = (p: Provider) => { setOpen(p); setClear([]); setShow({}); setVals(Object.fromEntries(p.fields.filter(f => !f.secret).map(f => [f.key, f.value ?? '']))); };
  const save = async () => {
    if (!open) return;
    setBusy(true);
    try {
      const out = await api.post<{ integrations: Provider[] }>(`/staff/integrations/${open.id}`, { values: vals, clear });
      setData(d => (d ? { ...d, integrations: out.integrations } : d)); setOpen(null);
      notify(t('Saved. Keys are stored encrypted.', 'تم الحفظ. المفاتيح محفوظة مشفّرة.'));
    } catch (e) { notify(e instanceof ApiError ? e.message : t('Could not save', 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const copy = (s: string) => { void navigator.clipboard?.writeText(s).then(() => notify(t('Copied', 'تم النسخ'))); };
  const webhook = open && data?.urls ? (open.id === 'upayments' ? data.urls.upaymentsWebhook : open.id === 'deema' ? data.urls.deemaWebhook : null) : null;

  return (
    <>
      <PageHead title={t('Integrations', 'الربط')} sub={t('Enter your keys here. They are encrypted on the server and never shown again, only the last 4 characters.', 'أدخلي مفاتيحك هنا. تُشفَّر على الخادم ولا تظهر مجدداً، فقط آخر 4 أحرف.')} />
      {err && <div className="banner info"><Info size={18} />{err}</div>}
      {data?.testMode && <div className="banner info"><Info size={18} />{t('This is the test site. Behind Vercel sign-in, the payment providers cannot send their confirmation calls, so a payment is confirmed when the customer returns to the site.', 'هذا الموقع التجريبي. لأنه محمي بتسجيل دخول Vercel لا تستطيع بوابات الدفع إرسال إشعاراتها، فيتأكد الدفع عند عودة العميل إلى الموقع.')}</div>}
      {data && GROUPS.map(g => (
        <section key={g.id} className="ig-group">
          <h2 className="ig-h">{t(g.en, g.ar)}</h2>
          <div className="ig-grid">
            {data.integrations.filter(p => p.usedBy === g.id).map(p => (
              <article key={p.id} className="ig">
                <div className="ig-top"><span className="ig-mark" style={{ background: MARK[p.id]?.c ?? '#444' }}>{MARK[p.id]?.m ?? ''}</span><b>{p.name}</b>
                  {p.ready ? <Pill tone="ok">{t('Keys saved', 'المفاتيح محفوظة')}</Pill> : <Pill tone="muted">{t('Not set up', 'غير مُعدّ')}</Pill>}</div>
                <p className="muted small">{tx(p.purpose)}</p>
                {p.id === 'resend' && <p className="xs muted">{t('Order emails are not sent yet; this saves the key for when they are switched on.', 'رسائل الطلبات لا تُرسل بعد؛ هذا يحفظ المفتاح لحين تفعيلها.')}</p>}
                <div className="btns"><button type="button" className="btn ghost sm" onClick={() => start(p)}>{p.ready ? t('Configure', 'إعدادات') : t('Add keys', 'إضافة المفاتيح')}</button></div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}
        footer={open && <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save', 'حفظ')}</button>}>
        {open && (
          <div className="form one">
            <p className="muted small">{tx(open.purpose)}</p>
            <p className="xs muted"><ShieldCheck size={13} style={{ verticalAlign: '-2px' }} /> {t('Leave a key box empty to keep the saved key.', 'اترك خانة المفتاح فارغة للإبقاء على المفتاح المحفوظ.')}</p>
            {open.fields.map(f => (
              <Field key={f.key} label={`${tx(f.label)}${f.optional ? t(' (optional)', ' (اختياري)') : ''}`}>
                {f.options ? (
                  <div className="seg-sm">{f.options.map(o => <button key={o} type="button" className={vals[f.key] === o ? 'on' : ''} onClick={() => setVals(v => ({ ...v, [f.key]: o }))}>{OPTION_LABEL[o] ? tx(OPTION_LABEL[o]) : o}</button>)}</div>
                ) : f.secret ? (
                  <>
                    <div className="inp-wrap"><input className="inp" dir="ltr" autoComplete="off" spellCheck={false} type={show[f.key] ? 'text' : 'password'} value={vals[f.key] ?? ''}
                      placeholder={f.set && !clear.includes(f.key) ? `•••• ${f.last4}  ${t('(saved)', '(محفوظ)')}` : t('Paste the key', 'الصقي المفتاح')}
                      onChange={e => setVals(v => ({ ...v, [f.key]: e.target.value }))} />
                      <button type="button" className="ibtn" onClick={() => setShow(s => ({ ...s, [f.key]: !s[f.key] }))} aria-label={t('Show or hide', 'إظهار أو إخفاء')}>{show[f.key] ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
                    {f.set && <button type="button" className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => setClear(c => (c.includes(f.key) ? c.filter(x => x !== f.key) : [...c, f.key]))}>{clear.includes(f.key) ? <><Check size={13} /> {t('Will be removed on save', 'سيُحذف عند الحفظ')}</> : t('Remove saved key', 'حذف المفتاح المحفوظ')}</button>}
                  </>
                ) : (
                  <input className="inp" dir="ltr" value={vals[f.key] ?? ''} placeholder={f.placeholder} onChange={e => setVals(v => ({ ...v, [f.key]: e.target.value }))} />
                )}
              </Field>
            ))}
            {open.id === 'upayments' && <p className="xs muted">{t('The confirmation address is sent with every payment, so there is nothing to set in the UPayments dashboard.', 'عنوان التأكيد يُرسل مع كل عملية دفع، فلا حاجة لضبط شيء في لوحة UPayments.')}</p>}
            {webhook && open.id === 'deema' && <Field label={t('Webhook URL (paste into the Deema merchant dashboard)', 'رابط الويب هوك (يُلصق في لوحة تاجر Deema)')}>
              <div className="inp-wrap"><input className="inp" dir="ltr" readOnly value={webhook} /><button type="button" className="ibtn" aria-label={t('Copy', 'نسخ')} onClick={() => copy(webhook)}><Copy size={15} /></button></div></Field>}
          </div>
        )}
      </Modal>
    </>
  );
}
