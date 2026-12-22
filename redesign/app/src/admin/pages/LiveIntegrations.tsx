import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Image as ImageIcon, Info, Mail, Pause, Send, ShieldCheck } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { api, ApiError } from '../../shared/api';
import { ConfirmModal, Field, Modal, PageHead, Pill, useAdmin } from '../ui';

/** The real "Integrations" page: the owner types keys here, the server stores them encrypted and never sends them back. */
type FieldView = { key: string; label: { en: string; ar: string }; secret: boolean; options?: string[]; placeholder?: string; optional: boolean; set: boolean; value?: string; last4?: string };
type Provider = { id: string; name: string; purpose: { en: string; ar: string }; usedBy: 'payments' | 'email' | 'marketing' | 'accounting' | 'website' | 'testing'; ready: boolean; fields: FieldView[] };
type Payload = { integrations: Provider[]; urls: { upaymentsWebhook: string; deemaWebhook: string } | null; testMode: boolean };

const GROUPS: { id: Provider['usedBy']; en: string; ar: string }[] = [
  { id: 'accounting', en: 'Accounting and production', ar: 'المحاسبة والإنتاج' },
  { id: 'payments', en: 'Payment gateways', ar: 'بوابات الدفع' }, { id: 'email', en: 'Email', ar: 'البريد الإلكتروني' }, { id: 'marketing', en: 'Marketing and tracking', ar: 'التسويق والتتبّع' },
  { id: 'website', en: 'Website', ar: 'الموقع' },
  { id: 'testing', en: 'Testing', ar: 'التجربة' },
];
const MARK: Record<string, { m: string; c: string }> = { googlelogin: { m: 'G', c: '#4285F4' }, applelogin: { m: 'A', c: '#000000' }, apns: { m: 'A', c: '#000000' }, googlemaps: { m: 'G', c: '#34A853' }, upayments: { m: 'U', c: '#1A73E8' }, deema: { m: 'D', c: '#D9576A' }, resend: { m: '@', c: '#10254A' }, meta: { m: 'f', c: '#1877F2' }, quickbooks: { m: 'Q', c: '#2CA01C' }, primeflow: { m: 'P', c: '#10254A' } };
const OPTION_LABEL: Record<string, { en: string; ar: string }> = {
  test: { en: 'Test mode', ar: 'وضع الاختبار' }, live: { en: 'Live', ar: 'مباشر' }, sandbox: { en: 'Sandbox (test)', ar: 'تجريبي' }, production: { en: 'Production (live)', ar: 'مباشر' },
  hosted: { en: 'UPayments page', ar: 'صفحة UPayments' }, whitelabel: { en: 'Our own buttons (white-label)', ar: 'أزرارنا (white-label)' },
};


type QbState = { ready: boolean; connected: boolean; environment: string; realmId: string | null; syncFrom: string; synced: number; pending: number; failed: number; lastSyncedAt: string | null; errors: { number: string; error: string; attempts: number }[]; redirectUri: string };
/** QuickBooks: connect once with Intuit, then every paid order is sent as a Sales Receipt. Failures stay listed here and retry by themselves. */
function QuickBooksPanel({ refreshKey }: { refreshKey: number }) {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [st, setSt] = useState<QbState | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.get<QbState>('/staff/quickbooks/status').then(setSt).catch(() => setSt(null)); }, []);
  useEffect(load, [load, refreshKey]);
  if (!st) return null;
  const act = async (fn: () => Promise<unknown>, done?: string) => { setBusy(true); try { await fn(); if (done) notify(done); } catch (e) { notify(e instanceof ApiError ? e.message : t('Something went wrong', 'حدث خطأ')); } setBusy(false); load(); };
  const connect = () => act(async () => { const r = await api.post<{ url: string }>('/staff/quickbooks/connect', {}); window.location.href = r.url; });
  const sync = (retryFailed: boolean) => act(async () => { const r = await api.post<{ synced: number; failed: number; skipped?: string }>('/staff/quickbooks/sync', { retryFailed }); notify(r.skipped ? t('Connect QuickBooks first', 'اربطي QuickBooks أولًا') : t(`Sent ${r.synced}, failed ${r.failed}`, `أُرسل ${r.synced}، فشل ${r.failed}`)); });
  return (
    <div className="info-card" style={{ marginTop: 10 }} role="status"><div style={{ width: '100%' }}>
      <b>{st.connected ? t('Connected to QuickBooks', 'متصل بـ QuickBooks') : t('Not connected yet', 'غير متصل بعد')}{st.connected ? ` · ${st.environment}` : ''}</b>
      {st.connected && <p className="small">{t(`Sent ${st.synced} · waiting ${st.pending} · failed ${st.failed}`, `أُرسل ${st.synced} · بالانتظار ${st.pending} · فشل ${st.failed}`)}{st.lastSyncedAt ? ` · ${t('last', 'آخر إرسال')} ${new Date(st.lastSyncedAt).toLocaleString()}` : ''}</p>}
      {st.connected && <p className="xs muted">{t(`Orders paid from ${st.syncFrom} are sent automatically; anything that fails is retried every 15 minutes.`, `الطلبات المدفوعة من ${st.syncFrom} تُرسل تلقائيًا، وما يفشل يُعاد كل 15 دقيقة.`)}</p>}
      {!st.connected && <p className="xs muted">{t('In the Intuit developer dashboard, add this Redirect URI to your app (Production keys), then save the keys above and press Connect:', 'في لوحة Intuit للمطورين أضيفي رابط إعادة التوجيه هذا إلى تطبيقك (مفاتيح Production)، ثم احفظي المفاتيح أعلاه واضغطي ربط:')}</p>}
      {!st.connected && <div className="inp-wrap"><input className="inp" dir="ltr" readOnly value={st.redirectUri} /><button type="button" className="ibtn" aria-label={t('Copy', 'نسخ')} onClick={() => { void navigator.clipboard?.writeText(st.redirectUri).then(() => notify(t('Copied', 'تم النسخ'))); }}><Copy size={15} /></button></div>}
      {st.errors.length > 0 && <ul className="small" style={{ margin: '8px 0', paddingInlineStart: 18 }}>{st.errors.map(e => <li key={e.number} dir="ltr"><b>{e.number}</b> · {e.error} ({e.attempts})</li>)}</ul>}
      <div className="btns" style={{ marginTop: 8 }}>
        <button type="button" className="btn primary sm" disabled={busy || !st.ready} onClick={connect}>{st.connected ? t('Reconnect', 'إعادة الربط') : t('Connect QuickBooks', 'ربط QuickBooks')}</button>
        {st.connected && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => sync(false)}>{t('Send now', 'إرسال الآن')}</button>}
        {st.failed > 0 && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => sync(true)}>{t('Retry failed', 'إعادة المحاولة للفاشل')}</button>}
        {st.connected && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => act(() => api.post('/staff/quickbooks/disconnect', {}), t('Disconnected', 'تم فصل الربط'))}>{t('Disconnect', 'فصل')}</button>}
      </div>
    </div></div>
  );
}

type PfState = { ready: boolean; syncFrom: string; sent: number; pending: number; failed: number; lastSentAt: string | null; errors: { number: string; error: string; attempts: number }[] };
/** Prime Flow: paid orders are pushed to the production board by themselves. This shows what went, what is waiting, and what was refused. */
function PrimeFlowPanel({ refreshKey }: { refreshKey: number }) {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [st, setSt] = useState<PfState | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.get<PfState>('/staff/primeflow/status').then(setSt).catch(() => setSt(null)); }, []);
  useEffect(load, [load, refreshKey]);
  if (!st) return null;
  const sync = async (retryFailed: boolean) => {
    setBusy(true);
    try { const r = await api.post<{ sent: number; failed: number; skipped?: string }>('/staff/primeflow/sync', { retryFailed }); notify(r.skipped ? t('Save the address and the secret first', 'احفظي الرابط والسر أولًا') : t(`Sent ${r.sent}, failed ${r.failed}`, `أُرسل ${r.sent}، فشل ${r.failed}`)); }
    catch (e) { notify(e instanceof ApiError ? e.message : t('Something went wrong', 'حدث خطأ')); }
    setBusy(false); load();
  };
  return (
    <div className="info-card" style={{ marginTop: 10 }} role="status"><div style={{ width: '100%' }}>
      <b>{st.ready ? t('Sending paid orders to Prime Flow', 'الطلبات المدفوعة تُرسل إلى Prime Flow') : t('Not set up yet', 'غير مُعدّ بعد')}</b>
      {st.ready && <p className="small">{t(`Sent ${st.sent} · waiting ${st.pending} · failed ${st.failed}`, `أُرسل ${st.sent} · بالانتظار ${st.pending} · فشل ${st.failed}`)}{st.lastSentAt ? ` · ${t('last', 'آخر إرسال')} ${new Date(st.lastSentAt).toLocaleString()}` : ''}</p>}
      <p className="xs muted">{st.ready
        ? t(`Orders paid from ${st.syncFrom} go once, when paid. Anything refused is retried every 15 minutes. Download-only orders are not sent.`, `الطلبات المدفوعة من ${st.syncFrom} تُرسل مرة واحدة عند الدفع، وما يُرفض يُعاد كل 15 دقيقة. طلبات التحميل الرقمي لا تُرسل.`)
        : t('Add the webhook address and the shared secret (the same value as WOOCOMMERCE_WEBHOOK_SECRET in Prime Flow).', 'أضيفي رابط الاستقبال والسر المشترك (نفس قيمة WOOCOMMERCE_WEBHOOK_SECRET في Prime Flow).')}</p>
      {st.errors.length > 0 && <ul className="small" style={{ margin: '8px 0', paddingInlineStart: 18 }}>{st.errors.map(e => <li key={e.number} dir="ltr"><b>{e.number}</b> · {e.error} ({e.attempts})</li>)}</ul>}
      {st.ready && <div className="btns" style={{ marginTop: 8 }}>
        <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { void sync(false); }}>{t('Send now', 'إرسال الآن')}</button>
        {st.failed > 0 && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => { void sync(true); }}>{t('Retry failed', 'إعادة المحاولة للفاشل')}</button>}
      </div>}
    </div></div>
  );
}

type PhotoState = { total: number; copied: number; remaining: number; batchCopied?: number; failed?: { id: number; reason: string }[] };
/** Product photos still point at the old WordPress site. This copies them into our own storage, a few at a time, and can be run again safely. */
function PhotosCard() {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [st, setSt] = useState<PhotoState | null>(null);
  const [run, setRun] = useState(false);
  const [missing, setMissing] = useState(false);
  const [why, setWhy] = useState('');
  useEffect(() => { api.get<PhotoState>('/staff/photos').then(setSt).catch(e => { if (e instanceof ApiError && e.status === 404) setMissing(true); }); }, []);
  const go = async () => {
    setRun(true);
    try {
      let guard = 0, last = -1;
      for (;;) {
        const r = await api.post<PhotoState>('/staff/photos/copy', { limit: 6 }); setSt(r); setWhy(r.failed?.[0] ? `#${r.failed[0].id}: ${r.failed[0].reason}` : '');
        if (r.remaining === 0 || r.remaining === last || ++guard > 200) { if (r.remaining > 0) notify(t(`${r.remaining} photos could not be copied.`, `تعذّر نسخ ${r.remaining} صورة.`)); else notify(t('All photos are now in your own storage.', 'كل الصور صارت في مخزنك الخاص.')); break; }
        last = r.remaining;
      }
    } catch (e) { notify(e instanceof ApiError ? e.message : t('Copy stopped. Run it again to continue.', 'توقف النسخ. شغّليه مجدداً للمتابعة.')); }
    setRun(false);
  };
  if (missing || !st) return null;
  const pct = st.total ? Math.round((st.copied / st.total) * 100) : 100;
  return (
    <section className="ig-group">
      <h2 className="ig-h">{t('Product photos', 'صور المنتجات')}</h2>
      <article className="ig" style={{ maxWidth: 520 }}>
        <div className="ig-top"><span className="ig-mark" style={{ background: '#10254A' }}><ImageIcon size={16} /></span><b>{t('Copy photos from the old site', 'نسخ الصور من الموقع القديم')}</b>
          {st.remaining === 0 ? <Pill tone="ok">{t('Done', 'تم')}</Pill> : <Pill tone="warn">{t(`${st.remaining} left`, `متبقي ${st.remaining}`)}</Pill>}</div>
        <p className="muted small">{t(`${st.copied} of ${st.total} photos are in your own storage. The rest still load from the old WordPress site, which stops when its plan ends.`, `${st.copied} من ${st.total} صورة في مخزنك الخاص. الباقي ما زال يُحمَّل من موقع ووردبريس القديم، وسيتوقف مع انتهاء الاشتراك.`)}</p>
        <div style={{ height: 6, background: '#e6ebf1', borderRadius: 4 }} aria-hidden><div style={{ width: `${pct}%`, height: 6, background: '#10254A', borderRadius: 4 }} /></div>
        {why && <p className="xs muted" dir="ltr">{t('Last problem', 'آخر مشكلة')}: {why}</p>}
        {st.remaining > 0 && <div className="btns"><button type="button" className="btn primary sm" disabled={run} onClick={go}>{run ? t('Copying…', 'جارٍ النسخ…') : t('Copy photos', 'نسخ الصور')}</button></div>}
      </article>
    </section>
  );
}

export function LiveIntegrationsPage() {
  const { t, tx } = useLang();
  const { notify } = useAdmin();
  const [data, setData] = useState<Payload | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<Provider | null>(null);
  const [qbKey, setQbKey] = useState(0);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [clear, setClear] = useState<string[]>([]);
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<{ mode: string | null; results: { step: string; ok: boolean; status: number | null; message: string }[] } | null>(null);
  const [probing, setProbing] = useState(false);
  const runTest = async (id: string) => { setProbing(true); setProbe(null); try { setProbe(await api.post(`/staff/integrations/${id}/test`, {})); } catch (e) { notify(e instanceof ApiError ? e.message : t('Test failed', 'فشل الاختبار')); } setProbing(false); };

  const load = useCallback(async () => { try { setData(await api.get<Payload>('/staff/integrations')); setErr(''); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not load'); } }, []);
  useEffect(() => { void load(); }, [load]);

  const start = (p: Provider) => { setProbe(null); setOpen(p); setClear([]); setShow({}); setVals(Object.fromEntries(p.fields.filter(f => !f.secret).map(f => [f.key, f.value ?? '']))); };
  const save = async () => {
    if (!open) return;
    setBusy(true);
    try {
      const out = await api.post<{ integrations: Provider[] }>(`/staff/integrations/${open.id}`, { values: vals, clear });
      setData(d => (d ? { ...d, integrations: out.integrations } : d)); setOpen(null); setQbKey(k => k + 1);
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
      <PhotosCard />
      <AnnouncementsCard />
      {data && GROUPS.map(g => (
        <section key={g.id} className="ig-group">
          <h2 className="ig-h">{t(g.en, g.ar)}</h2>
          <div className="ig-grid">
            {data.integrations.filter(p => p.usedBy === g.id).map(p => (
              <article key={p.id} className="ig">
                <div className="ig-top"><span className="ig-mark" style={{ background: MARK[p.id]?.c ?? '#444' }}>{MARK[p.id]?.m ?? ''}</span><b>{p.name}</b>
                  {p.ready ? <Pill tone="ok">{t('Keys saved', 'المفاتيح محفوظة')}</Pill> : <Pill tone="muted">{t('Not set up', 'غير مُعدّ')}</Pill>}</div>
                <p className="muted small">{tx(p.purpose)}</p>
                {p.id === 'quickbooks' && <QuickBooksPanel refreshKey={qbKey} />}
                {p.id === 'primeflow' && <PrimeFlowPanel refreshKey={qbKey} />}
                <div className="btns"><button type="button" className="btn ghost sm" onClick={() => start(p)}>{p.ready ? t('Configure', 'إعدادات') : t('Add keys', 'إضافة المفاتيح')}</button></div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}
        footer={open && <>{['upayments', 'deema', 'apns', 'applelogin'].includes(open.id) && open.ready && <button type="button" className="btn ghost" disabled={probing} onClick={() => runTest(open.id)}>{probing ? t('Testing…', 'جارٍ الاختبار…') : t('Test connection', 'اختبار الاتصال')}</button>}<button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save', 'حفظ')}</button></>}>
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
            {probe && <div className="info-card" role="status"><div><b>{t('Test result', 'نتيجة الاختبار')}{probe.mode ? ` · ${probe.mode}` : ''}</b>{probe.results.map((r, i) => <p key={i} className="small" dir="ltr" style={{ margin: '4px 0' }}>{r.ok ? '✓' : '✗'} {r.step}: {r.status ?? '-'} {r.message}</p>)}<p className="xs muted">{t('“not found” means the keys were accepted. 401/403 means the key, secret or mode is rejected.', '«not found» تعني أن المفاتيح مقبولة. 401 أو 403 تعني أن المفتاح أو السر أو الوضع مرفوض.')}</p></div></div>}
            {open.id === 'upayments' && <p className="xs muted">{t('The confirmation address is sent with every payment, so there is nothing to set in the UPayments dashboard.', 'عنوان التأكيد يُرسل مع كل عملية دفع، فلا حاجة لضبط شيء في لوحة UPayments.')}</p>}
            {webhook && open.id === 'deema' && <Field label={t('Webhook URL (paste into the Deema merchant dashboard)', 'رابط الويب هوك (يُلصق في لوحة تاجر Deema)')}>
              <div className="inp-wrap"><input className="inp" dir="ltr" readOnly value={webhook} /><button type="button" className="ibtn" aria-label={t('Copy', 'نسخ')} onClick={() => copy(webhook)}><Copy size={15} /></button></div></Field>}
          </div>
        )}
      </Modal>
    </>
  );
}

/** Announcement emails to past customers: progress, a test to the owner's own inbox, start and pause. Nothing goes out until started. */
type Announcement = { slug: string; released: boolean; pending: number; sent: number; failed: number; skipped: number };
function AnnouncementsCard() {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [list, setList] = useState<Announcement[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<Announcement | null>(null);
  const load = useCallback(() => { api.get<{ announcements: Announcement[] }>('/staff/announcements').then(r => setList(r.announcements)).catch(() => setList([])); }, []);
  useEffect(load, [load]);
  if (!list?.length) return null;
  const run = async (a: Announcement, what: 'test' | 'release' | 'pause') => {
    setBusy(`${a.slug}:${what}`);
    try {
      const r = await api.post<{ sentTo?: string; sent?: number; left?: number }>(`/staff/announcements/${a.slug}/${what}`, {});
      notify(what === 'test' ? t(`Test sent to ${r.sentTo}`, `أُرسلت التجربة إلى ${r.sentTo}`) : what === 'release' ? t(`Sending started: ${r.sent ?? 0} sent now, ${r.left ?? 0} waiting`, `بدأ الإرسال: ${r.sent ?? 0} الآن، و${r.left ?? 0} بالانتظار`) : t('Sending paused', 'تم إيقاف الإرسال مؤقتاً'));
    } catch (e) { notify(e instanceof Error ? e.message : 'Something went wrong'); }
    setBusy(null); setAsk(null); load();
  };
  return (
    <section className="ig-group">
      <h2 className="ig-h">{t('Customer announcements', 'إعلانات للعملاء')}</h2>
      <div className="ig-grid">
        {list.map(a => {
          const total = a.pending + a.sent + a.failed + a.skipped;
          return (
            <article key={a.slug} className="ig">
              <div className="ig-top"><span className="ig-mark" style={{ background: '#1A2541' }}><Mail size={16} /></span><b>{a.slug}</b>
                {a.released ? (a.pending ? <Pill tone="info">{t('Sending', 'جارٍ الإرسال')}</Pill> : <Pill tone="ok">{t('Done', 'اكتمل')}</Pill>) : a.sent > 0 ? <Pill tone="warn">{t('Paused', 'متوقف مؤقتاً')}</Pill> : <Pill tone="muted">{t('Not started', 'لم يبدأ')}</Pill>}</div>
              <p className="small num">{t(`${a.sent} sent · ${a.pending} waiting · ${a.skipped} unsubscribed · ${a.failed} failed, of ${total}`, `${a.sent} أُرسل · ${a.pending} بالانتظار · ${a.skipped} ألغى الاشتراك · ${a.failed} فشل، من ${total}`)}</p>
              <p className="xs muted">{t('Sent automatically every morning at 7:00, 50 a day, so order emails always have room. Everyone gets an unsubscribe link.', 'يُرسل تلقائياً كل صباح الساعة 7:00، 50 رسالة يومياً، حتى يبقى مجال لرسائل الطلبات. وكل رسالة فيها رابط إلغاء الاشتراك.')}</p>
              <div className="btns">
                <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => run(a, 'test')}><Send size={15} />{busy === `${a.slug}:test` ? t('Sending…', 'جارٍ الإرسال…') : t('Send a test to me', 'أرسل تجربة لي')}</button>
                {a.released
                  ? <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => run(a, 'pause')}><Pause size={15} />{t('Pause', 'إيقاف مؤقت')}</button>
                  : a.pending > 0 && <button type="button" className="btn primary sm" disabled={!!busy} onClick={() => setAsk(a)}><Mail size={15} />{a.sent > 0 ? t('Resume sending', 'استئناف الإرسال') : t('Start sending', 'ابدأ الإرسال')}</button>}
              </div>
            </article>
          );
        })}
      </div>
      <ConfirmModal open={!!ask} onClose={() => setAsk(null)} tone="primary" busy={!!busy} busyLabel={t('Starting…', 'جارٍ البدء…')} cancelLabel={t('Not yet', 'ليس بعد')}
        title={t('Start sending to customers?', 'بدء الإرسال للعملاء؟')} confirmLabel={t('Start sending', 'ابدأ الإرسال')}
        body={<p>{t(`The email goes to ${ask?.pending ?? 0} customers, starting with today's batch. You can pause at any time; sent emails cannot be taken back.`, `ستصل الرسالة إلى ${ask?.pending ?? 0} عميل، بدءاً بدفعة اليوم. يمكنك الإيقاف في أي وقت، لكن الرسائل المُرسلة لا يمكن استرجاعها.`)}</p>}
        onConfirm={() => { if (ask) void run(ask, 'release'); }} />
    </section>
  );
}
