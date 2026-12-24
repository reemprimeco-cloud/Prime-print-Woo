import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { AlertCircle, Check, ChevronLeft, ChevronRight, ImagePlus, Info, RotateCw, Trash2, Upload } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { CAL, CAL_GOOD_DPI, CAL_MIN_DPI, CAL_MONTHS, calCrop, calDpi, type CalPlan } from '../../../backend/src/print/photoCal.ts';
import { UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, getUpload, retryUpload, useUploads } from './uploads';

export type CalArt = { ready: boolean; error: string; /** every month has a picture */ full?: boolean; file?: string; uploadId?: string; more?: { file: string; uploadId: string; side: 'front'; design: number }[]; months?: CalPlan };
type Turn = 0 | 90 | 180 | 270;
/** One picture: the file it is in (and its page), its size, how it is turned and what part shows. `url` is a small copy for the screen, already turned. */
type Pic = { id: string; uploadId: string; page?: number; name: string; w: number; h: number; vector: boolean; flat: string; url: string; r: Turn; z: number; x: number; y: number };
const PICTURES = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'avif'], FILES = ['pdf', 'zip'], SEND_PX = 3000, SHOW_PX = 1100, MAX_PICS = 40;
const ext = (n: string) => n.toLowerCase().split('.').pop() ?? '';
const newId = () => Math.random().toString(36).slice(2, 10);
const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('decode')); i.src = src; });
const MONTHS: [string, string][] = [['January', 'يناير'], ['February', 'فبراير'], ['March', 'مارس'], ['April', 'أبريل'], ['May', 'مايو'], ['June', 'يونيو'], ['July', 'يوليو'], ['August', 'أغسطس'], ['September', 'سبتمبر'], ['October', 'أكتوبر'], ['November', 'نوفمبر'], ['December', 'ديسمبر']];
/** Where the page is in the picture of the stand (square on to the camera, so an exact rectangle), parts of its side. */
const PAGE = { left: 25.195, top: 11.773, width: 49.61, height: 69.454 };

async function draw(i: HTMLImageElement, long: number, r: Turn, type: string, q: number): Promise<{ blob: Blob; w: number; h: number }> {
  const k = Math.min(1, long / Math.max(i.naturalWidth, i.naturalHeight)), a = Math.max(1, Math.round(i.naturalWidth * k)), b = Math.max(1, Math.round(i.naturalHeight * k)), side = r % 180 !== 0, c = document.createElement('canvas'); c.width = side ? b : a; c.height = side ? a : b;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 180); g.drawImage(i, -a / 2, -b / 2, a, b);
  const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, type, q)), out = { w: c.width, h: c.height }; c.width = c.height = 0;   // gives the memory back at once: a phone holds twelve of these
  if (!blob) throw new Error('blob'); return { blob, ...out };
}
/** The size of a picture as it is turned, and the part of it that shows. */
const turned = (p: Pic) => (p.r % 180 ? { w: p.h, h: p.w } : { w: p.w, h: p.h });
const cropOf = (p: Pic) => { const s = turned(p); return calCrop(s.w, s.h, p.z, p.x, p.y); };
const dpiOf = (p: Pic) => (p.vector ? null : calDpi(turned(p).w, cropOf(p)));

/** One page of the calendar with its picture. */
function Page({ month, pic, name }: { month: number; pic?: Pic; name: string }) {
  const c = pic && cropOf(pic), f = CAL.frame, P = CAL.page, pc = (v: number) => `${v * 100}%`;
  const at: CSSProperties = c ? { width: pc(1 / c[2]), height: pc(1 / c[3]), left: pc(-c[0] / c[2]), top: pc(-c[1] / c[3]) } : {};
  return (
    <span className="pc-page"><img src={img(`cal27/${String(month + 1).padStart(2, '0')}.webp`)} alt={name} draggable={false} loading="lazy" />
      <span className={`pc-frame ${pic ? '' : 'blank'}`} style={{ left: pc(f.x / P.w), top: pc(f.y / P.h), width: pc(f.w / P.w), height: pc(f.h / P.h) }}>{pic && <img src={pic.url} alt="" draggable={false} style={at} />}</span></span>
  );
}

/** Photo calendar: 12 pictures, one for each month, on the page exactly as it is printed. */
export default function PhotoCalendar({ onChange }: { onChange: (a: CalArt) => void }) {
  const { t } = useLang(), get = useUploads();
  const [pics, setPics] = useState<Pic[]>([]), [slots, setSlots] = useState<(string | null)[]>(() => Array(CAL_MONTHS).fill(null)), [m, setM] = useState(0);
  const [ok, setOk] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(0);
  const input = useRef<HTMLInputElement>(null), only = useRef<number | null>(null), alive = useRef(true), urls = useRef(new Set<string>()), now = useRef({ pics, slots }); now.current = { pics, slots };
  useEffect(() => { alive.current = true; const all = urls.current; return () => { alive.current = false; all.forEach(u => URL.revokeObjectURL(u)); }; }, []);
  const keep = (b: Blob) => { const u = URL.createObjectURL(b); urls.current.add(u); return u; };
  const name = (i: number) => t(...MONTHS[i]);

  /** Puts new pictures on the empty months in order, or one of them on the month it was chosen for. The rest wait in the tray. */
  const place = (add: Pic[], month: number | null) => {
    if (!alive.current || !add.length) return;
    setOk(false); setPics(x => [...x, ...add]);
    setSlots(s => { const n = [...s], list = [...add]; if (month != null) n[month] = list.shift()!.id; for (let i = 0; i < CAL_MONTHS && list.length; i++) if (!n[i]) n[i] = list.shift()!.id; return n; });
  };
  const fromPicture = async (f: File): Promise<Pic> => {
    const src = URL.createObjectURL(f);
    try {
      const i = await load(src), w = i.naturalWidth, h = i.naturalHeight, long = Math.max(w, h); if (!w || !h) throw new Error('decode');
      // a phone's 12 megapixel picture is made as large as the page can show, so twelve of them go up quickly
      const big = long > SEND_PX || !['jpg', 'jpeg', 'png'].includes(ext(f.name)) || f.size > 12 * 1048576, sent = big ? await draw(i, SEND_PX, 0, 'image/jpeg', .92) : null, shown = await draw(i, SHOW_PX, 0, 'image/jpeg', .85), flat = keep(shown.blob);
      const file = sent ? new File([sent.blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : f;
      return { id: newId(), uploadId: beginUpload(file), name: f.name, w: sent?.w ?? w, h: sent?.h ?? h, vector: false, flat, url: flat, r: 0, z: 1, x: .5, y: .5 };
    } finally { URL.revokeObjectURL(src); }
  };
  /** Each page of a PDF is a picture; the server draws them with the code that makes the print file. */
  const fromPdf = async (f: File, month: number | null) => {
    const uploadId = beginUpload(f);
    let u = getUpload(uploadId); while (u && u.status === 'uploading') { await new Promise(r => window.setTimeout(r, 250)); if (!alive.current) return; u = getUpload(uploadId); }
    if (u?.status !== 'done' || !u.key) throw new Error('upload');
    const ask = async (page: number, left = 3): Promise<{ w: number; h: number; vector: boolean; pages: number; image: string }> => {
      try { return await api.post('/uploads/card-preview', { key: u!.key, token: u!.token, page }); }
      catch (e) { if (left < 1 || (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429)) throw e; await new Promise(r => window.setTimeout(r, 5000)); return ask(page, left - 1); }
    };
    const pic = async (page: number, r: Awaited<ReturnType<typeof ask>>): Promise<Pic> => { const flat = keep((await draw(await load(r.image), SHOW_PX, 0, 'image/jpeg', .88)).blob); return { id: newId(), uploadId, page, name: `${f.name} · ${page}`, w: r.w, h: r.h, vector: true, flat, url: flat, r: 0, z: 1, x: .5, y: .5 }; };
    const one = await ask(1), n = Math.min(one.pages, 24); place([await pic(1, one)], month);
    for (let p = 2; p <= n && alive.current; p += 2) place(await Promise.all([p, p + 1].filter(q => q <= n).map(async q => pic(q, await ask(q)))), null);
  };
  const take = async (list: File[], month: number | null) => {
    setErr(''); const bad: string[] = []; let files: File[] = [];
    for (const f of list) {
      const e = ext(f.name);
      if (f.size > UPLOAD_MAX_MB * 1048576) { bad.push(f.name); continue; }
      if (e !== 'zip') { files.push(f); continue; }
      try {
        const { unzip } = await import('fflate'), data = new Uint8Array(await f.arrayBuffer());
        const got = await new Promise<Record<string, Uint8Array>>((yes, no) => unzip(data, { filter: x => PICTURES.includes(ext(x.name)) && !/(^|\/)(__MACOSX|\.)/.test(x.name) && x.originalSize < 80 * 1048576 }, (x, d) => (x ? no(x) : yes(d))));
        const inside = Object.keys(got).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, MAX_PICS).map(k => new File([got[k] as BlobPart], k.split('/').pop()!)); if (!inside.length) bad.push(f.name); files.push(...inside);
      } catch { bad.push(f.name); }
    }
    files = files.slice(0, Math.max(0, MAX_PICS - now.current.pics.length)); setBusy(b => b + files.length);
    let to = month;
    for (const f of files) {   // one at a time: a phone cannot open twelve large pictures at once
      if (!alive.current) return;
      try {
        if (ext(f.name) === 'pdf') { await fromPdf(f, to); to = null; } else if (PICTURES.includes(ext(f.name)) || f.type.startsWith('image/')) { place([await fromPicture(f)], to); to = null; } else bad.push(f.name);
      } catch { bad.push(f.name); }
      if (alive.current) setBusy(b => b - 1);
    }
    if (bad.length && alive.current) setErr(t(`Could not open: ${bad.slice(0, 4).join(', ')}. Use JPG, PNG, a PDF with a picture on each page, or a ZIP of pictures.`, `تعذّر فتح: ${bad.slice(0, 4).map(b => `\u2068${b}\u2069`).join('، ')}. استخدم JPG أو PNG أو ملف PDF كل صفحة فيه صورة، أو ملف ZIP فيه الصور.`));
  };
  const choose = (month: number | null) => { only.current = month; if (input.current) { input.current.multiple = month == null; input.current.click(); } };

  const pic = pics.find(p => p.id === slots[m]), used = useMemo(() => new Map(slots.flatMap((s, i) => (s ? [[s, i] as const] : []))), [slots]);
  /** The chosen month takes this picture; the month it came from takes the other one. */
  const give = (id: string) => { setOk(false); setSlots(s => { const n = [...s], from = n.indexOf(id), had = n[m]; if (from === m) return s; if (from >= 0) n[from] = had; n[m] = id; return n; }); };
  const patch = useCallback((id: string, p: Partial<Pic>) => { setOk(false); setPics(x => x.map(q => (q.id === id ? { ...q, ...p } : q))); }, []);
  const remove = (id: string) => { setOk(false); setSlots(s => s.map(x => (x === id ? null : x))); setPics(x => x.filter(p => p.id !== id)); };
  const turn = async (p: Pic) => { const r = ((p.r + 90) % 360) as Turn; try { const url = r ? keep((await draw(await load(p.flat), SHOW_PX, r, 'image/jpeg', .85)).blob) : p.flat; if (alive.current) patch(p.id, { r, url, x: .5, y: .5 }); } catch { /* stays as it is */ } };

  // moving the picture inside its frame
  const grab = useRef<{ x: number; y: number; px: number; py: number; w: number; h: number } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => { if (!pic) return; const c = cropOf(pic), b = e.currentTarget.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); grab.current = { x: e.clientX, y: e.clientY, px: c[0] + c[2] / 2, py: c[1] + c[3] / 2, w: b.width / c[2], h: b.height / c[3] }; };
  const move = (e: PointerEvent<HTMLDivElement>) => { const g = grab.current; if (!g || !pic) return; const c = cropOf(pic), lim = (v: number, s: number) => Math.min(1 - s / 2, Math.max(s / 2, v)); patch(pic.id, { x: lim(g.px - (e.clientX - g.x) / g.w, c[2]), y: lim(g.py - (e.clientY - g.y) / g.h, c[3]) }); };
  const up = () => { grab.current = null; };

  const filled = slots.filter(Boolean).length, low = slots.flatMap((s, i) => { const p = pics.find(x => x.id === s), d = p && dpiOf(p); return d != null && d < CAL_MIN_DPI ? [i] : []; });
  const ups = [...new Set(pics.map(p => p.uploadId))].map(id => get(id)).filter(u => !!u), failed = ups.filter(u => u.status === 'failed' || u.status === 'toobig'), sending = ups.filter(u => u.status === 'uploading');
  const error = busy ? t('Wait for the pictures to open.', 'انتظر فتح الصور.') : filled < CAL_MONTHS ? t(`Add ${CAL_MONTHS - filled} more pictures: every month needs one.`, `باقي ${CAL_MONTHS - filled} من الصور: كل شهر يحتاج صورة.`)
    : failed.length ? t('Some pictures did not upload. Press “Try again”.', 'بعض الصور لم تُرفع. اضغط «أعد المحاولة».')
    : low.length ? t(`The picture of ${name(low[0])} is too small and would print blurry. Replace it.`, `صورة شهر ${name(low[0])} صغيرة جداً وستُطبع مشوشة. استبدلها.`) : ok ? '' : t('Look at the 12 months, then tick the approval box.', 'راجع الأشهر الـ12 ثم ضع علامة الموافقة.');
  useEffect(() => {
    if (error) { onChange({ ready: false, error, full: filled === CAL_MONTHS }); return; }
    const list = slots.map(s => pics.find(p => p.id === s)!), files = [...new Set(list.map(p => p.uploadId))], file = (id: string) => getUpload(id)?.name ?? list.find(p => p.uploadId === id)!.name;
    onChange({ ready: true, error: '', file: file(files[0]), uploadId: files[0], more: files.slice(1).map((id, i) => ({ file: file(id), uploadId: id, side: 'front' as const, design: i + 2 })),
      months: { approved: true, list: list.map(p => ({ d: files.indexOf(p.uploadId) + 1, ...(p.page && p.page > 1 ? { p: p.page } : {}), r: p.r, c: cropOf(p) })) } });
  }, [error, slots, pics]);   // eslint-disable-line react-hooks/exhaustive-deps

  const dpi = pic ? dpiOf(pic) : null, step = (d: number) => setM(x => (x + d + CAL_MONTHS) % CAL_MONTHS);
  const drop = (month: number | null) => ({ onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); const f = [...e.dataTransfer.files]; if (f.length) void take(f, f.length === 1 ? month : null); } });
  return (
    <><div className="cp pc">
      <ol className="pc-steps">
        <li><b>{t('Upload', 'الرفع')}:</b> {t('all 12 pictures at once, one PDF or ZIP with all of them, or a picture for each month.', 'اختر الصور الـ12 مرة واحدة، أو ملف PDF أو ZIP فيه كل الصور، أو صورة لكل شهر.')}</li>
        <li><b>{t('Arrange', 'التوزيع')}:</b> {t('they fill the months in order. To swap two, tap the month, then the picture.', 'تنزل الصور على الأشهر بالترتيب. للتبديل اضغط الشهر ثم الصورة.')}</li>
        <li><b>{t('Adjust', 'التعديل')}:</b> {t('move, zoom or turn each picture.', 'حرّك الصورة أو كبّرها أو دوّرها.')}</li>
        <li><b>{t('Approve', 'الاعتماد')}:</b> {t('check the 12 months on the stand, then approve. Every month needs a picture.', 'راجع الأشهر الـ12 على الستاند ثم اعتمدها. كل شهر يحتاج صورة.')}</li>
      </ol>
      <div className="pc-stage" {...drop(m)}>
        <img src={img('cal-stand.webp')} alt="" className="pc-scene" draggable={false} />
        <div className="pc-on" style={{ left: `${PAGE.left}%`, top: `${PAGE.top}%`, width: `${PAGE.width}%`, height: `${PAGE.height}%` }}><Page month={m} pic={pic} name={name(m)} /></div>
        <div className={`pc-grab ${pic ? 'on' : ''}`} style={{ left: `${PAGE.left + PAGE.width * CAL.frame.x / CAL.page.w}%`, top: `${PAGE.top + PAGE.height * CAL.frame.y / CAL.page.h}%`, width: `${PAGE.width * CAL.frame.w / CAL.page.w}%`, height: `${PAGE.height * CAL.frame.h / CAL.page.h}%` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {!pic && <button type="button" className="pc-add" onClick={() => choose(pics.length ? m : null)}><ImagePlus size={22} aria-hidden /><span>{pics.length ? t('Add a picture', 'أضف صورة') : t('Add your pictures', 'أضف صورك')}</span></button>}
        </div>
        <button type="button" className="icon-btn pc-prev" onClick={() => step(-1)} aria-label={t('Previous month', 'الشهر السابق')}><ChevronLeft size={20} className="flip" /></button>
        <button type="button" className="icon-btn pc-next" onClick={() => step(1)} aria-label={t('Next month', 'الشهر التالي')}><ChevronRight size={20} className="flip" /></button>
      </div>
      <input ref={input} type="file" hidden multiple accept={[...PICTURES.slice(0, 4), ...FILES].map(x => '.' + x).join(',') + ',image/jpeg,image/png'} onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void take(f, only.current); }} />
      {pic ? (
        <div className="pc-tools">
          <b>{name(m)}</b>
          <label className="pc-zoom"><span>{t('Zoom', 'تكبير')}</span><input type="range" min={1} max={4} step={.02} value={pic.z} onChange={e => { const c = cropOf(pic); patch(pic.id, { z: Number(e.target.value), x: c[0] + c[2] / 2, y: c[1] + c[3] / 2 }); }} /></label>
          <button type="button" className="chip" onClick={() => void turn(pic)}><RotateCw size={16} aria-hidden />{t('Turn', 'تدوير')}</button>
          <button type="button" className="linkbtn" onClick={() => choose(m)}>{t('Replace', 'استبدال')}</button>
          <button type="button" className="linkbtn" onClick={() => remove(pic.id)}><Trash2 size={15} aria-hidden />{t('Remove', 'حذف')}</button>
          <small className="muted">{t('Drag the picture to move it inside its place.', 'اسحب الصورة لتحريكها داخل مكانها.')}</small>
          {dpi != null && dpi < CAL_GOOD_DPI && <small className={dpi < CAL_MIN_DPI ? 'field-err' : 'warn-t'}><Info size={14} aria-hidden />{dpi < CAL_MIN_DPI ? t(`Too small to print clearly (${dpi} DPI). Use a larger picture or zoom out.`, `صغيرة جداً للطباعة بوضوح (${dpi} DPI). استخدم صورة أكبر أو صغّر التكبير.`) : t(`May print a little soft (${dpi} DPI).`, `قد تُطبع أقل وضوحاً (${dpi} DPI).`)}</small>}
        </div>) : null}
      <div className="pc-bar" {...drop(null)}>
        <div><b>{t('12 pictures, one for each month', '12 صورة، لكل شهر صورة')}</b><small className="muted">{t('JPG, PNG, PDF or ZIP', 'JPG أو PNG أو PDF أو ZIP')}</small></div>
        <button type="button" className={`btn sm ${filled < CAL_MONTHS ? 'primary' : 'ghost'}`} onClick={() => choose(null)}><Upload size={16} aria-hidden />{pics.length ? t('Add more', 'أضف المزيد') : t('Choose pictures', 'اختر الصور')}</button>
      </div>
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      <p className="pc-count" role="status">{busy ? <><span className="spinner" />{t(`Opening ${busy} files…`, `جارٍ فتح ${busy} من الملفات…`)}</> : filled === CAL_MONTHS ? <><Check size={16} aria-hidden />{t('All 12 months have a picture', 'كل الأشهر الـ12 لها صورة')}</> : <>{t(`${filled} of 12 months have a picture`, `${filled} من 12 شهراً لها صورة`)}</>}{!busy && sending.length > 0 && <small className="muted"> · {t(`uploading ${sending.length}`, `جارٍ رفع ${sending.length}`)}</small>}</p>
      {failed.length > 0 && <p className="field-err" role="alert"><AlertCircle size={14} />{t(`${failed.length} pictures did not upload.`, `${failed.length} من الصور لم تُرفع.`)} <button type="button" className="linkbtn" onClick={() => failed.forEach(u => retryUpload(u.id))}>{t('Try again', 'أعد المحاولة')}</button></p>}
      <div className="pc-months" role="listbox" aria-label={t('Months', 'الأشهر')}>{MONTHS.map((_, i) => { const p = pics.find(x => x.id === slots[i]); return (
        <button type="button" role="option" aria-selected={i === m} key={i} className={`${i === m ? 'on' : ''} ${low.includes(i) ? 'bad' : ''}`} onClick={() => setM(i)} {...drop(i)}><Page month={i} pic={p} name="" /><span>{name(i)}</span></button>); })}</div>
      {pics.length > 0 && <div className="pc-tray">
        <b className="small">{t(`Picture for ${name(m)}`, `صورة شهر ${name(m)}`)}</b> <small className="muted">{t('Tap a month above, then the picture you want for it. The two pictures swap places.', 'اضغط الشهر في الأعلى، ثم الصورة التي تريدها له، وتتبادل الصورتان مكانهما.')}</small>
        <div>{pics.map(p => { const at = used.get(p.id); return <button type="button" key={p.id} className={at === m ? 'on' : ''} onClick={() => give(p.id)} aria-label={`${p.name}${at != null ? `, ${name(at)}` : ''}`}><img src={p.url} alt="" /><span className={at == null ? 'free' : ''}>{at == null ? t('Not used', 'غير مستخدمة') : name(at)}</span></button>; })}</div>
      </div>}
    </div>
    {filled === CAL_MONTHS && <div className="cp"><label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!!busy || low.length > 0 || failed.length > 0} onChange={e => setOk(e.target.checked)} /><span>{t('I checked the 12 months. Print the calendar like this.', 'راجعت صور الأشهر الـ12، وأوافق على طباعة الرزنامة بهذا الشكل.')}</span></label></div>}</>
  );
}
