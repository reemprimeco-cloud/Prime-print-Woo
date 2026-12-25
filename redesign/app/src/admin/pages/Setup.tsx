import NumberInput from '../../shared/NumberInput';
import { useState } from 'react';
import { Check, Copy, Eye, EyeOff, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { GLOSSARY } from '../../shared/glossary';
import { governorates } from '../../shared/data';
import { go } from '../../shared/router';
import { Card, Field, Modal, PageHead, Pill, Toggle, useAdmin } from '../ui';

/* ============================== INTEGRATIONS ============================== */
type Integ = { id: string; name: string; mark: string; color: string; group: string; status: 'on' | 'off' | 'warn'; desc: { en: string; ar: string }; fields: { k: string; l: string; secret?: boolean; v: string }[]; note?: { en: string; ar: string } };
const INTEGS: Integ[] = [
  { id: 'upay', name: 'UPayments', mark: 'U', color: '#1A73E8', group: 'pay', status: 'on', desc: { en: 'KNET, Visa, Mastercard and Apple Pay. Refunds from the order page.', ar: 'كي نت وفيزا وماستركارد وApple Pay، والاسترداد من صفحة الطلب.' }, fields: [{ k: 'merchant', l: 'Merchant ID', v: 'PRIME-KW-0192' }, { k: 'key', l: 'API key', secret: true, v: 'up_live_••••••••3f9a' }] },
  { id: 'deema', name: 'Deema', mark: 'D', color: '#D9576A', group: 'pay', status: 'on', desc: { en: 'Pay in 4. Instalment widget on product, cart and checkout.', ar: 'الدفع على 4 دفعات، مع عرض الأقساط في المنتج والسلة والدفع.' }, fields: [{ k: 'key', l: 'API key', secret: true, v: 'dm_live_••••••••a21c' }, { k: 'min', l: 'Minimum order (KWD)', v: '10.000' }] },
  { id: 'myf', name: 'MyFatoorah', mark: 'M', color: '#2E7D32', group: 'pay', status: 'off', desc: { en: 'Previous gateway. Kept off; switch on as a backup.', ar: 'البوابة السابقة، متوقفة ويمكن تشغيلها كبديل احتياطي.' }, fields: [{ k: 'key', l: 'API key', secret: true, v: '' }] },
  { id: 'qb', name: 'QuickBooks', mark: 'Q', color: '#2CA01C', group: 'acc', status: 'warn', desc: { en: 'Each paid order becomes a sales receipt in QuickBooks Online.', ar: 'كل طلب مدفوع يتحول إلى إيصال بيع في QuickBooks Online.' }, fields: [{ k: 'company', l: 'Company', v: 'Prime Printing Co.' }, { k: 'acct', l: 'Deposit account', v: 'UPayments clearing' }], note: { en: 'Open Integrations to connect and see the real sync status', ar: 'افتحي الربط لإتمام الاتصال ومشاهدة حالة المزامنة الفعلية' } },
  { id: 'wa', name: 'WhatsApp (Twilio)', mark: 'W', color: '#25D366', group: 'msg', status: 'on', desc: { en: 'Proof links, approvals and delivery updates for customers who opted in.', ar: 'روابط البروفة والموافقات وتحديثات التوصيل للعملاء الموافقين.' }, fields: [{ k: 'sid', l: 'Account SID', secret: true, v: 'AC••••••••91' }, { k: 'from', l: 'Sender', v: '+965 6506 8000' }] },
  { id: 'mail', name: 'Email', mark: '@', color: '#10254A', group: 'msg', status: 'on', desc: { en: 'Order, proof and invoice emails in the customer’s language.', ar: 'رسائل الطلب والبروفة والفاتورة بلغة العميل.' }, fields: [{ k: 'from', l: 'From address', v: 'orders@example.com' }] },
  { id: 'push', name: 'iOS app notifications', mark: '', color: '#000', group: 'msg', status: 'warn', desc: { en: 'Push for proof ready and out for delivery. Needs the App Store build.', ar: 'إشعارات جاهزية البروفة وخروج الطلب. تحتاج نسخة App Store.' }, fields: [{ k: 'key', l: 'APNs key ID', v: '' }], note: { en: 'Waiting for the App Store build', ar: 'بانتظار نسخة App Store' } },
  { id: 'designer', name: 'Prime Designer', mark: 'P', color: '#7CA5C4', group: 'prod', status: 'on', desc: { en: 'Online designer; saves designs to cart lines.', ar: 'المصمّم الأونلاين، ويحفظ التصاميم مع منتجات السلة.' }, fields: [{ k: 'url', l: 'Editor URL', v: '/designer/' }] },
  { id: 'render', name: 'Print file renderer', mark: 'R', color: '#5B6B82', group: 'prod', status: 'on', desc: { en: 'Turns designs into CMYK print PDFs with dielines.', ar: 'يحوّل التصاميم إلى ملفات PDF للطباعة بألوان CMYK مع خط القص.' }, fields: [{ k: 'url', l: 'Service URL', secret: true, v: 'https://••••••.ts.net' }], note: { en: 'Online · 212 ms', ar: 'متصل · 212 مللي ثانية' } },
  { id: 'meta', name: 'Meta Pixel', mark: 'f', color: '#1877F2', group: 'mkt', status: 'on', desc: { en: 'Purchase and add-to-cart events. Off inside the iOS app.', ar: 'أحداث الشراء والإضافة للسلة، ومتوقف داخل تطبيق iOS.' }, fields: [{ k: 'id', l: 'Pixel ID', v: '1234••••' }] },
  { id: 'pin', name: 'Pinterest tag', mark: 'P', color: '#E60023', group: 'mkt', status: 'on', desc: { en: 'Conversion tracking. Off inside the iOS app.', ar: 'تتبّع التحويلات، ومتوقف داخل تطبيق iOS.' }, fields: [{ k: 'id', l: 'Tag ID', v: '2612••••' }] },
  { id: 'ga', name: 'Google Analytics', mark: 'G', color: '#F9AB00', group: 'mkt', status: 'off', desc: { en: 'Traffic and funnel reports.', ar: 'تقارير الزيارات ومسار الشراء.' }, fields: [{ k: 'id', l: 'Measurement ID', v: '' }] },
];
const GROUPS: { id: string; en: string; ar: string }[] = [
  { id: 'pay', en: 'Payment gateways', ar: 'بوابات الدفع' }, { id: 'acc', en: 'Accounting', ar: 'المحاسبة' },
  { id: 'msg', en: 'Messages and notifications', ar: 'الرسائل والإشعارات' }, { id: 'prod', en: 'Production', ar: 'الإنتاج' }, { id: 'mkt', en: 'Marketing and tracking', ar: 'التسويق والتتبّع' },
];

export function IntegrationsPage() {
  const { t, tx } = useLang();
  const { notify } = useAdmin();
  const [list, setList] = useState(INTEGS);
  const [open, setOpen] = useState<Integ | null>(null);
  const [show, setShow] = useState<Record<string, boolean>>({});
  const [testing, setTesting] = useState(false);
  const [mode, setMode] = useState<'live' | 'test'>('live');
  const status = (s: Integ['status']) => s === 'on' ? <Pill tone="ok">{t('Connected', 'متصل')}</Pill> : s === 'warn' ? <Pill tone="warn">{t('Needs setup', 'يحتاج إعداد')}</Pill> : <Pill tone="muted">{t('Off', 'متوقف')}</Pill>;
  return (
    <>
      <PageHead title={t('Integrations', 'الربط')} sub={t('Everything Prime connects to, in one place. Keys are stored encrypted on the server and never shown in full.', 'كل ما ترتبط به برايم في مكان واحد. المفاتيح محفوظة مشفّرة على الخادم ولا تظهر كاملة.')} />
      {GROUPS.map(g => (
        <section key={g.id} className="ig-group">
          <h2 className="ig-h">{t(g.en, g.ar)}</h2>
          <div className="ig-grid">
            {list.filter(i => i.group === g.id).map(i => (
              <article key={i.id} className="ig">
                <div className="ig-top"><span className="ig-mark" style={{ background: i.color }}>{i.mark || ''}</span><b>{i.name}</b>{status(i.status)}</div>
                <p className="muted small">{tx(i.desc)}</p>
                {i.note && <p className="xs muted">{tx(i.note)}</p>}
                <div className="btns">
                  <button type="button" className="btn ghost sm" onClick={() => setOpen(i)}>{i.status === 'off' ? t('Connect', 'ربط') : t('Configure', 'إعدادات')}</button>
                  {i.status !== 'off' && <button type="button" className="btn ghost sm" onClick={() => notify(t(`${i.name}: connection OK`, `${i.name}: الاتصال يعمل`))}>{t('Test', 'اختبار')}</button>}
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''}
        footer={open && <>
          {open.status !== 'off' && <button type="button" className="btn danger-ghost" onClick={() => { setList(l => l.map(x => (x.id === open.id ? { ...x, status: 'off' } : x))); setOpen(null); notify(t('Disconnected', 'تم فصل الربط')); }}>{t('Disconnect', 'فصل')}</button>}
          <button type="button" className="btn ghost" disabled={testing} onClick={() => { setTesting(true); window.setTimeout(() => { setTesting(false); notify(t('Connection OK', 'الاتصال يعمل')); }, 900); }}>{testing ? <RefreshCw size={15} className="spin" /> : <Check size={15} />}{t('Test connection', 'اختبار الاتصال')}</button>
          <button type="button" className="btn primary" onClick={() => { setList(l => l.map(x => (x.id === open.id ? { ...x, status: 'on' } : x))); setOpen(null); notify(t('Saved', 'تم الحفظ')); }}>{t('Save', 'حفظ')}</button>
        </>}>
        {open && (
          <div className="form one">
            <p className="muted small">{tx(open.desc)}</p>
            {open.group === 'pay' && <div className="seg-sm"><button type="button" className={mode === 'live' ? 'on' : ''} onClick={() => setMode('live')}>{t('Live', 'مباشر')}</button><button type="button" className={mode === 'test' ? 'on' : ''} onClick={() => setMode('test')}>{t('Test mode', 'وضع الاختبار')}</button></div>}
            {open.fields.map(f => (
              <Field key={f.k} label={f.l}>
                <div className="inp-wrap"><input className="inp" dir="ltr" type={f.secret && !show[f.k] ? 'password' : 'text'} defaultValue={f.v} placeholder={f.secret ? '••••••••' : ''} />
                  {f.secret && <button type="button" className="ibtn" onClick={() => setShow(s => ({ ...s, [f.k]: !s[f.k] }))} aria-label={t('Show or hide', 'إظهار أو إخفاء')}>{show[f.k] ? <EyeOff size={15} /> : <Eye size={15} />}</button>}</div>
              </Field>
            ))}
            {['upay', 'deema', 'wa'].includes(open.id) && <Field label={t('Webhook URL (paste into the provider dashboard)', 'رابط الويب هوك (يُلصق في لوحة المزوّد)')}><div className="inp-wrap"><input className="inp" dir="ltr" readOnly value={`https://primekw.net/wp-json/prime/v1/webhooks/${open.id}`} /><button type="button" className="ibtn" aria-label={t('Copy', 'نسخ')} onClick={() => notify(t('Copied', 'تم النسخ'))}><Copy size={15} /></button></div></Field>}
          </div>
        )}
      </Modal>
    </>
  );
}

/* ============================== SETTINGS ============================== */
const TABS = [
  { id: 'general', en: 'General', ar: 'عام' }, { id: 'products', en: 'Products', ar: 'المنتجات' }, { id: 'shipping', en: 'Shipping', ar: 'الشحن' },
  { id: 'payments', en: 'Payments', ar: 'المدفوعات' }, { id: 'checkout', en: 'Checkout & accounts', ar: 'الدفع والحسابات' }, { id: 'notifications', en: 'Emails & notifications', ar: 'الإيميلات والإشعارات' },
  { id: 'staff', en: 'Staff & roles', ar: 'الموظفون والصلاحيات' }, { id: 'languages', en: 'Languages', ar: 'اللغات' },
];

export function SettingsPage({ tab = 'general' }: { tab?: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { notify } = useAdmin();
  const [s, setS] = useState({ guest: true, remember: true, waDefault: true, company: true, cancel: true, proofReq: false, deemaP: true, deemaC: true, deemaK: true, autoAr: true, freeOver: 30, pickup: true });
  const set = (k: keyof typeof s, v: boolean | number) => setS(x => ({ ...x, [k]: v }));
  const [fees, setFees] = useState<Record<string, number>>(Object.fromEntries(governorates.map((g, i) => [g.id, [2, 2, 2.5, 2.5, 3, 3.5][i]])));
  const [gloss, setGloss] = useState(Object.entries(GLOSSARY).slice(0, 14));
  const [term, setTerm] = useState({ en: '', ar: '' });
  const save = () => notify(t('Settings saved', 'تم حفظ الإعدادات'));
  const staff = [
    { n: 'Reem', r: 'Owner', e: 'owner@example.com' }, { n: 'Ahmad', r: 'Employee', e: 'employee@example.com' },
    { n: 'Fatima', r: 'Customer service', e: 'cs@example.com' }, { n: 'Accountant', r: 'Accounts (read only)', e: 'accounts@example.com' },
  ];
  const perms = [t('View and check orders', 'عرض الطلبات ومراجعتها'), t('Update stage, upload proof, finalize', 'تحديث المرحلة ورفع البروفة وإنهاء الطلب'), t('Add, edit or delete products', 'إضافة المنتجات أو تعديلها أو حذفها'), t('Cancel and refund', 'الإلغاء والاسترداد'), t('Customers, coupons', 'العملاء والكوبونات'), t('Revenue and reports', 'الإيرادات والتقارير'), t('Settings and integrations', 'الإعدادات والربط')];
  const matrix: Record<string, boolean[]> = { Owner: [true, true, true, true, true, true, true], Employee: [true, true, false, false, false, false, false], 'Customer service': [true, true, false, true, true, false, false], 'Accounts (read only)': [true, false, false, false, false, true, false] };

  return (
    <>
      <PageHead title={t('Settings', 'الإعدادات')} actions={<button type="button" className="btn primary" onClick={save}>{t('Save changes', 'حفظ التغييرات')}</button>} />
      <div className="settings">
        <nav className="set-nav" aria-label={t('Settings sections', 'أقسام الإعدادات')}>
          {TABS.map(x => <button key={x.id} type="button" className={tab === x.id ? 'on' : ''} onClick={() => go(`settings/${x.id}`)}>{t(x.en, x.ar)}</button>)}
        </nav>
        <div className="stack-g">
          {tab === 'general' && <Card title={t('Store', 'المتجر')}><div className="form">
            <Field label={t('Store name', 'اسم المتجر')}><input className="inp" defaultValue="Prime Printing Co." /></Field>
            <Field label={t('Country', 'الدولة')}><input className="inp" value={t('Kuwait', 'الكويت')} readOnly /></Field>
            <Field label={t('Currency', 'العملة')} hint={t('Always 3 decimals', 'دائماً 3 خانات عشرية')}><input className="inp" value={t('Kuwaiti dinar (KWD)', 'دينار كويتي (د.ك)')} readOnly /></Field>
            <Field label={t('Time zone', 'المنطقة الزمنية')}><input className="inp" value="Asia/Kuwait (UTC+3)" readOnly dir="ltr" /></Field>
            <Field label={t('Phone', 'الهاتف')}><input className="inp" dir="ltr" defaultValue="+965 6506 8000" /></Field>
            <Field label={t('Working days', 'أيام العمل')}><input className="inp" defaultValue={t('Saturday to Thursday', 'السبت إلى الخميس')} /></Field>
          </div></Card>}

          {tab === 'products' && <Card title={t('Products and artwork', 'المنتجات والملفات')}>
            <Toggle checked={s.proofReq} onChange={v => set('proofReq', v)} label={t('Send a proof on every order', 'إرسال بروفة لكل طلب')} sub={t('Off by default. Proof and customer approval are optional: turn them on per product, or ask for one on a single order when needed.', 'متوقفة افتراضياً. البروفة وموافقة العميل اختياريتان: فعّلهما لمنتج محدد، أو اطلبهما لطلب واحد عند الحاجة.')} />
            <div className="form">
              <Field label={t('Accepted artwork files', 'صيغ الملفات المقبولة')}><input className="inp" dir="ltr" defaultValue="pdf, ai, eps, tiff, png, jpg" /></Field>
              <Field label={t('Max upload size (MB)', 'أقصى حجم للرفع (ميغابايت)')}><NumberInput className="inp num" defaultValue={200} /></Field>
              <Field label={t('Default turnaround (days)', 'مدة التجهيز الافتراضية (أيام)')}><NumberInput className="inp num" defaultValue={2} /></Field>
            </div>
          </Card>}

          {tab === 'shipping' && <Card title={t('Delivery zones and fees', 'مناطق التوصيل والرسوم')} pad={false}>
            <div className="tscroll"><table className="tbl"><thead><tr><th>{t('Governorate', 'المحافظة')}</th><th>{t('Areas', 'المناطق')}</th><th className="end">{t('Fee', 'الرسوم')}</th></tr></thead>
              <tbody>{governorates.map(g => <tr key={g.id}><td><b>{tx(g.name)}</b></td><td className="small muted">{g.areas.length} {t('areas', 'مناطق')}</td><td className="end"><NumberInput className="inp num sm" step={0.5} value={fees[g.id]} onChange={e => setFees(f => ({ ...f, [g.id]: +e.target.value }))} aria-label={`${g.name.en} fee`} /> <span className="muted small">{t('KWD', 'د.ك')}</span></td></tr>)}</tbody></table></div>
            <div className="card-b">
              <div className="form"><Field label={t('Free delivery over (KWD)', 'توصيل مجاني للطلبات فوق (د.ك)')}><NumberInput className="inp num" value={s.freeOver} onChange={e => set('freeOver', +e.target.value)} /></Field></div>
              <Toggle checked={s.pickup} onChange={v => set('pickup', v)} label={t('Allow pick up from the shop', 'السماح بالاستلام من المحل')} />
              <p className="muted small">{t('Currently', 'حالياً')}: {money(fees.hawalli)} {t('to Hawalli, free over', 'لحولي، ومجاني فوق')} {money(s.freeOver)}</p>
            </div>
          </Card>}

          {tab === 'payments' && <>
            <Card title={t('Payment methods at checkout', 'طرق الدفع في صفحة الدفع')}>
              <p className="muted small">{t('Shown as two full-width rows, in this order. Connect or rotate keys in Integrations.', 'تظهر كصفّين بعرض كامل بهذا الترتيب. الربط وتغيير المفاتيح من قسم الربط.')}</p>
              <ol className="order-list"><li><b>UPayments</b> <span className="muted small">KNET · Visa · Mastercard · Apple Pay</span><Pill tone="ok">{t('On', 'مفعّل')}</Pill></li><li><b>Deema</b> <span className="muted small">{t('Pay in 4', '4 دفعات')}</span><Pill tone="ok">{t('On', 'مفعّل')}</Pill></li></ol>
              <button type="button" className="btn ghost sm" onClick={() => go('integrations')}>{t('Open Integrations', 'فتح الربط')}</button>
            </Card>
            <Card title={t('Deema instalment widget', 'عرض أقساط ديما')}>
              <Toggle checked={s.deemaP} onChange={v => set('deemaP', v)} label={t('Product page', 'صفحة المنتج')} />
              <Toggle checked={s.deemaC} onChange={v => set('deemaC', v)} label={t('Cart', 'السلة')} />
              <Toggle checked={s.deemaK} onChange={v => set('deemaK', v)} label={t('Checkout', 'صفحة الدفع')} />
            </Card>
          </>}

          {tab === 'checkout' && <Card title={t('Checkout and customer accounts', 'الدفع وحسابات العملاء')}>
            <Toggle checked={s.guest} onChange={v => set('guest', v)} label={t('Allow guest checkout', 'السماح بالشراء دون حساب')} />
            <Toggle checked={s.remember} onChange={v => set('remember', v)} label={t('“Remember my address” at checkout', '«احفظ عنواني» في صفحة الدفع')} />
            <Toggle checked={s.company} onChange={v => set('company', v)} label={t('Offer a company invoice', 'إتاحة فاتورة باسم شركة')} />
            <Toggle checked={s.waDefault} onChange={v => set('waDefault', v)} label={t('WhatsApp consent box ticked by default', 'خانة الموافقة على واتساب مفعّلة افتراضياً')} sub={t('Customers can untick it', 'يمكن للعميل إلغاؤها')} />
            <Toggle checked={s.cancel} onChange={v => set('cancel', v)} label={t('Customers can cancel pending orders', 'يمكن للعميل إلغاء الطلبات المعلّقة')} sub={t('Until artwork check starts', 'حتى بدء مراجعة الملف')} />
            <p className="muted small">{t('Sign-in: email (password or emailed code) and Sign in with Apple.', 'تسجيل الدخول: بالإيميل (كلمة مرور أو رمز على الإيميل) وتسجيل الدخول بـ Apple.')}</p>
          </Card>}

          {tab === 'notifications' && <Card title={t('Who gets told what', 'الإشعارات حسب الحدث')} pad={false}>
            <div className="tscroll"><table className="tbl"><thead><tr><th>{t('Event', 'الحدث')}</th><th>{t('Email', 'إيميل')}</th><th>WhatsApp</th><th>{t('App push', 'إشعار التطبيق')}</th></tr></thead>
              <tbody>{[[t('Order received', 'استلام الطلب'), 1, 1, 1], [t('Proof ready', 'البروفة جاهزة'), 1, 1, 1], [t('In production', 'قيد الطباعة'), 0, 1, 1], [t('Ready for pick up', 'جاهز للاستلام'), 1, 1, 1], [t('Out for delivery', 'خرج للتوصيل'), 0, 1, 1], [t('Delivered', 'تم التوصيل'), 1, 0, 1], [t('New order (staff)', 'طلب جديد (للموظفين)'), 1, 1, 0]].map(([l, ...v]) => <tr key={String(l)}><td>{l}</td>{v.map((x, i) => <td key={i}><input type="checkbox" defaultChecked={!!x} aria-label={`${l} ${i}`} /></td>)}</tr>)}</tbody></table></div>
          </Card>}

          {tab === 'staff' && <>
            <Card title={t('Staff', 'الموظفون')} action={<button type="button" className="btn ghost sm" onClick={() => notify(t('Invite sent', 'تم إرسال الدعوة'))}><Plus size={14} />{t('Invite', 'دعوة')}</button>} pad={false}>
              <ul className="rows">{staff.map(p => <li key={p.e}><span className="av sm">{p.n[0]}</span><span className="row-main"><b>{p.n}</b><span className="muted small" dir="ltr">{p.e}</span></span><Pill tone="info">{p.r}</Pill></li>)}</ul>
            </Card>
            <Card title={t('Roles', 'الصلاحيات')} pad={false}>
              <div className="tscroll"><table className="tbl perm"><thead><tr><th />{Object.keys(matrix).map(r => <th key={r}>{r}</th>)}</tr></thead>
                <tbody>{perms.map((p, i) => <tr key={p}><td>{p}</td>{Object.values(matrix).map((v, k) => <td key={k}><input type="checkbox" defaultChecked={v[i]} disabled={k <= 1} aria-label={`${p}`} /></td>)}</tr>)}</tbody></table></div>
            </Card>
          </>}

          {tab === 'languages' && <>
            <Card title={t('Languages', 'اللغات')}>
              <div className="form"><Field label={t('Default storefront language', 'لغة المتجر الافتراضية')}><select className="inp"><option>English</option><option>العربية</option></select></Field></div>
              <Toggle checked={s.autoAr} onChange={v => set('autoAr', v)} label={t('Translate new products to Arabic automatically', 'ترجمة المنتجات الجديدة للعربية تلقائياً')} sub={t('You write in English once; Arabic is generated on save using the glossary below.', 'تكتبين بالإنجليزي مرة واحدة، ويُولَّد العربي عند الحفظ باستخدام المسرد أدناه.')} />
            </Card>
            <Card title={t('Print glossary', 'مسرد مصطلحات الطباعة')} action={<span className="muted small num">{Object.keys(GLOSSARY).length} {t('terms', 'مصطلح')}</span>} pad={false}>
              <form className="gl-add" onSubmit={e => { e.preventDefault(); if (term.en && term.ar) { setGloss(g => [[term.en, term.ar], ...g]); setTerm({ en: '', ar: '' }); notify(t('Term added. Products using it update automatically.', 'أُضيف المصطلح، وتتحدّث المنتجات التي تستخدمه تلقائياً.')); } }}>
                <input className="inp" dir="ltr" placeholder="English" value={term.en} onChange={e => setTerm({ ...term, en: e.target.value })} aria-label="English" />
                <input className="inp" dir="rtl" placeholder="العربية" value={term.ar} onChange={e => setTerm({ ...term, ar: e.target.value })} aria-label="Arabic" />
                <button type="submit" className="btn primary sm"><Plus size={14} />{t('Add', 'إضافة')}</button>
              </form>
              <div className="tscroll"><table className="tbl compact"><thead><tr><th>English</th><th>العربية</th><th /></tr></thead>
                <tbody>{gloss.map(([en, ar]) => <tr key={en}><td dir="ltr">{en}</td><td dir="rtl">{ar}</td><td><button type="button" className="ibtn" aria-label={t('Delete term', 'حذف المصطلح')} onClick={() => setGloss(g => g.filter(x => x[0] !== en))}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>
            </Card>
          </>}
        </div>
      </div>
    </>
  );
}
