import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Clock, Instagram, Mail, MessageCircle, PenTool, Phone } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { INSTAGRAM_URL, SHOP_EMAIL, SHOP_INSTAGRAM, SHOP_PHONE, waUrl } from '../../shared/contact';
import { img, products } from '../../shared/data';
import { A, Reveal, Segmented } from '../ui';
import { go } from '../../shared/router';
import QuoteRequest from './QuoteRequest';
import { ApiError, api, connected } from '../../shared/api';

export default function AboutPage() {
  const { t } = useLang();
  return (
    <div className="page">
      <section className="wrap about-hero">
        <Reveal><span className="pill"><span className="mark" />{t('About Prime', 'عن برايم')}</span></Reveal>
        <Reveal delay={.05}><h1>{t('A print studio that sweats the details, so you don’t have to.', 'استوديو طباعة يهتم بالتفاصيل، لترتاح أنت.')}</h1></Reveal>
        <Reveal delay={.1}><p className="lead muted">{t('Prime Printing Co. prints for cafés, shops, schools, events and everyone in between, all from one place in Kuwait. Every file is checked by a person before it touches the press.', 'تطبع برايم للمقاهي والمحلات والمدارس والفعاليات وللجميع، من مكان واحد في الكويت. كل ملف يراجعه شخص قبل أن يصل للمطبعة.')}</p></Reveal>
      </section>
      <section className="wrap about-strip">
        {['cat-stationery.jpg', 'luxury-box.jpg', 'cat-stickers.jpg', 'bags-printing.jpg'].map((s, i) => (
          <motion.img key={s} src={img(s)} alt="" initial={{ opacity: 0, y: 30, rotate: 0 }} whileInView={{ opacity: 1, y: 0, rotate: [-3, 2, -2, 3][i] }} viewport={{ once: true }} transition={{ delay: i * .08, type: 'spring', stiffness: 120, damping: 18 }} />
        ))}
      </section>
      <section className="wrap values">
        {[
          [t('Checked by a person', 'يراجعها شخص'), t('Every file is checked before it prints. Where it helps, we send a proof for your OK.', 'كل ملف يُراجع قبل الطباعة، وعند الحاجة نرسل بروفة لموافقتك.')],
          [t('Exact prices', 'أسعار دقيقة'), t('Calculated live, to the fils.', 'تُحسب مباشرة حتى آخر فلس.')],
          [t('Local and fast', 'محلي وسريع'), t('Ships 48 hours after approval.', 'يُشحن خلال 48 ساعة من الموافقة.')],
        ].map(([h, p], i) => <Reveal key={h} delay={i * .06} className="value"><Check size={20} /><h3>{h}</h3><p className="muted">{p}</p></Reveal>)}
      </section>
      <section className="wrap about-go"><A to="contact" className="btn primary">{t('Contact us', 'تواصل معنا')}</A></section>
    </div>
  );
}

/** WhatsApp, phone, email, hours and the message form. */
export function ContactPage({ tab, slug }: { tab?: string; slug?: string }) {
  const { t } = useLang();
  const [sent, setSent] = useState(false);
  const [f, setF] = useState({ name: '', email: '', topic: 'order', msg: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const opened = useRef(Date.now());
  const ok = f.name.trim() && /^\S+@\S+\.\S+$/.test(f.email) && f.msg.trim().length > 4;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    if (!connected) { setSent(true); return; }
    setBusy(true); setErr('');
    try {
      await api.post('/contact', { name: f.name, email: f.email, topic: f.topic, message: f.msg, website: f.website, elapsedMs: Date.now() - opened.current });
      setSent(true);
    } catch (x) {
      setErr(x instanceof ApiError && x.status === 429 ? t('Too many messages. Try again in a minute.', 'رسائل كثيرة. حاول بعد دقيقة.') : t('Your message could not be sent. Please WhatsApp us instead.', 'تعذّر إرسال رسالتك. راسلنا على واتساب بدلاً من ذلك.'));
    } finally { setBusy(false); }
  };
  return (
    <section className={`wrap page contact ${tab === 'quote' ? 'asking' : ''}`}>
      <div className="contact-info">
        <h1>{t('Contact us', 'تواصل معنا')}</h1>
        <p className="muted">{t('Quotes, artwork questions or a rush job. We reply the same working day.', 'عروض أسعار أو أسئلة عن الملفات أو طلب مستعجل. نرد في نفس يوم العمل.')}</p>
        <ul className="contact-list">
          <li><MessageCircle size={18} /><span><b>WhatsApp</b><a href={waUrl()} target="_blank" rel="noreferrer" dir="ltr">{SHOP_PHONE}</a></span></li>
          <li><Phone size={18} /><span><b>{t('Phone', 'الهاتف')}</b><a href={`tel:${SHOP_PHONE.replace(/ /g, '')}`} dir="ltr">{SHOP_PHONE}</a></span></li>
          <li><Mail size={18} /><span><b>{t('Email', 'الإيميل')}</b><a href={`mailto:${SHOP_EMAIL}`} dir="ltr">{SHOP_EMAIL}</a></span></li>
          <li><Clock size={18} /><span><b>{t('Hours', 'ساعات العمل')}</b><span>{t('Saturday to Thursday, 9:00 am to 6:00 pm · Friday closed', 'السبت إلى الخميس، 9:00 صباحاً إلى 6:00 مساءً · الجمعة مغلق')}</span></span></li>
          <li><Instagram size={18} /><span><b>Instagram</b><a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" dir="ltr">@{SHOP_INSTAGRAM}</a></span></li>
        </ul>
      </div>
      <div className="contact-form">
      <Segmented label={t('How can we help?', 'كيف نساعدك؟')} value={tab === 'quote' ? 'quote' : 'message'} onChange={v => go(v === 'quote' ? 'contact/quote' : 'contact')} options={[{ id: 'message', label: t('Send a message', 'أرسل رسالة') }, { id: 'quote', label: t('Request a quote', 'اطلب عرض سعر') }]} />
      {tab === 'quote' ? <QuoteRequest slug={slug} key={slug ?? ''} /> : <form className="contact-msg" onSubmit={e => { void submit(e); }} noValidate>
        {sent ? (
          <motion.div className="sent" initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }}><span className="tick sm"><Check size={22} /></span><h3>{t('Thanks, message received.', 'شكراً، وصلتنا رسالتك.')}</h3><p className="muted">{t('We will reply by email today.', 'سنرد عليك بالإيميل اليوم.')}</p></motion.div>
        ) : (
          <>
            <div className="field"><label htmlFor="c-n">{t('Name', 'الاسم')}</label><input id="c-n" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="c-e">{t('Email', 'الإيميل')}</label><input id="c-e" type="email" dir="ltr" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></div>
            <div className="field"><label htmlFor="c-t">{t('Topic', 'الموضوع')}</label><select id="c-t" value={f.topic} onChange={e => setF({ ...f, topic: e.target.value })}><option value="order">{t('An existing order', 'طلب حالي')}</option><option value="artwork">{t('Artwork help', 'مساعدة في الملف')}</option><option value="other">{t('Something else', 'موضوع آخر')}</option></select></div>
            <div className="field"><label htmlFor="c-m">{t('Message', 'الرسالة')}</label><textarea id="c-m" rows={4} value={f.msg} onChange={e => setF({ ...f, msg: e.target.value })} /></div>
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={e => setF({ ...f, website: e.target.value })} style={{ position: 'absolute', insetInlineStart: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, clipPath: 'inset(50%)', pointerEvents: 'none' }} />
            {err && <p className="field-err" role="alert">{err} <a href={waUrl()} target="_blank" rel="noreferrer">WhatsApp</a></p>}
            <button type="submit" className="btn primary block" disabled={!ok || busy}>{busy ? t('Sending…', 'جارٍ الإرسال…') : t('Send message', 'إرسال')}</button>
          </>
        )}
      </form>}
      </div>
    </section>
  );
}

/** "Design online": the products that can be designed here. Each opens its own page with the designer already chosen. */
export function DesignerPage() {
  const { t, tx } = useLang();
  const list = products.filter(p => p.status === 'published' && p.designer);
  const steps = [
    t('Choose the product and enter your size', 'اختر المنتج وأدخل المقاس'),
    t('Design it with text, pictures and colours', 'صمّمه بالنصوص والصور والألوان'),
    t('Approve it, and we print it', 'اعتمده ونحن نطبعه'),
  ];
  return (
    <div className="wrap page dz">
      <div className="page-h"><h1>{t('Design online', 'صمّم أونلاين')}</h1><p className="muted">{t('No file needed. Choose what you want to design.', 'لا تحتاج إلى ملف. اختر ما تريد تصميمه.')}</p></div>
      {list.length ? <div className="dz-list">{list.map(p => (
        <A key={p.id} to={`product/${p.slug}/design`} className="dz-card">
          <img src={img(p.images[0])} alt="" />
          <span><b>{tx(p.name)}</b><span className="btn primary"><PenTool size={16} />{t('Start designing', 'ابدأ التصميم')}</span></span>
        </A>))}</div>
        : <p className="muted">{t('Online design is not available right now. Send us your idea on WhatsApp.', 'التصميم أونلاين غير متاح حالياً. أرسل لنا فكرتك عبر واتساب.')} <a className="link" href={waUrl()} target="_blank" rel="noreferrer">WhatsApp</a></p>}
      <ol className="dz-steps">{steps.map((s, i) => <li key={s}><span className="num">{i + 1}</span>{s}</li>)}</ol>
      <p className="muted small">{t('Another product?', 'منتج آخر؟')} <A to="shop" className="link">{t('Browse the shop and upload your file', 'تصفّح المتجر وارفع ملفك')}</A></p>
    </div>
  );
}
