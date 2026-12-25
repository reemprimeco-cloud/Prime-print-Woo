import { useEffect, useRef, useState } from 'react';
import Visual from './Visual';
import { AlertCircle, Check, Info, Upload } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { useLang } from '../shared/i18n';
import type { SetSize } from '../../../backend/src/pricing/geometry.ts';
import { TYPES, extOf } from './CardPreview';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';

export type SheetArt = { ready: boolean; error: string; file?: string; uploadId?: string; approved?: boolean };
type Cut = { kind: 'cut'; w: number; h: number; count: number; path: string; dropped: number; stroke: boolean; dpi: number | null; low: boolean; padded: boolean; pages: number; image: string };
type Uv = { kind: 'uv'; clear: boolean; image: string };
const ACCEPT = ['pdf', 'ai', 'eps', 'png', 'jpg', 'jpeg', 'tif', 'tiff'];
/** 'none': this file cannot be shown here; it is ordered all the same and our team makes the line. */
type Shown = Cut | Uv | { kind: 'none' };

/**
 * Ready sticker sheets. Paper and PP: the sheet with the line around every sticker, found by the code that makes the cut file, for the customer to approve.
 * UV DTF is not cut: the sheet is shown as it will print, without its background. A file that cannot be shown never stops the order.
 */
export default function StickerPreview({ size, uv, onChange }: { size: SetSize; uv: boolean; onChange: (a: SheetArt) => void }) {
  const { t } = useLang();
  const [file, setFile] = useState<{ name: string; uploadId: string; shows: boolean } | null>(null), [shown, setShown] = useState<{ for: string; s: Shown } | null>(null), [ok, setOk] = useState(false), [err, setErr] = useState(''), [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null), asked = useRef(''), get = useUploads(), up = file && get(file.uploadId), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const want = file ? `${file.uploadId}:${uv ? 'uv' : size}` : '', now = shown?.for === want ? shown.s : null;

  const choose = (f: File) => {
    if (!ACCEPT.includes(extOf(f.name))) { setErr(t('This file type is not accepted. Send PDF, AI, PNG or JPG.', 'نوع الملف غير مقبول. أرسل PDF أو AI أو PNG أو JPG.')); return; }
    if (f.size > UPLOAD_MAX_MB * 1048576) { setErr(t(`The file is larger than ${limitLabel()}. Choose “Upload it later”.`, `الملف أكبر من ${limitLabel()}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); setOk(false); setShown(null); asked.current = '';
    setFile({ name: f.name, uploadId: beginUpload(f), shows: TYPES.includes(extOf(f.name)) && f.size <= 60 * 1048576 });
  };
  useEffect(() => { setOk(false); }, [want]);
  useEffect(() => {
    if (!file || asked.current === want) return;
    const done = (s: Shown) => { if (alive.current && asked.current === want) setShown({ for: want, s }); };
    if (!file.shows) { asked.current = want; done({ kind: 'none' }); return; }
    if (up?.status !== 'done' || !up.key) return;
    asked.current = want;
    const ask = (left: number): Promise<void> => (uv
      ? api.post<Omit<Uv, 'kind'>>('/uploads/card-preview', { key: up.key, token: up.token, cup: true }).then(r => done({ kind: 'uv', clear: r.clear, image: r.image }))
      : api.post<Omit<Cut, 'kind'>>('/uploads/card-preview', { key: up.key, token: up.token, sheet: size }).then(r => done({ kind: 'cut', ...r })))
      .catch(async e => { if (left < 1 || (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429)) return done({ kind: 'none' }); await new Promise(r => window.setTimeout(r, 5000)); return asked.current === want ? ask(left - 1) : undefined; });
    void ask(2);
  });

  const lines = now?.kind === 'cut' && now.count > 0, low = now?.kind === 'cut' && now.low;
  const error = !file ? t('Upload your sheet, or choose “Upload it later”.', 'ارفع الشيت، أو اختر «أرفعه لاحقاً».') : up?.status === 'failed' ? t('The upload stopped. Try again.', 'توقف الرفع. حاول مرة أخرى.') : !now ? t('Wait for the sheet to show.', 'انتظر ظهور الشيت.')
    : lines && !ok ? t('Look at the cut lines, then tick the approval box.', 'راجع خطوط القص ثم ضع علامة الموافقة.') : '';
  useEffect(() => { onChange({ ready: !error, error, file: file?.name, uploadId: file?.uploadId, approved: !error && lines }); }, [file, error, lines]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="cp">
      <input ref={input} type="file" hidden accept={ACCEPT.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!file ? (
        <div className={`drop ${over ? 'over' : ''} ${err ? 'bad' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{uv ? t(`Upload your ${size} sheet to see how it prints`, `ارفع شيت ${size} لتشاهد كيف سيُطبع`) : t(`Upload your ${size} sheet to see the cut lines`, `ارفع شيت ${size} لتشاهد خطوط القص`)}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{uv ? t('PNG or PDF without a background', 'PNG أو PDF بدون خلفية') : t('PDF, AI, PNG or JPG, one design in a file', 'PDF أو AI أو PNG أو JPG، تصميم واحد في الملف')}</small>
        </div>
      ) : (
        <div className="cp-file">
          <div><b className="clamp1"><bdi>{file.name}</bdi></b><UploadBar id={file.uploadId} compact /></div>
          <button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button>
        </div>)}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {file && ((!now && up?.status === 'done') || now?.kind === 'cut' || now?.kind === 'uv') && <Visual kind="design">
      {!now && <div className="cp-stage cutsheet wait" role="status"><span className="spinner" />{uv ? t('Preparing the preview…', 'جارٍ تجهيز المعاينة…') : t('Finding your stickers…', 'جارٍ تحديد الملصقات…')}</div>}
      {now?.kind === 'cut' && <figure className="cp-stage cutsheet">
        <svg viewBox={`0 0 ${now.w} ${now.h}`} role="img" aria-label={t(`Your sheet with ${now.count} cut lines`, `الشيت مع ${now.count} خط قص`)}>
          <image href={now.image} width={now.w} height={now.h} preserveAspectRatio="none" />
          {now.path && <><path d={now.path} fill="none" stroke="#fff" strokeWidth="1.1" /><path d={now.path} fill="none" stroke="#e0007a" strokeWidth=".55" /></>}
        </svg>
      </figure>}
      {now?.kind === 'uv' && <figure className="cp-stage cutsheet clear"><img src={now.image} alt={t('Your sheet as it will print', 'الشيت كما سيُطبع')} /></figure>}
      </Visual>}
      {now?.kind === 'cut' && <ul className="cp-checks">
        {lines ? <li className="ok"><Check size={16} aria-hidden /><span>{t(`${now.count} sticker(s) found. We kiss-cut on the pink line.`, `وجدنا ${now.count} ملصقاً. القص النصفي على الخط الوردي.`)}</span></li>
          : <li className="warn"><Info size={16} aria-hidden /><span>{t('We could not tell the stickers from the background. You can order: our team draws the cut line and checks it before printing.', 'لم نتمكن من فصل الملصقات عن الخلفية. يمكنك إكمال الطلب، وفريقنا يرسم خط القص ويراجعه قبل الطباعة.')}</span></li>}
        {lines && !now.stroke && <li><Info size={16} aria-hidden /><span>{t('Your stickers have no white edge, so we cut just outside the drawing.', 'ملصقاتك بدون حد أبيض، لذلك نقص خارج الرسمة بقليل.')}</span></li>}
        {lines && now.dropped > 0 && <li><Info size={16} aria-hidden /><span>{t('Very small shapes are printed but not cut.', 'الأشكال الصغيرة جداً تُطبع ولا تُقص.')}</span></li>}
        {now.padded && <li><Info size={16} aria-hidden /><span>{t(`The file is not in ${size} proportions, so we centred it on the sheet.`, `أبعاد الملف ليست بنسبة ${size}، لذلك وضعناه في منتصف الشيت.`)}</span></li>}
        {now.pages > 1 && <li><Info size={16} aria-hidden /><span>{t('The file has several pages: this order prints the first. Add each other page as its own item.', 'الملف فيه أكثر من صفحة: هذا الطلب يطبع الصفحة الأولى. أضف كل صفحة أخرى كمنتج مستقل.')}</span></li>}
        {now.dpi != null && <li className={low ? 'warn' : 'ok'}>{low ? <Info size={16} aria-hidden /> : <Check size={16} aria-hidden />}<span>{low ? t(`${now.dpi} DPI: it may print a little blurry. A larger file prints sharper.`, `الدقة ${now.dpi} DPI، وقد تظهر الطباعة أقل وضوحاً. الملف الأكبر أوضح.`) : t(`${now.dpi} DPI: good for this size.`, `الدقة ${now.dpi} DPI، مناسبة لهذا المقاس.`)}</span></li>}
      </ul>}
      {now?.kind === 'uv' && <ul className="cp-checks">{now.clear
        ? <li className="ok"><Check size={16} aria-hidden /><span>{t('No background: only the design itself is printed.', 'بدون خلفية: يُطبع التصميم نفسه فقط.')}</span></li>
        : <li className="bad"><AlertCircle size={16} aria-hidden /><span>{t('This file has a background we could not remove. We will contact you before printing, or upload a transparent PNG.', 'في الملف خلفية لم نتمكن من إزالتها. سنتواصل معك قبل الطباعة، أو ارفع ملف PNG مفرّغاً.')}</span></li>}</ul>}
      {now?.kind === 'none' && <ul className="cp-checks"><li><Info size={16} aria-hidden /><span>{t('We cannot show this file here. You can order: our team prepares it and checks it before printing.', 'لا يمكن عرض هذا الملف هنا. يمكنك إكمال الطلب، وفريقنا يجهّزه ويراجعه قبل الطباعة.')}</span></li></ul>}
      {lines && <label className="check-row cp-ok"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /><span>{t('The cut lines are right. Cut my stickers on them.', 'خطوط القص صحيحة، وأوافق على قص الملصقات عليها.')}</span></label>}
    </div>
  );
}
