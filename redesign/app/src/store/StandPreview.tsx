import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Info, RotateCw, Upload } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { readEdge, type Pixels } from '../../../backend/src/print/cardDesign.ts';
import { STAND_GOOD_DPI, STAND_MIN_DPI, STAND_PX, standFlatSvg, standRect, standSceneSvg, standShape, type StandPlan, type StandShape, type StandTurn } from '../../../backend/src/print/stand.ts';
import { TYPES, extOf } from './CardPreview';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import Visual from './Visual';
import { Segmented } from './ui';

export type StandArt = { ready: boolean; error: string; file?: string; uploadId?: string; stand?: StandPlan };
type Source = { image: HTMLImageElement; w: number; h: number; vector: boolean };
/** The picture turned: its address for the drawing, its size, its own shape (null when it fills its whole rectangle) and the rectangle. */
type Look = { url: string; shape: StandShape | null; rect: StandShape };
const LOCAL = ['png', 'jpg', 'jpeg'];
const picture = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('decode')); i.src = src; });
const pause = () => new Promise(r => window.setTimeout(r, 30));

/** Turns the picture and finds the cut line with the code that makes the cut file. */
async function look({ image, w, h }: Source, rot: StandTurn): Promise<Look> {
  const draw = (long: number) => {
    const k = Math.min(1, long / Math.max(w, h)), a = Math.max(4, Math.round(w * k)), b = Math.max(4, Math.round(h * k)), side = rot % 180 !== 0, c = document.createElement('canvas'); c.width = side ? b : a; c.height = side ? a : b;
    const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(image, -a / 2, -b / 2, a, b); return c;
  };
  const read = (c: HTMLCanvasElement): Pixels => ({ data: c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height });
  const big = draw(STAND_PX), blob = await new Promise<Blob | null>(r => big.toBlob(r, 'image/png')); if (!blob) throw new Error('blob');
  await pause();
  return { url: URL.createObjectURL(blob), shape: standShape(read(big), readEdge(read(draw(120)))), rect: rot % 180 ? standRect(h, w) : standRect(w, h) };
}

/** The house entrance with the stand in it. The drawing is made of numbers and picture addresses only. */
function Scene({ art, plan, flat, label }: { art: string; plan: StandShape; flat?: boolean; label: string }) {
  const html = useMemo(() => (flat ? standFlatSvg({ art, plan }) : standSceneSvg({ photo: img('stand-door.webp'), art, plan })), [art, plan, flat]);
  return <div className={`cp-stage stand ${flat ? 'flat' : ''}`} role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** One of the shop's own designs, shown at the door: nothing to upload. */
export function ReadyStand({ picture: name }: { picture: string }) {
  const { t } = useLang(), [l, setL] = useState<Look | null>(null);
  useEffect(() => { let live = true, url = ''; setL(null); void picture(img(name)).then(i => look({ image: i, w: i.naturalWidth, h: i.naturalHeight, vector: true }, 0)).then(x => { url = x.url; if (live) setL(x); else URL.revokeObjectURL(url); }).catch(() => undefined); return () => { live = false; if (url) URL.revokeObjectURL(url); }; }, [name]);
  return <div className="cp"><Visual kind="design">{l ? <Scene art={l.url} plan={l.shape ?? l.rect} label={t('The design at the door', 'التصميم عند الباب')} /> : <div className="cp-stage stand wait"><img src={img('stand-door.webp')} alt="" /></div>}</Visual></div>;
}

/** Door stands: the customer's picture or frame, cut to its own shape, at the door and flat with its cut line. What is approved here is what is cut. */
export default function StandPreview({ onChange }: { onChange: (a: StandArt) => void }) {
  const { t } = useLang();
  const [file, setFile] = useState<{ name: string; uploadId: string; local?: string } | null>(null);
  const [src, setSrc] = useState<Source | null>(null), [l, setL] = useState<Look | null>(null);
  const [rot, setRot] = useState<StandTurn>(0), [rect, setRect] = useState(false), [view, setView] = useState<'door' | 'flat'>('door'), [ok, setOk] = useState(false), [err, setErr] = useState(''), [bad, setBad] = useState(false);
  const input = useRef<HTMLInputElement>(null), asked = useRef(new Set<string>()), get = useUploads(), up = file && get(file.uploadId), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const choose = (f: File) => {
    if (!TYPES.includes(extOf(f.name))) { setErr(t('We can’t show this type. Use PDF, AI, PNG or JPG, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع. استخدم PDF أو AI أو PNG أو JPG، أو اختر «أرفعه لاحقاً».')); return; }
    if (f.size > Math.min(60, UPLOAD_MAX_MB) * 1048576) { setErr(t(`The file is larger than ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. Choose “Upload it later”.`, `الملف أكبر من ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); setBad(false); setOk(false); setSrc(null); setL(null); setRot(0); setRect(false);
    setFile({ name: f.name, uploadId: beginUpload(f), local: LOCAL.includes(extOf(f.name)) ? URL.createObjectURL(f) : undefined });
  };
  // pictures open here at once; PDF, AI and TIFF are drawn by the server, by the code that makes the print file
  useEffect(() => {
    if (!file || src || bad || asked.current.has(file.uploadId)) return;
    const id = file.uploadId, done = (s: Source) => { if (alive.current) setFile(now => { if (now?.uploadId === id) setSrc(s); return now; }); }, fail = () => { if (alive.current) setFile(now => { if (now?.uploadId === id) setBad(true); return now; }); };
    if (file.local) { asked.current.add(id); void picture(file.local).then(i => done({ image: i, w: i.naturalWidth, h: i.naturalHeight, vector: false })).catch(fail); return; }
    if (up?.status !== 'done' || !up.key) return;
    asked.current.add(id);
    const ask = (left: number): Promise<void> => api.post<{ w: number; h: number; vector: boolean; image: string }>('/uploads/card-preview', { key: up.key, token: up.token }).then(async r => done({ image: await picture(r.image), w: r.w, h: r.h, vector: r.vector }))
      .catch(async e => { if (left < 1 || (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429)) return fail(); await new Promise(r => window.setTimeout(r, 6000)); return ask(left - 1); });
    void ask(3);
  });
  const url = useRef('');
  useEffect(() => {
    if (!src) return; let live = true;
    void pause().then(() => look(src, rot)).then(x => { if (!live) { URL.revokeObjectURL(x.url); return; } if (url.current) URL.revokeObjectURL(url.current); url.current = x.url; setL(x); }).catch(() => { if (live) setBad(true); });
    return () => { live = false; };
  }, [src, rot]);

  const plan = l ? (rect ? l.rect : l.shape ?? l.rect) : null, shaped = !!plan?.cut;
  const dpi = src && plan && !src.vector ? Math.round((rot % 180 ? src.h : src.w) / (plan.w / 25.4)) : null, low = dpi != null && dpi < STAND_MIN_DPI;
  const error = !file ? t('Upload your design, or choose “Upload it later”.', 'ارفع تصميمك، أو اختر «أرفعه لاحقاً».') : bad ? t('The file could not be opened. Replace it to continue.', 'تعذّر فتح الملف. استبدله للمتابعة.') : !plan ? t('Wait for the design to show.', 'انتظر ظهور التصميم.')
    : low ? t('The picture is too small for this size and would print very blurry. Upload a larger one.', 'الصورة صغيرة جداً على هذا المقاس وستُطبع مشوشة. ارفع صورة أكبر.') : ok ? '' : t('Look at the shape, then tick the approval box.', 'راجع الشكل ثم ضع علامة الموافقة.');
  useEffect(() => {
    onChange({ ready: !error, error, file: file?.name, uploadId: file?.uploadId, ...(!error && plan ? { stand: { x: plan.x, y: plan.y, w: plan.w, h: plan.h, rot, ...(plan.cut ? { cut: plan.cut } : {}), approved: true as const } } : {}) });
  }, [file, plan, rot, error]);   // eslint-disable-line react-hooks/exhaustive-deps
  const turn = useCallback(() => { setOk(false); setL(null); setRot(r => ((r + 90) % 360) as StandTurn); }, []);
  const cm = (v: number) => (v / 10).toFixed(1);

  return (
    <><div className="cp">
      <Visual kind="design">{plan && l ? <>
        <Segmented label={t('View', 'العرض')} value={view} onChange={setView} options={[{ id: 'door', label: t('At the door', 'عند الباب') }, { id: 'flat', label: t('Cut line', 'خط القص') }]} />
        <Scene art={l.url} plan={plan} flat={view === 'flat'} label={t('Your design as a door stand', 'تصميمك كستاند عند الباب')} />
      </> : <div className="cp-stage stand wait"><img src={img('stand-door.webp')} alt={t('A house entrance', 'مدخل منزل')} />{file && !bad && <span role="status"><span className="spinner" />{t('Finding the cut line…', 'جارٍ تحديد خط القص…')}</span>}</div>}</Visual>
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!file ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{t('Upload your picture or frame: the board is cut to its shape', 'ارفع صورتك أو إطارك، ونقص الفوم بورد على شكله')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PDF, AI, PNG or JPG. To cut around the shape, use a clear or one-colour background.', 'PDF أو AI أو PNG أو JPG. للقص على شكل التصميم استخدم خلفية شفافة أو بلون واحد.')}</small>
        </div>
      ) : (
        <div className="cp-file">
          <div><b className="clamp1"><bdi>{file.name}</bdi></b><UploadBar id={file.uploadId} compact /></div>
          {plan && <button type="button" className="chip" onClick={turn}><RotateCw size={16} aria-hidden />{t('Turn 90°', 'تدوير 90°')}</button>}
          <button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button>
        </div>)}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {bad && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PNG or PDF and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PNG أو PDF وارفعه مرة أخرى.')}</p>}
      {plan && l && <>
        {l.shape && <Segmented label={t('Cut', 'القص')} value={rect ? 'rect' : 'shape'} onChange={v => { setOk(false); setRect(v === 'rect'); }} options={[{ id: 'shape', label: t('Around the design', 'على شكل التصميم') }, { id: 'rect', label: t('Straight rectangle', 'مستطيل') }]} />}
        <ul className="cp-checks">
          <li className="ok"><Check size={16} aria-hidden /><span>{t('Finished size', 'المقاس النهائي')}: <b className="num" dir="ltr">{cm(plan.size.w)} × {cm(plan.size.h)} cm</b></span></li>
          {!shaped && !l.shape && <li><Info size={16} aria-hidden /><span>{t('This picture has no clear background, so the board is cut as a rectangle. To cut around the shape, upload a PNG with a clear background.', 'خلفية هذه الصورة غير شفافة، لذلك ينقص اللوح مستطيلاً. للقص على الشكل ارفع PNG بخلفية شفافة.')}</span></li>}
          <li className={dpi == null || dpi >= STAND_GOOD_DPI ? 'ok' : low ? 'bad' : 'warn'}>{dpi == null || dpi >= STAND_GOOD_DPI ? <Check size={16} aria-hidden /> : low ? <AlertCircle size={16} aria-hidden /> : <Info size={16} aria-hidden />}<span>{dpi == null ? t('Print file: text and shapes print sharp.', 'ملف طباعة: النصوص والأشكال تُطبع بوضوح.') : dpi >= STAND_GOOD_DPI ? t(`${dpi} DPI: sharp at this size.`, `الدقة ${dpi} DPI، ممتازة لهذا المقاس.`) : low ? t(`${dpi} DPI: too small, it would print very blurry. Upload a larger picture.`, `الدقة ${dpi} DPI، صغيرة جداً وستُطبع مشوشة. ارفع صورة أكبر.`) : t(`${dpi} DPI: fine from a distance, a little soft up close.`, `الدقة ${dpi} DPI، مناسبة من بعيد وأقل وضوحاً من قرب.`)}</span></li>
        </ul>
      </>}
    </div>
    {file && !bad && <div className="cp"><label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!plan || low} onChange={e => setOk(e.target.checked)} /><span>{t('This is the shape I want. Cut the board along this line.', 'هذا هو الشكل المطلوب، وأوافق على قص اللوح على هذا الخط.')}</span></label></div>}</>
  );
}
