import { img, type Order } from '../shared/data';
import { useLang, useMoney } from '../shared/i18n';
import { go } from '../shared/router';
import { A } from './ui';

export type TimeTone = 'ok' | 'soon' | 'late' | 'done';
const HOUR = 3_600_000;

/** How long is left of the promise. Nothing while there is no promise (waiting for the customer's file). Hours are rounded up, so the colour always matches the number. */
export function timeLeft(o: Pick<Order, 'stage' | 'promisedAt'>, now = Date.now()): { tone: TimeTone; hours: number } | null {
  if (o.stage === 'delivered') return { tone: 'done', hours: 0 };
  if (!o.promisedAt) return null;
  const ms = Date.parse(o.promisedAt) - now, hours = Math.ceil(Math.abs(ms) / HOUR);
  return ms < 0 ? { tone: 'late', hours } : { tone: hours <= 8 ? 'soon' : 'ok', hours };
}
/** Late first, then the soonest due; orders without a promise yet come last, the oldest of them first. */
export const byUrgency = (a: Order, b: Order) =>
  ((a.promisedAt ? Date.parse(a.promisedAt) : Infinity) - (b.promisedAt ? Date.parse(b.promisedAt) : Infinity)) || Date.parse(a.created) - Date.parse(b.created);
export const newestFirst = (a: Order, b: Order) => Date.parse(b.completedAt ?? b.created) - Date.parse(a.completedAt ?? a.created);

const KW = 'Asia/Kuwait';
const dayKey = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: KW, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
/** When the order was placed, in Kuwait time: "Today - 2:35 PM", "Yesterday - 9:10 AM", "23 Dec - 6:00 PM" (with the year when it is not this one). */
export function orderedAt(created: string, lang: string, now = Date.now()): string {
  const ms = Date.parse(created); if (!Number.isFinite(ms)) return '';
  const ar = lang === 'ar', loc = ar ? 'ar-KW-u-nu-latn' : 'en-US', day = dayKey(ms), today = dayKey(now);
  const time = new Intl.DateTimeFormat(loc, { timeZone: KW, hour: 'numeric', minute: '2-digit', hour12: true }).format(ms);
  const date = day === today ? (ar ? 'اليوم' : 'Today') : day === dayKey(now - 24 * HOUR) ? (ar ? 'أمس' : 'Yesterday')
    : new Intl.DateTimeFormat(ar ? loc : 'en-GB', { timeZone: KW, day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }).format(ms);
  return `${date} - ${time}`;
}

/** One order on the board. The whole card opens the order; the phone number and the button do only their own job. */
export default function OrderCard({ o, name, now, action }: { o: Order; name: string; now: number; action?: { label: string; run: () => void } }) {
  const { t, tx, lang } = useLang(), money = useMoney();
  const left = timeLeft(o, now), phone = o.extra?.phone;
  const chip = !left ? '' : left.tone === 'done' ? t('Delivered', 'تم التسليم') : left.tone === 'late' ? t(`Late ${left.hours}h`, `متأخر ${left.hours} س`) : t(`Due in ${left.hours}h`, `باقي ${left.hours} س`);
  const how = o.shipping.method === 'digital' ? t('Digital', 'رقمي') : o.shipping.method === 'pickup' ? t('Pickup', 'استلام') : [t('Delivery', 'توصيل'), o.area ? tx(o.area) : ''].filter(Boolean).join(' · ');
  const amount = money(o.total, { bare: true });
  return (
    <div className="oc" onClick={e => { if (!(e.target as HTMLElement).closest('a, button')) go(`orders/${o.id}`); }}>
      <div className="oc-top">
      {o.items[0] && <span className="oc-pic"><img src={img(o.items[0].img)} alt={o.items.map(i => tx(i.name)).join(', ')} title={o.items.map(i => `${tx(i.name)} × ${i.qty}`).join(', ')} loading="lazy" draggable={false} />{o.items.length > 1 && <b className="num">+{o.items.length - 1}</b>}</span>}
      <div className="oc-txt">
      <div className="oc-row">
        <span className="oc-id"><A to={`orders/${o.id}`} className="oc-no num">{o.number}</A>{o.test && <span className="oc-chip test">{t('Test', 'تجريبي')}</span>}</span>
        {left && <span className={`oc-chip ${left.tone}`}>{chip}</span>}
      </div>
      <div className="oc-who">
        <span className="oc-name" dir="auto">{name}</span>
        {phone && <a className="oc-phone num" href={`tel:${phone.replace(/[^\d+]/g, '')}`} dir="ltr" draggable={false}>{phone}</a>}
      </div>
      <time className="oc-when num" dateTime={o.created} title={t('Ordered', 'وقت الطلب')}>{orderedAt(o.created, lang, now)}</time>
      </div>
      </div>
      <div className="oc-row">
        <span className="oc-meta"><span className="oc-ship">{how}</span><span className="oc-total num" dir="ltr">{amount} <small>{t('KWD', 'د.ك')}</small></span></span>
        {action ? <button type="button" className="oc-btn" onClick={action.run}>{action.label}</button>
          : o.stage === 'delivered' && o.reviewSentAt ? <span className="oc-chip done">{t('Review email sent', 'أُرسل طلب التقييم')}</span> : null}
      </div>
    </div>
  );
}
