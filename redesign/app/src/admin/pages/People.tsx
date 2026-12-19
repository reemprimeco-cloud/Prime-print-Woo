import { useState } from 'react';
import { ArrowLeft, Copy, MessageCircle, Plus, Tag } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { findGov } from '../../shared/data';
import { go } from '../../shared/router';
import { A, Card, ConfirmModal, Field, Modal, PageHead, Pill, StagePill, Toggle, useAdmin, waLink } from '../ui';

export function CustomersPage() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { customers, live } = useAdmin();
  const [q, setQ] = useState('');
  const list = customers.filter(c => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.nameAr.includes(q) || c.phone.includes(q) || (c.company ?? '').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.spent - a.spent);
  return (
    <>
      <PageHead title={t('Customers', 'العملاء')} sub={t(`${customers.length} customers · sorted by lifetime spend`, `${customers.length} عميل · مرتبون حسب إجمالي الإنفاق`)} />
      <div className="filters"><input className="inp" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Name, company or phone', 'الاسم أو الشركة أو الجوال')} aria-label={t('Search customers', 'بحث في العملاء')} /></div>
      <Card pad={false}>
        <div className="tscroll">
          <table className="tbl stack">
            <thead><tr><th>{t('Customer', 'العميل')}</th><th>{t('Area', 'المنطقة')}</th><th>{t('Orders', 'الطلبات')}</th><th>{t('Since', 'منذ')}</th><th>WhatsApp</th><th className="end">{t('Spent', 'الإنفاق')}</th></tr></thead>
            <tbody>{list.map(c => (
              <tr key={c.id} className="clickable" onClick={() => go(`customers/${c.id}`)}>
                <td><span className="cell-av"><span className="av sm">{c.name[0]}</span><span><b>{lang === 'ar' ? c.nameAr : c.name}</b>{c.company && <small className="muted block">{c.company}</small>}</span></span></td>
                <td>{[c.addresses[0]?.area, findGov(c.governorate) ? tx(findGov(c.governorate)!.name) : c.governorate].filter(Boolean).join(', ') || '—'}</td>
                <td className="num">{c.orders}</td>
                <td>{date(c.since)}</td>
                <td>{c.whatsapp ? <Pill tone="ok">{t('Opted in', 'موافق')}</Pill> : <Pill tone="muted">{t('No', 'لا')}</Pill>}</td>
                <td className="end num"><b>{money(c.spent)}</b></td>
              </tr>
            ))}</tbody>
          </table>
          {!list.length && <p className="muted center" style={{ padding: 24 }}>{live ? t('No customers yet. They appear here when they place an order.', 'لا يوجد عملاء بعد. يظهرون هنا عند أول طلب.') : t('No customers match.', 'لا يوجد عملاء مطابقون.')}</p>}
        </div>
      </Card>
    </>
  );
}

export function CustomerProfile({ id }: { id: number }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { orders, customers, live, can, eraseCustomer, notify } = useAdmin();
  const [askErase, setAskErase] = useState(false), [eraseBusy, setEraseBusy] = useState(false);
  const c = customers.find(x => x.id === id) ?? customers[0];
  if (!c) return <><button type="button" className="back" onClick={() => go('customers')}><ArrowLeft size={16} className="flip" />{t('Customers', 'العملاء')}</button><p className="muted">{t('Customer not found.', 'لم يُعثر على العميل.')}</p></>;
  const mine = orders.filter(o => o.customerId === c.id);
  return (
    <>
      <button type="button" className="back" onClick={() => go('customers')}><ArrowLeft size={16} className="flip" />{t('Customers', 'العملاء')}</button>
      <div className="profile-h">
        <span className="av lg">{c.name[0]}</span>
        <div><h1>{lang === 'ar' ? c.nameAr : c.name}</h1><p className="muted">{c.company ? `${c.company} · ` : ''}{t('Customer since', 'عميل منذ')} {date(c.since)}</p></div>
        <a className="btn wa" href={waLink(c.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>
        {live && can('customers') && c.email && <button type="button" className="btn danger-ghost" onClick={() => setAskErase(true)}>{t('Delete customer data', 'حذف بيانات العميل')}</button>}
      </div>
      <ConfirmModal open={askErase} onClose={() => setAskErase(false)} busy={eraseBusy} busyLabel={t('Deleting…', 'جارٍ الحذف…')} title={t('Delete this customer’s data?', 'حذف بيانات هذا العميل؟')} confirmLabel={t('Delete data', 'حذف البيانات')}
        body={<p>{c.name} <span dir="ltr">({c.email})</span>. {t('Their name, phone, email, address and uploaded files are erased and their account is closed. Their orders stay for accounting, without any personal details. This cannot be undone. Not possible while they have an open order.', 'يُمسح اسمه وهاتفه وبريده وعنوانه وملفاته ويُغلق حسابه. تبقى طلباته لأغراض المحاسبة دون أي بيانات شخصية. لا يمكن التراجع. غير ممكن أثناء وجود طلب مفتوح.')}</p>}
        onConfirm={async () => { setEraseBusy(true); const ok = await eraseCustomer(c.email); setEraseBusy(false); if (ok) { setAskErase(false); notify(t('Customer data deleted.', 'تم حذف بيانات العميل.')); go('customers'); } }} />
      <div className="kpis three">
        <div className="kpi static"><span className="kpi-l">{t('Lifetime spend', 'إجمالي الإنفاق')}</span><b className="kpi-v num">{money(c.spent)}</b></div>
        <div className="kpi static"><span className="kpi-l">{t('Orders', 'الطلبات')}</span><b className="kpi-v num">{c.orders}</b></div>
        <div className="kpi static"><span className="kpi-l">{t('Average order', 'متوسط الطلب')}</span><b className="kpi-v num">{money(c.spent / c.orders)}</b></div>
      </div>
      <div className="g-2-1 start">
        <Card title={t('Order history', 'سجل الطلبات')} pad={false}>
          <ul className="rows">{mine.length ? mine.map(o => (
            <li key={o.id}><A to={`orders/${o.id}`} className="row-main"><b className="num">{o.number}</b><span className="muted small">{date(o.created)} · {o.items.map(i => tx(i.name)).join(', ')}</span></A><StagePill s={o.stage} /><b className="num">{money(o.total)}</b></li>
          )) : <li className="muted small">{t('Older orders are in the archive.', 'الطلبات الأقدم في الأرشيف.')}</li>}</ul>
        </Card>
        <div className="stack-g">
          <Card title={t('Contact', 'التواصل')}>
            <ul className="kv"><li><span dir="ltr" className="num">{c.phone}</span></li><li><span dir="ltr">{c.email}</span></li><li>{c.whatsapp ? t('WhatsApp updates: opted in at checkout', 'تحديثات واتساب: وافق عند الدفع') : t('WhatsApp updates: not opted in', 'تحديثات واتساب: لم يوافق')}</li></ul>
          </Card>
          <Card title={t('Saved addresses', 'العناوين المحفوظة')}>
            {c.addresses.map(a => <div key={a.id} className="addr-mini"><b>{a.label}</b>{a.isDefault && <Pill tone="info">{t('Default', 'افتراضي')}</Pill>}<p className="muted small">{findGov(a.governorate) ? tx(findGov(a.governorate)!.name) : a.governorate} · {a.area} · {t('Block', 'قطعة')} {a.block} · {t('St', 'شارع')} {a.street} · {t('House', 'منزل')} {a.house}</p></div>)}
          </Card>
        </div>
      </div>
    </>
  );
}

type Coupon = { code: string; type: 'percent' | 'fixed' | 'delivery'; value: number; min: number; uses: number; limit: number; ends: string; active: boolean };
export function OffersPage() {
  const { t } = useLang();
  const money = useMoney();
  const date = useDate();
  const { notify } = useAdmin();
  const [list, setList] = useState<Coupon[]>([
    { code: 'PRIME10', type: 'percent', value: 10, min: 0, uses: 84, limit: 500, ends: '2026-12-31', active: true },
    { code: 'WELCOME5', type: 'percent', value: 5, min: 10, uses: 212, limit: 0, ends: '2027-06-30', active: true },
    { code: 'FREEDEL', type: 'delivery', value: 0, min: 25, uses: 41, limit: 200, ends: '2026-12-20', active: true },
    { code: 'RAMADAN3', type: 'fixed', value: 3, min: 20, uses: 300, limit: 300, ends: '2026-03-30', active: false },
  ]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Coupon>({ code: '', type: 'percent', value: 10, min: 0, uses: 0, limit: 100, ends: '2027-01-31', active: true });
  const label = (c: Coupon) => c.type === 'percent' ? `${c.value}%` : c.type === 'fixed' ? money(c.value) : t('Free delivery', 'توصيل مجاني');
  return (
    <>
      <PageHead title={t('Offers & coupons', 'العروض والكوبونات')} sub={t('Codes customers type at checkout.', 'أكواد يكتبها العميل عند الدفع.')} actions={<button type="button" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} />{t('New coupon', 'كوبون جديد')}</button>} />
      <div className="coupons">
        {list.map((c, i) => (
          <div key={c.code} className={`coupon ${c.active ? '' : 'off'}`}>
            <div className="cp-top"><span className="cp-code"><Tag size={15} />{c.code}</span><button type="button" className="ibtn" aria-label={t('Copy code', 'نسخ الكود')} onClick={() => notify(t('Copied', 'تم النسخ'))}><Copy size={15} /></button></div>
            <b className="cp-val num">{label(c)}</b>
            <small className="muted">{c.min ? t(`On orders over ${money(c.min)}`, `للطلبات فوق ${money(c.min)}`) : t('Any order', 'أي طلب')} · {t('ends', 'ينتهي')} {date(c.ends)}</small>
            <div className="cp-bar"><i style={{ width: c.limit ? `${Math.min(100, (c.uses / c.limit) * 100)}%` : '30%' }} /></div>
            <small className="muted num">{c.uses}{c.limit ? ` / ${c.limit}` : ''} {t('used', 'استخدام')}</small>
            <Toggle checked={c.active} onChange={v => setList(l => l.map((x, k) => (k === i ? { ...x, active: v } : x)))} label={c.active ? t('Active', 'فعّال') : t('Paused', 'متوقف')} />
          </div>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title={t('New coupon', 'كوبون جديد')}
        footer={<><button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('Cancel', 'إلغاء')}</button><button type="button" className="btn primary" disabled={f.code.length < 3} onClick={() => { setList(l => [{ ...f, code: f.code.toUpperCase() }, ...l]); setOpen(false); notify(t('Coupon created', 'تم إنشاء الكوبون')); }}>{t('Create', 'إنشاء')}</button></>}>
        <div className="form">
          <Field label={t('Code', 'الكود')}><input className="inp" dir="ltr" value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="EID15" /></Field>
          <Field label={t('Type', 'النوع')}><select className="inp" value={f.type} onChange={e => setF({ ...f, type: e.target.value as Coupon['type'] })}><option value="percent">{t('Percent off', 'نسبة خصم')}</option><option value="fixed">{t('Fixed KWD off', 'مبلغ ثابت')}</option><option value="delivery">{t('Free delivery', 'توصيل مجاني')}</option></select></Field>
          {f.type !== 'delivery' && <Field label={f.type === 'percent' ? '%' : t('KWD', 'د.ك')}><input className="inp num" type="number" value={f.value} onChange={e => setF({ ...f, value: +e.target.value })} /></Field>}
          <Field label={t('Minimum order (KWD)', 'الحد الأدنى للطلب (د.ك)')}><input className="inp num" type="number" value={f.min} onChange={e => setF({ ...f, min: +e.target.value })} /></Field>
          <Field label={t('Usage limit (0 = unlimited)', 'حد الاستخدام (0 = بلا حد)')}><input className="inp num" type="number" value={f.limit} onChange={e => setF({ ...f, limit: +e.target.value })} /></Field>
          <Field label={t('Ends', 'ينتهي')}><input className="inp" type="date" value={f.ends} onChange={e => setF({ ...f, ends: e.target.value })} /></Field>
        </div>
      </Modal>
    </>
  );
}
