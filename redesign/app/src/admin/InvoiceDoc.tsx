import { img, type Customer, type Order } from '../shared/data';
import { useDate, type L10n } from '../shared/i18n';
import { SHOP_EMAIL, SHOP_PHONE } from '../shared/contact';

/**
 * The order invoice: white page, one ink colour, hairlines instead of filled blocks, so it prints light.
 * "Save as PDF" is the browser's print dialog (it keeps Arabic shaping exactly as on screen); the print rules are in admin.css.
 */
const inline = (l: L10n) => (l.en === l.ar || !l.ar ? l.en : `${l.en} · ${l.ar}`);
const both = (l: L10n) => (l.en === l.ar || !l.ar ? <>{l.en}</> : <>{l.en}<small className="inv-ar" dir="rtl">{l.ar}</small></>);
const FILE_STATE: Record<string, L10n> = { ok: { en: 'File checked', ar: 'تم فحص الملف' }, pending: { en: 'File received, being checked', ar: 'استلمنا الملف وقيد الفحص' }, needs_fix: { en: 'File needs a fix', ar: 'الملف يحتاج تعديل' } };
const PAY: Record<string, L10n> = { knet: { en: 'KNET', ar: 'كي نت' }, card: { en: 'Card', ar: 'بطاقة' }, deema: { en: 'Deema (4 instalments)', ar: 'ديما (4 دفعات)' } };
const PAY_STATUS: Record<string, L10n> = { paid: { en: 'Paid', ar: 'مدفوع' }, pending: { en: 'Awaiting payment', ar: 'بانتظار الدفع' }, failed: { en: 'Failed', ar: 'فشل الدفع' }, refunded: { en: 'Refunded', ar: 'مُسترد' } };
const toL = (x: string | L10n): L10n => (typeof x === 'string' ? { en: x, ar: x } : x);

export function InvoiceDoc({ o, c }: { o: Order; c: Customer }) {
  const date = useDate();
  const addr = o.extra?.address ?? (c.addresses[0] ? { en: [c.addresses[0].governorate, c.addresses[0].area, c.addresses[0].block && `Block ${c.addresses[0].block}`, c.addresses[0].street && `St ${c.addresses[0].street}`].filter(Boolean).join(', '), ar: '' } : undefined);
  const phone = o.extra?.phone ?? c.phone, email = o.extra?.email ?? c.email;
  const pm = PAY[o.payment.method] ?? PAY.card;
  return (
    <article className="invoice-print" dir="ltr">
      <header className="ip-h">
        <img src={img('logo-navy.png')} alt="Prime Printing Co." />
        <div className="ip-title"><b>INVOICE · <span lang="ar">فاتورة</span></b><span className="num">{o.number.replace('PP', 'INV')}</span><span className="num">{date(o.created)}</span></div>
      </header>

      <section className="ip-grid">
        <div><small>Bill to · فاتورة إلى</small><b>{o.companyInvoice?.name ?? c.name}</b>{o.companyInvoice && <span>{c.name}</span>}{o.companyInvoice?.crn && <span>Tax no. {o.companyInvoice.crn}</span>}<span className="num">{phone}</span>{email && <span>{email}</span>}</div>
        <div><small>{o.shipping.method === 'pickup' ? 'Pick up · استلام' : o.shipping.method === 'digital' ? 'Delivery · التسليم' : 'Deliver to · التوصيل إلى'}</small>
          {o.shipping.method === 'pickup' ? <b>Prime Printing Co. — pick up</b> : o.shipping.method === 'digital' ? <b>Download link by email</b> : addr ? <>{addr.en && <span>{addr.en}</span>}{addr.ar && <span dir="rtl">{addr.ar}</span>}</> : <span>—</span>}</div>
        <div><small>Order · الطلب</small><b className="num">{o.number}</b><span>{inline(pm)}</span><span>{inline(PAY_STATUS[o.payment.status] ?? PAY_STATUS.pending)}</span>{o.payment.ref && <span className="num xs">{o.payment.ref}</span>}</div>
      </section>

      <section className="ip-items">
        {o.items.map((it, i) => {
          const rows = it.detail && it.detail.length ? it.detail : it.spec.map(s => ({ group: { en: '', ar: '' }, value: toL(s) }));
          const file = it.files?.[0];
          return (
            <div className="ip-item" key={i}>
              <img className="ip-thumb" src={img(it.img)} alt="" />
              <div className="ip-main">
                <div className="ip-name"><b>{it.name.en}</b>{it.name.ar !== it.name.en && <span dir="rtl">{it.name.ar}</span>}</div>
                <dl className="ip-spec">
                  <div><dt>Quantity · الكمية</dt><dd className="num">{it.qty}</dd></div>
                  {rows.map((r, k) => <div key={k}><dt>{r.group.en ? <>{r.group.en}{r.group.ar && r.group.ar !== r.group.en ? <> · {r.group.ar}</> : null}</> : 'Option'}</dt><dd>{both(r.value)}</dd></div>)}
                </dl>
                <div className="ip-art">
                  <div className="ip-prev">{it.previewUrl ? <img src={it.previewUrl} alt="" /> : <span>{it.artwork === 'designer' ? 'Prime designer' : file ? 'Preview' : '—'}</span>}</div>
                  <div className="ip-art-t"><small>Customer design · تصميم العميل</small>
                    {it.artwork === 'designer' ? <span>Designed by Prime · تصميم من برايم</span> : file ? <><span className="ip-file">{file.name}</span><span>{both(FILE_STATE[file.status] ?? FILE_STATE.pending)}</span></> : it.artwork === 'uploaded' && it.file ? <span className="ip-file">{it.file}</span> : <span>File to follow · الملف لاحقاً</span>}</div>
                </div>
              </div>
              <div className="ip-total num">{it.total.toFixed(3)}<small>KWD</small></div>
            </div>
          );
        })}
      </section>

      {o.extra?.customerNote && <section className="ip-note"><small>Customer note · ملاحظة العميل</small><p>{o.extra.customerNote}</p></section>}

      <dl className="ip-sum">
        <div><dt>Subtotal · المجموع</dt><dd className="num">{o.subtotal.toFixed(3)}</dd></div>
        {o.discount > 0 && <div><dt>Discount · الخصم{o.coupon && <> ({o.coupon})</>}</dt><dd className="num">−{o.discount.toFixed(3)}</dd></div>}
        <div><dt>Delivery · التوصيل</dt><dd className="num">{o.delivery.toFixed(3)}</dd></div>
        <div className="ip-tot"><dt>Total · الإجمالي (KWD)</dt><dd className="num">{o.total.toFixed(3)}</dd></div>
      </dl>
      <footer className="ip-f">Prime Printing Co. · Kuwait · {SHOP_PHONE} · {SHOP_EMAIL} · primekw.net</footer>
    </article>
  );
}
