import NumberInput from '../../shared/NumberInput';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Copy, MessageCircle, Plus, Tag } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { findGov } from '../../shared/data';
import { go } from '../../shared/router';
import CouponTargets, { scopeSummary, type Scope, type Targets } from '../CouponTargets';
import { api } from '../../shared/api';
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
  const c = customers.find(x => x.id === id) ?? (live ? undefined : customers[0]);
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

type Coupon = { id: number; code: string; kind: 'percent' | 'fixed'; amount: number; minSubtotal: number | null; maxUses: number | null; perCustomer: number | null; endsAt: string | null; active: boolean; used: number; scope: Scope; productIds: number[]; categoryIds: number[] };
type Draft = { id?: number; code: string; kind: 'percent' | 'fixed'; amount: number; minSubtotal: number; maxUses: number; perCustomer: number; endsAt: string; active: boolean; scope: Scope; productIds: number[]; categoryIds: number[] };
const blank: Draft = { code: '', kind: 'percent', amount: 10, minSubtotal: 0, maxUses: 0, perCustomer: 1, endsAt: '', active: true, scope: 'all', productIds: [], categoryIds: [] };

/** Real discount codes: what is saved here is exactly what checkout accepts. */
export function OffersPage() {
  const { t, tx } = useLang();
  const money = useMoney();
  const date = useDate();
  const { notify, live } = useAdmin();
  const [list, setList] = useState<Coupon[] | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [f, setF] = useState<Draft>(blank);
  const [askDel, setAskDel] = useState<Coupon | null>(null);
  const load = useCallback(() => { if (!live) { setList([]); return; } api.get<{ coupons: Coupon[]; targets: Targets }>('/staff/coupons').then(r => { setList(r.coupons); setTargets(r.targets); }).catch(e => { setList([]); notify(e instanceof Error ? e.message : 'Could not load'); }); }, [live, notify]);
  useEffect(load, [load]);

  const body = (d: Draft) => ({ code: d.code, kind: d.kind, amount: d.amount, minSubtotal: d.minSubtotal || null, maxUses: d.maxUses || null, perCustomer: d.perCustomer || null, endsAt: d.endsAt || null, active: d.active, scope: d.scope, productIds: d.scope === 'all' ? [] : d.productIds, categoryIds: d.scope === 'all' ? [] : d.categoryIds });
  const draftOf = (c: Coupon): Draft => ({ id: c.id, code: c.code, kind: c.kind, amount: c.amount, minSubtotal: c.minSubtotal ?? 0, maxUses: c.maxUses ?? 0, perCustomer: c.perCustomer ?? 0, endsAt: c.endsAt ?? '', active: c.active, scope: c.scope ?? 'all', productIds: c.productIds ?? [], categoryIds: c.categoryIds ?? [] });
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = f.id ? await api.post<{ coupons: Coupon[] }>(`/staff/coupons/${f.id}`, body(f)) : await api.post<{ coupons: Coupon[] }>('/staff/coupons', body(f));
      setList(r.coupons); setOpen(false); notify(f.id ? t('Code saved', 'تم حفظ الكود') : t(`${f.code} is live at checkout`, `الكود ${f.code} يعمل الآن عند الدفع`));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save'); }
    setBusy(false);
  };
  const toggle = async (c: Coupon, active: boolean) => {
    setList(l => l!.map(x => (x.id === c.id ? { ...x, active } : x)));
    try { setList((await api.post<{ coupons: Coupon[] }>(`/staff/coupons/${c.id}`, body({ ...draftOf(c), active }))).coupons); notify(active ? t(`${c.code} is on`, `تم تفعيل ${c.code}`) : t(`${c.code} is paused`, `تم إيقاف ${c.code}`)); }
    catch (e) { notify(e instanceof Error ? e.message : 'Could not save'); load(); }
  };
  const copy = async (code: string) => {
    try { await navigator.clipboard.writeText(code); }
    catch { const ta = Object.assign(document.createElement('textarea'), { value: code }); document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    notify(t(`${code} copied`, `تم نسخ ${code}`));
  };
  const remove = async (c: Coupon) => {
    setBusy(true);
    try { const r = await api.del<{ coupons: Coupon[]; kept: boolean }>(`/staff/coupons/${c.id}`); setList(r.coupons); notify(r.kept ? t('Used on orders, so it was paused instead of deleted', 'استُخدم في طلبات، لذلك أُوقف بدل حذفه') : t('Code deleted', 'تم حذف الكود')); }
    catch (e) { notify(e instanceof Error ? e.message : 'Could not delete'); }
    setBusy(false); setAskDel(null);
  };
  const label = (c: Coupon) => (c.kind === 'percent' ? `${c.amount}%` : money(c.amount));
  const expired = (c: Coupon) => !!c.endsAt && c.endsAt < new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

  return (
    <>
      <PageHead title={t('Offers & coupons', 'العروض والكوبونات')} sub={t('Codes customers type at checkout. What you save here works straight away.', 'أكواد يكتبها العميل عند الدفع. ما تحفظه هنا يعمل فوراً.')}
        actions={<button type="button" className="btn primary" onClick={() => { setF(blank); setErr(''); setOpen(true); }}><Plus size={16} />{t('New coupon', 'كوبون جديد')}</button>} />
      {list && !list.length && <Card><p className="muted">{t('No codes yet.', 'لا توجد أكواد بعد.')}</p></Card>}
      <div className="coupons">
        {(list ?? []).map(c => (
          <div key={c.id} className={`coupon ${c.active && !expired(c) ? '' : 'off'}`}>
            <div className="cp-top"><span className="cp-code"><Tag size={15} />{c.code}</span>
              <button type="button" className="ibtn" aria-label={t('Copy code', 'نسخ الكود')} onClick={() => void copy(c.code)}><Copy size={15} /></button></div>
            <b className="cp-val num">{label(c)}</b>
            <small className="muted">{c.minSubtotal ? t(`On orders from ${money(c.minSubtotal)}`, `للطلبات من ${money(c.minSubtotal)}`) : t('Any order', 'أي طلب')}{c.perCustomer ? ` · ${t(`${c.perCustomer}× per customer`, `${c.perCustomer} مرة لكل عميل`)}` : ''} · {c.endsAt ? <>{expired(c) ? t('ended', 'انتهى') : t('ends', 'ينتهي')} {date(c.endsAt)}</> : t('no end date', 'بدون تاريخ انتهاء')}</small>
            {c.scope && c.scope !== 'all' && <small className="cp-scope">{scopeSummary(c, targets, tx, t)}</small>}
            {c.maxUses ? <div className="cp-bar"><i style={{ width: `${Math.min(100, (c.used / c.maxUses) * 100)}%` }} /></div> : null}
            <small className="muted num">{c.used}{c.maxUses ? ` / ${c.maxUses}` : ''} {t('used', 'استخدام')}</small>
            <Toggle checked={c.active} onChange={v => void toggle(c, v)} label={c.active ? (expired(c) ? t('Active, but ended', 'مفعّل لكنه منتهي') : t('Active', 'فعّال')) : t('Paused', 'متوقف')} />
            <div className="btns"><button type="button" className="btn ghost sm" onClick={() => { setF(draftOf(c)); setErr(''); setOpen(true); }}>{t('Edit', 'تعديل')}</button>
              <button type="button" className="btn ghost sm danger-t" onClick={() => setAskDel(c)}>{t('Delete', 'حذف')}</button></div>
          </div>
        ))}
      </div>
      <Modal wide open={open} onClose={() => setOpen(false)} title={f.id ? t(`Edit ${f.code}`, `تعديل ${f.code}`) : t('New coupon', 'كوبون جديد')}
        footer={<><button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('Cancel', 'إلغاء')}</button><button type="button" className="btn primary" disabled={busy || f.code.length < 3 || !(f.amount > 0) || (f.scope !== 'all' && !f.productIds.length && !f.categoryIds.length)} onClick={() => void save()}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save code', 'حفظ الكود')}</button></>}>
        <div className="form">
          <Field label={t('Code', 'الكود')}><input className="inp" dir="ltr" value={f.code} maxLength={40} onChange={e => setF({ ...f, code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') })} placeholder="EID15" /></Field>
          <Field label={t('Type', 'النوع')}><select className="inp" value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as Draft['kind'] })}><option value="percent">{t('Percent off', 'نسبة خصم')}</option><option value="fixed">{t('Amount off (KWD)', 'مبلغ خصم (د.ك)')}</option></select></Field>
          <Field label={f.kind === 'percent' ? t('Percent', 'النسبة %') : t('Amount (KWD)', 'المبلغ (د.ك)')}><NumberInput className="inp num" min={0} step={f.kind === 'percent' ? 1 : 0.5} value={f.amount} onChange={e => setF({ ...f, amount: +e.target.value })} /></Field>
          <Field label={t('Minimum order (KWD, 0 = none)', 'الحد الأدنى للطلب (د.ك، 0 = بدون)')}><NumberInput className="inp num" min={0} value={f.minSubtotal} onChange={e => setF({ ...f, minSubtotal: +e.target.value })} /></Field>
          <Field label={t('Uses per customer (0 = unlimited)', 'مرات الاستخدام لكل عميل (0 = بلا حد)')}><NumberInput className="inp num" min={0} value={f.perCustomer} onChange={e => setF({ ...f, perCustomer: Math.max(0, Math.round(+e.target.value)) })} /></Field>
          <Field label={t('Total uses (0 = unlimited)', 'إجمالي مرات الاستخدام (0 = بلا حد)')}><NumberInput className="inp num" min={0} value={f.maxUses} onChange={e => setF({ ...f, maxUses: Math.max(0, Math.round(+e.target.value)) })} /></Field>
          <Field label={t('Last day (optional)', 'آخر يوم (اختياري)')}><input className="inp" type="date" value={f.endsAt} onChange={e => setF({ ...f, endsAt: e.target.value })} /></Field>
        </div>
        <div className="ct-wrap"><span className="ct-label">{t('Applies to', 'ينطبق على')}</span>
          <CouponTargets targets={targets} scope={f.scope} productIds={f.productIds} categoryIds={f.categoryIds} onChange={v => setF(x => ({ ...x, ...v }))} /></div>
        {err && <p className="field-err small" role="alert">{err}</p>}
      </Modal>
      <ConfirmModal open={!!askDel} onClose={() => setAskDel(null)} busy={busy} busyLabel={t('Deleting…', 'جارٍ الحذف…')} title={t(`Delete ${askDel?.code ?? ''}?`, `حذف ${askDel?.code ?? ''}؟`)} confirmLabel={t('Delete code', 'حذف الكود')}
        body={<p>{t('Customers will no longer be able to use it. If orders already used it, it is paused instead so their records stay intact.', 'لن يتمكن العملاء من استخدامه. وإذا استُخدم في طلبات سابقة، يُوقف بدل حذفه حتى تبقى سجلاتها كما هي.')}</p>}
        onConfirm={() => { if (askDel) void remove(askDel); }} />
    </>
  );
}
