import { useState } from 'react';
import { api } from '../shared/api';
import { findGov, governorates, type Order } from '../shared/data';
import { useLang } from '../shared/i18n';
import { Field, Modal, useAdmin } from './ui';

type Text = 'block' | 'street' | 'avenue' | 'house' | 'building' | 'floor' | 'apartment' | 'notes';

/** Corrects a customer's name, phone or delivery address on one order. */
export default function EditContact({ o, onClose }: { o: Order; onClose: () => void }) {
  const { t, tx } = useLang(), { refresh, notify } = useAdmin();
  const a = o.shipping.method === 'delivery' ? o.contact?.address : undefined;
  const g0 = findGov(a?.governorate?.en), a0 = g0?.areas.findIndex(x => x.en === a?.area?.en) ?? -1;
  const [name, setName] = useState(o.contact?.name ?? ''), [phone, setPhone] = useState((o.contact?.phone ?? '').replace(/^\+965/, ''));
  const [gi, setGi] = useState(g0 ? governorates.indexOf(g0) : -1), [ai, setAi] = useState(a0);
  const [text, setText] = useState<Record<Text, string>>({ block: a?.block ?? '', street: a?.street ?? '', avenue: a?.avenue ?? '', house: a?.house ?? '', building: a?.building ?? '', floor: a?.floor ?? '', apartment: a?.apartment ?? '', notes: a?.notes ?? '' });
  const [pin, setPin] = useState(true), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => {
    if (a && (gi < 0 || ai < 0)) { setErr(t('Choose the governorate and area.', 'اختر المحافظة والمنطقة.')); return; }
    setBusy(true); setErr('');
    try {
      const r = await api.post<{ changed: string[]; atPrimeFlow: boolean }>(`/staff/orders/${o.id}/contact`, { name, phone, ...(a ? { address: { governorateId: gi + 1, areaId: (gi + 1) * 100 + ai + 1, ...text, keepPin: pin } } : {}) });
      await refresh(); onClose();
      notify(!r.changed.length ? t('Nothing was changed.', 'لم يتغيّر شيء.') : r.atPrimeFlow ? t('Saved here. Prime Flow already has the old details: correct them there too.', 'حُفظ هنا. Prime Flow عنده البيانات القديمة: عدّلها هناك أيضاً.') : t('Customer details saved.', 'حُفظت بيانات العميل.'));
    } catch (e) { setErr(e instanceof Error ? e.message : t('Could not save', 'تعذّر الحفظ')); }
    setBusy(false);
  };
  const box = (k: Text, label: string, wide = false) => <Field label={label} wide={wide}><input className="inp" dir="auto" maxLength={k === 'notes' ? 300 : 80} value={text[k]} onChange={e => setText(v => ({ ...v, [k]: e.target.value }))} /></Field>;
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={t(`Customer details · ${o.number}`, `بيانات العميل · ${o.number}`)}
      footer={<><button type="button" className="btn ghost" disabled={busy} onClick={onClose}>{t('Cancel', 'إلغاء')}</button><button type="submit" form="edit-contact" className="btn primary" disabled={busy}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save', 'حفظ')}</button></>}>
      <form id="edit-contact" className="ec" onSubmit={e => { e.preventDefault(); void save(); }}>
        <Field label={t('Name', 'الاسم')} wide><input className="inp" dir="auto" required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('Mobile (8 digits)', 'الجوال (8 أرقام)')} wide><input className="inp num" dir="ltr" type="tel" inputMode="tel" required maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
        {a && <>
          <Field label={t('Governorate', 'المحافظة')}><select className="inp" value={gi} onChange={e => { setGi(+e.target.value); setAi(-1); }}>{gi < 0 && <option value={-1}>{t('Choose', 'اختر')}</option>}{governorates.map((g, i) => <option key={g.id} value={i}>{tx(g.name)}</option>)}</select></Field>
          <Field label={t('Area', 'المنطقة')}><select className="inp" value={ai} onChange={e => setAi(+e.target.value)}>{ai < 0 && <option value={-1}>{t('Choose', 'اختر')}</option>}{(governorates[gi]?.areas ?? []).map((x, i) => <option key={x.en} value={i}>{tx(x)}</option>)}</select></Field>
          {box('block', t('Block', 'القطعة'))}{box('street', t('Street', 'الشارع'))}{box('avenue', t('Avenue', 'الجادة'))}{box('house', t('House', 'المنزل'))}{box('building', t('Building', 'المبنى'))}{box('floor', t('Floor', 'الدور'))}{box('apartment', t('Apartment', 'الشقة'))}{box('notes', t('Delivery notes', 'ملاحظات التوصيل'), true)}
          {a.location && <label className="ec-pin"><input type="checkbox" checked={pin} onChange={e => setPin(e.target.checked)} /><span>{t('Keep the customer’s map pin. Untick it if the pin is in the wrong place too.', 'أبقِ موقع العميل على الخريطة. أزل العلامة إذا كان الموقع خطأ أيضاً.')}</span></label>}
        </>}
        <p className="muted xs ec-wide">{t('This changes this order only. The customer is not told.', 'يتغيّر هذا الطلب فقط، ولا يصل العميل إشعار.')}</p>
        {err && <p className="small bad-t ec-wide" role="alert">{err}</p>}
      </form>
    </Modal>
  );
}
