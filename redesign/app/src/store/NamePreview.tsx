import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { CASSETTE, NAME_MAX, cleanName, nameKind, nameSize } from '../../../backend/src/print/nameArt.ts';

const FONT = { ar: '700 100px "Prime Naskh"', en: '700 100px "Prime Arimo"' };
/** Where side A is on the picture of the flat design: the sheet's points, from its top left corner. */
const FLAT = { x: 92, y: 311, w: 482, h: 312 };

/** The name exactly as it is printed: the same lettering, size and place as the print file, on the photo of the box and on the flat design. */
export default function NamePreview({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const { t } = useLang(), kind = nameKind(value), name = cleanName(value), real = kind === 'ar' || kind === 'en';
  const [unit, setUnit] = useState<{ of: string; w: number } | null>(null);
  useEffect(() => {
    if (!real) return; let live = true;
    void document.fonts.load(FONT[kind], name).catch(() => undefined).then(() => { const g = document.createElement('canvas').getContext('2d'); if (!live || !g) return; g.font = FONT[kind]; g.direction = kind === 'ar' ? 'rtl' : 'ltr'; setUnit({ of: name, w: g.measureText(name).width / 100 }); });
    return () => { live = false; };
  }, [name, kind, real]);
  // while the letters load, or with nothing typed: an example, so the place of the name is clear
  const show = real ? { s: name, k: kind, w: unit?.of === name ? unit.w : [...name].length * .55 } : { s: t('Your name here', 'اكتب الاسم هنا'), k: t('en', 'ar') as 'ar' | 'en', w: t('7', '6') === '7' ? 7 : 6 };
  const text = <text textAnchor="middle" fontFamily={show.k === 'ar' ? 'Prime Naskh' : 'Prime Arimo'} fontWeight={700} fontSize={nameSize(show.k, show.w)} direction={show.k === 'ar' ? 'rtl' : 'ltr'} fill="#201c19" opacity={real ? 1 : .38}>{show.s}</text>;
  const wrong = kind === 'long' ? t(`Up to ${NAME_MAX} letters fit on the box.`, `حتى ${NAME_MAX} حرفاً على العلبة.`) : kind === 'letters' ? t('Use Arabic letters only or English letters only, without symbols or emoji.', 'اكتب بحروف عربية فقط أو إنجليزية فقط، بدون رموز أو إيموجي.') : '';
  return (
    <div className="cp nm">
      <div className="nm-in"><label htmlFor="nm-name">{label} <span className="muted">· {t('optional', 'اختياري')}</span></label>
        <input id="nm-name" className="inp" dir={value ? 'auto' : undefined} value={value} maxLength={60} autoComplete="off" placeholder={t('e.g. Yousef Al-Mudhayan', 'مثال: يوسف المضيان')} aria-invalid={!!wrong} aria-describedby="nm-hint" onChange={e => onChange(e.target.value)} />
        {wrong ? <p className="field-err" id="nm-hint" role="alert"><AlertCircle size={14} />{wrong}</p> : <small className="muted" id="nm-hint">{t('It takes the place of “GARGEEAN” on both sides of every box. Leave it empty to keep the design as it is.', 'يظهر تحت كلمة «قرقيعان» بدل الكلمة الإنجليزية، على وجهي كل علبة. اتركه فارغاً ليبقى التصميم كما هو.')}</small>}</div>
      <div className="nm-pics" role="img" aria-label={real ? t(`The box with the name ${name}`, `العلبة وعليها اسم ${name}`) : t('The box', 'العلبة')}>
        <div className="nm-photo"><img src={img('cassette-photo.webp')} alt="" /><svg viewBox="0 0 1440 1200" aria-hidden><g transform="matrix(2.353 -.308 0 2.47 780.5 462.5)">{text}</g></svg></div>
        <div className="nm-flat"><img src={img('cassette-window.webp')} alt="" /><svg viewBox={`${FLAT.x} ${FLAT.y} ${FLAT.w} ${FLAT.h}`} aria-hidden><g transform={`translate(${CASSETTE.at[0]} ${CASSETTE.h - CASSETTE.baseline})`}>{text}</g></svg></div>
      </div>
    </div>
  );
}
