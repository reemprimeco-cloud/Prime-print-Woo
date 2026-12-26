import { ProductReviews } from '../reviewBlocks';
import { isOut, leftText } from '../stockText';
import { packLine, packOf, qtyText, unitText, workDays } from '../qtyText';
import { useEffect, useMemo, useRef, useState } from 'react';
import { UPLOAD_MAX_MB, limitLabel, shrinkToHeight, sizeLabel } from '../uploadArtwork';
import { beginUpload, UploadBar } from '../uploads';
import { track } from '../../shared/track';
import { AnimatePresence, motion } from 'framer-motion';
import useEmblaCarousel from 'embla-carousel-react';
import { haptic } from '../nativeApp';
import { DesignerModal, DesignPicture, sizeKey, type DesignDone, type DesignSize } from '../designerHost';
import { AlertCircle, Check, FileDown, ChevronDown, Clock, FileCheck2, FileUp, PenTool, Share, ShieldCheck, Truck, Upload, Tag } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { betterRun, byPiece, categories, defaultSelection, readyDesign, img, MAX_PIECES, priceOf, products, type OptionValue, type Selection, fromPrice, onSale } from '../../shared/data';
import { QuoteButton, type QuoteLine } from './Quote';
import { DEEMA_MIN } from '../../shared/config';
import { A, Deema, Price, ProductCard, QtyStep, Rail, Segmented, SaleBubble } from '../ui';
import BagCalculator, { type BagResult } from '../BagCalculator';
import CardCalculator from '../CardCalculator';
import { bleedFor, cardLayout } from '../../../../backend/src/print/cardLayout.ts';
import { CARD_MIN_MM, STICKER_MIN_MM } from '../../../../backend/src/print/cardDesign.ts';
import { standLine, standSize, type StandPlan } from '../../../../backend/src/print/stand.ts';
import { facesOf } from '../../../../backend/src/print/faces.ts';
import { cupSpec } from '../../../../backend/src/print/cupMock.ts';
import CupPreview, { type CupArt } from '../CupPreview';
import PaperCupPreview from '../PaperCupPreview';
import BoxPreview from '../BoxPreview';
import NamePreview from '../NamePreview';
import { cleanName, nameKind } from '../../../../backend/src/print/nameArt.ts';
import PhotoCalendar, { type CalArt } from '../PhotoCalendar';
import { calSpec } from '../../../../backend/src/print/photoCal.ts';
import StickerPreview, { type SheetArt } from '../StickerPreview';
import { useVisualSide, useWide, VisualProvider, type VisualKind } from '../Visual';
import StandPreview, { ReadyStand, type StandArt } from '../StandPreview';
import CardPreview, { type CardArt } from '../CardPreview';
import UvBackground, { backgroundSpec } from '../UvBackground';
import StickerCalculator, { type StickerResult } from '../StickerCalculator';
import { useStore, type CartLine } from '../state';

const ACCEPT = ['pdf', 'ai', 'eps', 'png', 'jpg', 'jpeg', 'tif', 'tiff'];

/** The earliest date a customer can pick: today in Kuwait plus the days needed to make the product. */
const earliest = (days: number) => new Date(Date.now() + 3 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

/** The finished size of an approved door stand, for the cart. */
const standText = (p: StandPlan) => { const s = standSize(standLine(p)), c = (v: number) => (v / 10).toFixed(1); return { en: `${c(s.w)} × ${c(s.h)} cm`, ar: `${c(s.w)} × ${c(s.h)} سم` }; };

/** Plain text with paragraphs and bullets (never HTML). */
/** Long description: plain text. Blank line = new block; "**Title**" (or a line ending in ":") = a small heading; lines starting with "-", "•" or "·" = bullets; "1." = numbered steps. */
function Rich({ text }: { text: string }) {
  const BULLET = /^[-•·▪*]\s+/, NUM = /^\d+[.)]\s+/;
  const lines = text.split('\n').map(l => l.trim());
  const out: JSX.Element[] = []; let list: { ordered: boolean; items: string[] } | null = null, para: string[] = [];
  const flush = () => {
    if (list) { const L = list; out.push(L.ordered ? <ol key={out.length}>{L.items.map((x, i) => <li key={i}>{x}</li>)}</ol> : <ul key={out.length}>{L.items.map((x, i) => <li key={i}>{x}</li>)}</ul>); list = null; }
    if (para.length) { out.push(<p key={out.length}>{para.join(' ')}</p>); para = []; }
  };
  for (const l of lines) {
    if (!l) { flush(); continue; }
    const head = /^\*\*(.+?)\*\*:?$/.exec(l);
    if (head) { flush(); out.push(<h3 key={out.length}>{head[1].replace(/:$/, '')}</h3>); continue; }
    const ordered = NUM.test(l);
    if (ordered || BULLET.test(l)) {
      if (para.length || (list && list.ordered !== ordered)) flush();
      (list ??= { ordered, items: [] }).items.push(l.replace(ordered ? NUM : BULLET, '').replace(/\*\*/g, ''));
      continue;
    }
    if (list) flush();
    para.push(l.replace(/\*\*/g, ''));
  }
  flush();
  return <div className="rich">{out}</div>;
}

function Gallery({ images, name, focus }: { images: string[]; name: string; focus?: string }) {
  const { lang } = useLang();
  const [ref, api] = useEmblaCarousel({ direction: lang === 'ar' ? 'rtl' : 'ltr' });
  const [i, setI] = useState(0);
  useEffect(() => { if (!api) return; const on = () => setI(api.selectedScrollSnap()); api.on('select', on); return () => { api.off('select', on); }; }, [api]);
  useEffect(() => { api?.reInit({ direction: lang === 'ar' ? 'rtl' : 'ltr' }); }, [api, lang]);
  useEffect(() => { if (!api || !focus) return; const k = images.indexOf(focus); if (k >= 0) api.scrollTo(k); }, [api, focus, images]);   // choosing a design shows its picture
  return (
    <div className="gallery">
      <div className="embla g-main" ref={ref}>
        <div className="embla-track">{images.map((s, k) => <div className="embla-slide" key={s}><img src={img(s, 960)} alt={k === 0 ? name : ''} decoding="async" {...(k === 0 ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const })} /></div>)}</div>
      </div>
      <div className="g-thumbs">
        {images.map((s, k) => <button key={s} type="button" className={k === i ? 'on' : ''} onClick={() => api?.scrollTo(k)} aria-label={`${k + 1}`}><img src={img(s)} alt="" /></button>)}
      </div>
    </div>
  );
}

/** The chosen size's (or paper's…) own specs: one line each, a line starting with "- " is a bullet. */
function Specs({ text }: { text: string }) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return <ul className="cfg-specs">{lines.map((l, i) => <li key={i}>{l.replace(/^[-•]\s*/, '')}</li>)}</ul>;
}

export default function ProductPage({ slug, design: wantsDesign }: { slug: string; /** came from "Design online": that way is already chosen */ design?: boolean }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = (d: string) => new Date(d).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const { add, showToast } = useStore();
  const p = products.find(x => x.slug === slug) ?? products.find(x => x.oldSlugs?.includes(slug)) ?? (slug === 'paper-bags' ? products.find(x => x.bag) : undefined) ?? products[0];
  const [sel, setSel] = useState<Selection>(() => defaultSelection(p));
  useEffect(() => { setSel(defaultSelection(p)); setArt('upload'); setFile(null); setBigFile(null); setErr(''); setDesign(null); setDraft(null); setDesigning(false); setLastPick(null); }, [p.id]);
  // an earlier link of a renamed product (for example last year's agenda): show the current link in the address bar
  useEffect(() => { if (p.slug !== slug && p.oldSlugs?.includes(slug)) history.replaceState(history.state, '', `#/product/${p.slug}`); }, [p.slug, slug]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [design, setDesign] = useState<DesignDone | null>(null);   // Prime Designer: the approved design
  const [draft, setDraft] = useState<DesignDone | null>(null), [turn, setTurn] = useState(0);   // saved in the editor but not approved; reopened where it was left
  const [designing, setDesigning] = useState(false);
  useEffect(() => { track('ViewContent', { content_ids: [String(p.id)], content_name: p.name.en, content_type: 'product', currency: 'KWD', value: fromPrice(p) }); }, [p.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [openOpt, setOpenOpt] = useState<string | null>(null);
  const [lastPick, setLastPick] = useState<string | null>(null);   // the option picked last: its picture shows in the gallery
  const [moreQty, setMoreQty] = useState(false);
  useEffect(() => { setOpenOpt(null); setMoreQty(false); }, [p.id]);
  const kind = p.kind ?? 'variable';
  const single = kind !== 'variable';          // simple and digital: one price, no options, no artwork
  const [qty1, setQty1] = useState(1);
  useEffect(() => { setQty1(1); }, [p.id]);
  const isBag = !!p.bag || p.slug === 'paper-bags';
  const [bag, setBag] = useState<BagResult | null>(null);
  const calc = p.calc;
  const [st, setSt] = useState<StickerResult | null>(null);
  // `was`: the same choice without the sale (equal to the total when nothing is on sale)
  const price0 = useMemo(() => {
    if (single) { const n = p.price ?? p.tiers[0]?.[1] ?? 0, u = onSale(p, n); return { base: n, was: Math.round(n * qty1 * 1000) / 1000, total: Math.round(u * qty1 * 1000) / 1000, unit: u, qty: qty1, lines: [] as { label: string; value: string; delta: number }[] }; }
    if (calc && st) { const total = onSale(p, st.total); return { base: st.total, was: st.total, total, unit: st.qty ? total / st.qty : st.unit, qty: st.qty, lines: st.spec.map(v => ({ label: '', value: v, delta: 0 })) } };
    if (!isBag || !bag) return priceOf(p, sel);
    const { w, h, d } = bag.input, bagTotal = onSale(p, bag.total);
    return { base: bag.setup, was: bag.total, total: bagTotal, unit: bag.qty ? bagTotal / bag.qty : bag.unit, qty: bag.qty, lines: [
      { label: 'Size', value: `${w} × ${h} × ${d} cm`, delta: 0 },
      { label: 'Paper', value: bag.paper.label.en, delta: 0 },
      { label: 'Handle', value: bag.handle.label.en, delta: 0 },
    ] };
  }, [p, sel, isBag, bag, calc, st, single, qty1]);

  // extra fields (custom text, event date, add-ons with a price): the fee of what is picked is added to the total
  const [ex, setEx] = useState<Record<string, string | string[]>>({});
  useEffect(() => { setEx({}); }, [p.id]);
  const fields = (p.extras ?? []).filter(f => f.type !== 'note');
  const picked = fields.flatMap(f => (f.type === 'choice' || f.type === 'multi') ? ([] as string[]).concat(ex[f.key] ?? []).map(k => ({ f, o: f.options?.find(o => o.key === k) })).filter((x): x is { f: typeof f; o: NonNullable<typeof x.o> } => !!x.o) : []);
  const extrasFee = Math.round(picked.reduce((s, x) => s + x.o.price, 0) * 1000) / 1000;
  const price = extrasFee ? { ...price0, was: Math.round((price0.was + extrasFee) * 1000) / 1000, total: Math.round((price0.total + extrasFee) * 1000) / 1000, lines: [...price0.lines, ...picked.map(x => ({ label: tx(x.f.label), value: x.o.label as never, delta: x.o.price }))] } : price0;
  const filled = (f: (typeof fields)[number]) => { const v = ex[f.key]; return Array.isArray(v) ? v.length > 0 : !!v?.trim(); };
  const nameField = p.nameArt?.field, nameBad = !!nameField && !['ar', 'en', 'empty'].includes(nameKind(String(ex[nameField] ?? '')));
  const exClean = Object.fromEntries(fields.filter(filled).map(f => [f.key, f.key === nameField ? cleanName(ex[f.key] as string) : ex[f.key]!]));
  const extraSpec = fields.filter(filled).flatMap(f => {
    const v = ex[f.key]!;
    if (f.type === 'choice' || f.type === 'multi') return ([] as string[]).concat(v).map(k => f.options?.find(o => o.key === k)).filter(Boolean).map(o => ({ en: `${f.label.en}: ${o!.label.en}`, ar: `${f.label.ar}: ${o!.label.ar}` }));
    return [{ en: `${f.label.en}: ${v as string}`, ar: `${f.label.ar}: ${v as string}` }];
  });
  useEffect(() => { const m = [p.upload !== false && 'upload', p.designer && 'designer', p.later !== false && 'later'].filter(Boolean) as CartLine['artwork']['kind'][]; setArt(wantsDesign && m.includes('designer') ? 'designer' : p.allowArtwork && !p.cup && !p.wrap && m.includes('later') ? 'later' : m[0] ?? 'later'); }, [p.id, wantsDesign, p.allowArtwork, p.cup, p.wrap, p.upload, p.designer, p.later]);   // the first way offered; sending a design is optional for allowArtwork products

  const [art, setArt] = useState<CartLine['artwork']['kind']>('upload');
  const [file, setFile] = useState<{ name: string; size: number; progress: number; blob?: File; resized?: { from: number; to: number; px: number }; uploadId?: string } | null>(null);
  const [cardArt, setCardArt] = useState<CardArt | null>(null);   // tags and bookmarks: the design placed on the shape and approved
  const [cupArt, setCupArt] = useState<CupArt | null>(null);   // printed cups: the design placed on the cup and approved
  const [sheetArt, setSheetArt] = useState<SheetArt | null>(null);   // sticker sheets: the cut lines found and approved
  const [standArt, setStandArt] = useState<StandArt | null>(null);   // door stands: the shape found and approved
  const [calArt, setCalArt] = useState<CalArt | null>(null);   // photo calendar: the 12 pictures placed and approved
  const [uvBg, setUvBg] = useState<boolean | undefined>(undefined);   // UV DTF: with the background or without; the customer has to say
  const [uvAsk, setUvAsk] = useState(false);
  const [colourOk, setColourOk] = useState(false), [colourAsk, setColourAsk] = useState(false);
  useEffect(() => { setColourOk(false); setColourAsk(false); }, [p.id]);
  const [bigFile, setBigFile] = useState<{ name: string; size: number } | null>(null);   // too large to upload: it will come by email or WhatsApp after ordering
  const [err, setErr] = useState('');
  const [specs, setSpecs] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const accept = async (f0: File) => {
    let f = f0;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    const nm = `\u2068${f.name}\u2069`; // isolate the file name so it never scrambles Arabic text
    if (!ACCEPT.includes(ext)) { setErr(t(`${nm} can’t be used: ${ext ? `.${ext} files are` : 'this file type is'} not supported. Upload a PDF, AI, EPS, TIFF, PNG or JPG.`, `تعذّر استخدام ${nm}: ${ext ? `ملفات .${ext} غير مدعومة` : 'نوع الملف غير مدعوم'}. ارفع ملف PDF أو AI أو EPS أو TIFF أو PNG أو JPG.`)); return; }
    // POP box layouts print 37 cm tall: shrink bigger pictures here, in the phone, before anything is uploaded
    let resized: { from: number; to: number; px: number } | undefined;
    if (p.printPrep === 'pop_box') {
      setErr(''); setBigFile(null); setFile({ name: f.name, size: f.size, progress: 0 });
      const r = await shrinkToHeight(f);
      if (r.to) { resized = { from: f.size, to: r.file.size, px: r.to[1] }; f = r.file; }
    }
    if (f.size > UPLOAD_MAX_MB * 1048576) { setErr(''); setFile(null); setBigFile({ name: f.name, size: f.size }); setArt('later'); return; }   // too large: switch to send-later by email or WhatsApp
    setErr(''); setBigFile(null);
    setFile({ name: f.name, size: f.size, progress: 100, blob: f, resized, uploadId: beginUpload(f) });   // the upload starts now, while they shop   // the file itself is sent with the order, right after checkout
  };

  // the ways to give the design that this product offers (back office › Customer design)
  const setOf = !!(st?.api?.sticker as { set?: string } | undefined)?.set && !!calc;   // a ready sheet of stickers: it is uploaded, not designed here
  const modes = ([p.upload !== false && 'upload', p.designer && !setOf && 'designer', p.later !== false && 'later'].filter(Boolean)) as CartLine['artwork']['kind'][];
  // a pre-order says its day for as long as that is later than the usual working days
  const readyDay = p.readyOn && Date.parse(`${p.readyOn}T18:00:00+03:00`) > Date.now() + p.turnaround * 86400_000 ? new Date(`${p.readyOn}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long' }) : '';
  useEffect(() => { if (setOf && art === 'designer') setArt(p.upload !== false ? 'upload' : 'later'); }, [setOf]);   // eslint-disable-line react-hooks/exhaustive-deps
  const ready = readyDesign(p, sel as Record<string, string>);   // one of our own designs was chosen
  const noFile = ready || (single && !p.allowArtwork) || !!p.readyMade || !modes.length;   // ready-made designs are bought as they are
  // the size the designer works at: the sticker / die-cut calculator's width, height (cm) and shape
  const dz = (st?.api?.sticker ?? st?.api?.diecut) as { w?: number; h?: number; shape?: string } | undefined;
  const designSize: DesignSize | null = dz && Number(dz.w) > 0 && Number(dz.h) > 0 ? { template: 'sticker', wMm: Math.round(Number(dz.w) * 100) / 10, hMm: Math.round(Number(dz.h) * 100) / 10, shape: String(dz.shape ?? 'rectangle') } : null;
  const waiting = !!draft && !!designSize && draft.size === sizeKey(designSize) && !(design && design.size === draft.size);   // designed, still to be approved
  const designOk = !!design && !!designSize && design.size === sizeKey(designSize);   // a new size needs a new design
  const dc = st?.api?.diecut as { w?: number; h?: number; shape?: string; sides?: string; hole?: boolean } | undefined;
  const onePiece = (p.calc === 'paper_sticker' || p.calc === 'pp_sticker') && !setOf && !!dz && !!st?.valid;   // paper and PP stickers by the piece: shown on their shape with the cut line
  // tags and bookmarks have one size; a die-cut card is previewed at the size and shape entered, from 2 cm up to what fits the sheet
  const flat = p.faces ? facesOf(p.faces, sel as Record<string, string>) : null;   // business cards: the size and the sides come from the choices above
  const cardSize = p.card ?? (flat ? { shape: 'rectangle', w: flat.w, h: flat.h } : p.calc === 'diecut_cards' && dc && st?.valid && Math.min(Number(dc.w), Number(dc.h)) * 10 >= CARD_MIN_MM && cardLayout({ w: Number(dc.w) * 10, h: Number(dc.h) * 10, bleed: bleedFor('') }, 1) ? { shape: String(dc.shape), w: Math.round(Number(dc.w) * 100) / 10, h: Math.round(Number(dc.h) * 100) / 10 } : onePiece && Math.min(Number(dz!.w), Number(dz!.h)) * 10 >= STICKER_MIN_MM ? { shape: String(dz!.shape ?? 'rectangle'), w: Math.round(Number(dz!.w) * 100) / 10, h: Math.round(Number(dz!.h) * 100) / 10 } : null);
  const onCup = !!p.cup && art === 'upload', onWrap = !!p.wrap && art === 'upload', onBox = !!p.box && art === 'upload', onStand = !!p.stand && !ready && art === 'upload', onCal = !!p.photoCal && art === 'upload', onSheet = setOf && art === 'upload';
  const onCard = !!cardSize && art === 'upload', uvFile = p.calc === 'uv_dtf' && !noFile && art !== 'designer';
  const canAdd = noFile || (onCal ? !!calArt?.ready : onSheet ? !!sheetArt?.ready : onStand ? !!standArt?.ready : onCup ? !!cupArt?.ready : onCard || onWrap || onBox ? !!cardArt?.ready : art === 'designer' ? designOk : art !== 'upload' || (file && file.progress >= 100));
  // designs shown on the product: the customer accepts that print and screen colours differ, before the cart
  const placed = onCal ? calArt : onSheet ? sheetArt : onStand ? standArt : onCup ? cupArt : onCard || onWrap || onBox ? cardArt : null, colourNote = !noFile && !!placed && (canAdd || !!placed.file), colourMiss = colourNote && !!canAdd && !colourOk;
  const askColour = () => { setErr(''); setColourAsk(true); document.getElementById('colour-ok')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  const onAdd = () => {
    const miss = fields.find(f => f.required && !filled(f));
    if (miss) { setErr(t(`Please fill in: ${miss.label.en}`, `يرجى تعبئة: ${miss.label.ar}`)); document.getElementById(`ex-${miss.key}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (nameBad) { setErr(t('Correct the name first.', 'صحّح الاسم أولاً.')); document.getElementById('studio')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    if (single) {
      if (p.allowArtwork && !canAdd) { setErr(onCal ? calArt?.error ?? '' : onCup ? cupArt?.error ?? '' : onWrap ? cardArt?.error ?? '' : t('Upload your file first, or choose “Send it later”.', 'ارفع ملفك أولاً، أو اختر «أرسله لاحقاً».')); window.setTimeout(() => document.getElementById(onCal ? 'studio-err' : 'artwork')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); return; }
      if (colourMiss) { askColour(); return; }
      const cup = onCup ? cupArt?.cup : undefined, wrap = onWrap ? cardArt : null;
      add(p, sel, onCal && calArt ? { kind: 'upload', file: calArt.file, uploadId: calArt.uploadId, more: calArt.more } : cup && cupArt ? { kind: 'upload', file: cupArt.file, uploadId: cupArt.uploadId, back: cupArt.back, more: cupArt.more } : wrap ? { kind: 'upload', file: wrap.file, uploadId: wrap.uploadId } : p.allowArtwork ? (art === 'later' && bigFile ? { kind: 'later', file: bigFile.name, tooBig: bigFile.size } : { kind: art, file: file?.name, blob: art === 'upload' ? file?.blob : undefined, designId: art === 'designer' ? design?.id : undefined, uploadId: art === 'upload' ? file?.uploadId : undefined }) : { kind: 'later' }, { total: price.total, qty: qty1, spec: [...extraSpec, ...(onCal ? calSpec().map(x => ({ en: `${x.group.en}: ${x.value.en}`, ar: `${x.group.ar}: ${x.value.ar}` })) : []), ...(cup ? cupSpec(cup, qty1 * p.cup!.pieces).map(x => ({ en: `${x.group.en}: ${x.value.en}`, ar: `${x.group.ar}: ${x.value.ar}` })) : [])], api: { ...(Object.keys(exClean).length ? { extras: exClean } : {}), ...(cup ? { cup } : {}), ...(onCal && calArt?.months ? { months: calArt.months } : {}), ...(wrap?.design ? { design: wrap.design } : {}) } });
      showToast(t('Added to cart', 'أُضيف إلى السلة')); return;
    }
    if (calc && st && !st.valid) { setErr(st.error); return; }
    if (isBag && bag && !bag.valid) { setErr(t('Check the bag size: it is outside the limits.', 'راجع مقاس الكيس، فهو خارج الحدود المسموحة.')); return; }
    if (!canAdd && art === 'designer' && waiting) { setErr(''); setDesigning(true); return; }   // the button says "Approve your design"
    if (!canAdd) {
      setErr(onSheet ? sheetArt?.error ?? '' : onStand ? standArt?.error ?? '' : onCard || onBox ? cardArt?.error ?? '' : art === 'designer' ? t('Design it and approve it first, then add it to the cart.', 'صمّمه واعتمده أولاً، ثم أضفه إلى السلة.') : t('Upload your file first, or choose “Design it online” or “Send it later”.', 'ارفع ملفك أولاً، أو اختر «صمّمه أونلاين» أو «أرسله لاحقاً».'));
      window.setTimeout(() => document.getElementById(studio && art === 'upload' ? 'studio-err' : 'artwork')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);
      return;
    }
    if (colourMiss) { askColour(); return; }
    if (uvFile && uvBg === undefined) { setErr(''); setUvAsk(true); document.getElementById('uv-bg')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
    add(p, sel, ready ? { kind: 'later' } : onSheet && sheetArt ? { kind: 'upload', file: sheetArt.file, uploadId: sheetArt.uploadId } : onStand && standArt ? { kind: 'upload', file: standArt.file, uploadId: standArt.uploadId } : (onCard || onBox) && cardArt ? { kind: 'upload', file: cardArt.file, uploadId: cardArt.uploadId, back: cardArt.back, sides: cardArt.sides, top: cardArt.top, base: cardArt.base } : p.readyMade ? { kind: 'later' } : art === 'later' && bigFile ? { kind: 'later', file: bigFile.name, tooBig: bigFile.size } : { kind: art, file: file?.name, blob: art === 'upload' ? file?.blob : undefined, designId: art === 'designer' ? design?.id : undefined, uploadId: art === 'upload' ? file?.uploadId : undefined }, isBag && bag ? { total: price0.total, qty: bag.qty, spec: price.lines.map(l => l.value), api: { bag: { w: bag.input.w, h: bag.input.h, d: bag.input.d, paper: bag.input.paper, handle: bag.input.handle } } } : calc && st ? { total: price0.total, qty: st.qty, spec: uvFile ? [...st.spec, backgroundSpec(!!uvBg)] : st.spec, api: uvFile ? { ...st.api, sticker: { ...(st.api.sticker as object), background: !!uvBg } } : onSheet && sheetArt?.approved ? { ...st.api, sticker: { ...(st.api.sticker as object), approved: true } } : onCard && cardArt?.design ? { ...st.api, design: cardArt.design } : st.api } : Object.keys(exClean).length || ((onBox || onCard) && cardArt?.design) || (onStand && standArt?.stand) ? { total: price.total, qty: price.qty, spec: [...price0.lines.map(l => l.value), ...extraSpec, ...(onStand && standArt?.stand ? [standText(standArt.stand)] : [])], api: { options: Object.fromEntries(Object.entries(sel).filter(([k]) => k !== 'qty')), ...(Object.keys(exClean).length ? { extras: exClean } : {}), ...((onBox || onCard) && cardArt?.design ? { design: cardArt.design } : {}), ...(onStand && standArt?.stand ? { stand: standArt.stand } : {}) } } : undefined);
    showToast(t('Added to cart', 'أُضيف إلى السلة'));
  };

  // no price yet: the product, or this combination of choices (a variable product priced by its choices)
  const quoteMode = !!(isBag && bag?.quote) || !!p.noPrice || (!single && !calc && !isBag && price.total <= 0);
  const specTxt = price.lines.map(l => tx(l.value)).join(' · ');
  // a quote asked for on the site: the choices made here go with it, the price comes back with a link to pay
  const { qty: _q, ...picks } = sel as Record<string, string>;
  const out = isOut(p), left = leftText(p, t), most = Math.min(MAX_PIECES, p.stockQty ?? MAX_PIECES);   // counted stock: no more than what is left
  const packTxt = p.noPrice ? '' : packLine(lang, p, money(price.unit));
  const unitLine = p.noPrice ? '' : unitText(lang, p, price.qty, money(price.unit));
  const quoteLine: QuoteLine = { productId: p.id, qty: Math.max(1, price.qty || 1), ...(calc ? (st?.api ?? {}) : isBag && bag ? { bag: { w: bag.input.w, h: bag.input.h, d: bag.input.d, paper: bag.input.paper, handle: bag.input.handle } } : single ? {} : { options: picks }), ...(Object.keys(exClean).length ? { extras: exClean } : {}) };

  // ready-made designs: one picture per design, shown as cards and in the gallery
  const designGroup = p.readyMade ? p.options.find(o => o.values.length >= 2 && o.values.some(v => v.image)) : undefined;
  const designImages = designGroup ? designGroup.values.map(v => v.image).filter((x): x is string => !!x) : [];
  const valueImages = [...new Set(p.options.flatMap(o => (o === designGroup ? [] : o.values.map(v => v.image).filter((x): x is string => !!x))))];
  const pickedGroup = p.options.find(o => o.id === lastPick) ?? designGroup;
  const chosenImage = pickedGroup?.values.find(v => v.id === sel[pickedGroup.id])?.image;
  const related = products.filter(x => x.id !== p.id && x.status === 'published' && (x.cat === p.cat || x.sold > 400)).slice(0, 6);

  const cat = categories.find(c => c.id === p.cat), top = cat?.parent ? categories.find(c => c.id === cat.parent) : undefined;
  const trail = [top, cat].filter((c): c is NonNullable<typeof c> => !!c);
  const deemaHint = price.total >= DEEMA_MIN ? t(`Or 4 payments of ${money(price.total / 4)} with Deema, without interest.`, `أو 4 دفعات بقيمة ${money(price.total / 4)} مع ديما بدون فوائد.`) : t(`Orders of ${money(DEEMA_MIN)} or more can be split into 4 payments with Deema, without interest.`, `الطلبات من ${money(DEEMA_MIN)} فأكثر يمكن تقسيمها على 4 دفعات مع ديما بدون فوائد.`);
  const better = betterRun(p, sel);
  const saleNote = price.total < price.was && <p className="sale-end"><Tag size={14} />{p.sale?.endsOn ? t(`Sale ends ${date(`${p.sale.endsOn}T12:00:00Z`)}`, `ينتهي العرض ${date(`${p.sale.endsOn}T12:00:00Z`)}`) : t('On sale now', 'عرض خاص الآن')}</p>;

  const studio = !!p.nameArt || !noFile && modes.includes('upload') && !!(p.cup || p.wrap || p.box || p.stand || p.photoCal || cardSize || setOf);   // the design is shown on the product, in a wide part of its own under the options
  const help = kind !== 'digital' && <div className="pdp-help">
            {!quoteMode && <p className="small muted only-m">{deemaHint}</p>}
          </div>;

  // on a wide screen the picture stays beside the options and follows the work: the sheet while the size and quantity change, the design while it is placed
  const bench = kind !== 'digital' && !p.box && !p.photoCal && !p.nameArt && (studio || ready || !!calc);
  const { side, slot, there } = useVisualSide(), wide = useWide(), [look, setLook] = useState<'photos' | VisualKind>('photos');
  const sized = calc && st ? JSON.stringify([st.qty, dz, (st.api?.sticker as { set?: string; lay?: string } | undefined)?.lay]) : '', was = useRef({ id: p.id, sized: '' });
  useEffect(() => { const w = was.current; if (w.id !== p.id) { was.current = { id: p.id, sized }; setLook('photos'); return; } if (w.sized && sized && w.sized !== sized) setLook('sheet'); if (sized) w.sized = sized; }, [p.id, sized]);
  const drawn = (onSheet ? sheetArt?.uploadId : onCard || onWrap ? cardArt?.uploadId : onCup ? cupArt?.uploadId : onStand ? standArt?.uploadId : '') ?? '';
  useEffect(() => { if (drawn) setLook('design'); }, [drawn]);
  const atDoor = ready && !!p.stand;   // one of our own stands: shown at the door from the start
  useEffect(() => { if (atDoor) setLook('design'); }, [atDoor, p.id]);
  const looks = ([['photos', t('Photos', 'الصور')], there.design > 0 && ['design', atDoor ? t('At the door', 'عند الباب') : t('Your design', 'تصميمك')], there.sheet > 0 && ['sheet', t('On the sheet', 'توزيع الشيت')]] as (false | [typeof look, string])[]).filter((x): x is [typeof look, string] => !!x);
  const seen = bench && wide && looks.some(x => x[0] === look) ? look : 'photos';

  return (
    <VisualProvider value={bench ? side : null}>
    <div className="wrap page">
      <nav className="crumbs" aria-label="Breadcrumb"><A to="">{t('Home', 'الرئيسية')}</A><span>/</span><A to="shop">{t('Shop', 'المتجر')}</A>{trail.map(c => <span key={c.id} className="crumb"><span>/</span> <A to={`shop/${c.id}`}>{tx(c.name)}</A></span>)}<span>/</span><span>{tx(p.name)}</span></nav>
      <div className={`pdp ${bench ? 'bench' : studio || ready ? 'studio' : ''}`}>
        <div className="pdp-media">
          {bench && wide && looks.length > 1 && <Segmented label={t('What to show', 'ماذا تعرض')} value={seen} onChange={setLook} options={looks.map(([id, label]) => ({ id, label }))} />}
          <div className="vis-photos" hidden={seen !== 'photos'}><Gallery images={[...new Set([...designImages, ...p.images, ...valueImages])]} name={tx(p.name)} focus={chosenImage} /><SaleBubble p={p} /></div>
          {bench && <><div className="vis-slot design" ref={slot.design} hidden={seen !== 'design'} /><div className="vis-slot nesting" ref={slot.sheet} hidden={seen !== 'sheet'} /></>}
        </div>

        <div className="pdp-main">
          {p.badge && <span className="badge static">{tx(p.badge)}</span>}
          <div className="pdp-title"><h1>{tx(p.name)}</h1><ShareButton title={tx(p.name)} slug={p.slug} /></div>
          {saleNote}
          <p className="lead muted">{tx(p.short)}</p>
          <ul className="pdp-meta">
            {out ? <li className="out"><AlertCircle size={16} />{t('Sold out for now', 'غير متوفر حالياً')}</li> : kind !== 'digital' && <li><Clock size={16} />{readyDay ? t(`Pre-order: ready by ${readyDay}`, `طلب مسبق: جاهز بتاريخ ${readyDay}`)  : !p.turnaround ? (noFile ? t('In stock, ready for delivery', 'متوفر وجاهز للتوصيل') : t('Made the same day we check your file', 'يُجهَّز في نفس يوم مراجعة ملفك')) : p.proof ? t(`Ready ${workDays('en', p.turnaround)} after proof approval`, `جاهز خلال ${workDays('ar', p.turnaround)} من الموافقة على البروفة`)  : noFile ? t(`Ready within ${workDays('en', p.turnaround)}`, `جاهز خلال ${workDays('ar', p.turnaround)}`) : t(`Ready ${workDays('en', p.turnaround)} after we check your file`, `جاهز خلال ${workDays('ar', p.turnaround)} من مراجعة ملفك`)}</li>}
            {kind === 'digital' ? <li><FileDown size={16} />{t('Download right after payment', 'تحميل مباشرة بعد الدفع')}</li> : <li><Truck size={16} />{t('Delivery anywhere in Kuwait, or pick up', 'توصيل لكل مناطق الكويت، أو استلام من المحل')}</li>}
          </ul>

          <div className="opts">
            {single ? (kind === 'digital'
              ? <div className="info-card"><FileDown size={20} /><div><b>{t('Instant download', 'تحميل فوري')}</b><p className="muted small">{t(`You get the download link on the order page right after payment. Valid for ${p.digital?.expiryDays ?? 30} days, up to ${p.digital?.downloadLimit ?? 5} downloads. Nothing is printed or delivered.`, `يظهر رابط التحميل في صفحة الطلب مباشرة بعد الدفع، وهو صالح ${p.digital?.expiryDays ?? 30} يوماً وحتى ${p.digital?.downloadLimit ?? 5} مرات تحميل. لا طباعة ولا توصيل.`)}</p></div></div>
              : <div className="opt"><div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div><QtyStep value={qty1} max={Math.max(1, most)} onChange={setQty1} />{left && <p className="stock-left">{left}</p>}{packTxt && <p className="pack-line">{packTxt}</p>}</div>)
            : p.card ? <CardCalculator key={p.id} card={p.card} onChange={setSt} /> : calc ? <StickerCalculator key={p.id} model={calc} list={p.sheetList} onChange={setSt} /> : isBag ? <BagCalculator onChange={setBag} /> : <>
            <div className="cfg" role="list">
              {p.options.map(o => {
                // a ready-made design with several looks: show every look at once, so the customer sees what they can pick
                if (p.readyMade && o === designGroup) return (
                  <div className="opt" role="listitem" key={o.id}>
                    <div className="opt-h"><span>{tx(o.label)}</span></div>
                    <div className="design-grid" role="radiogroup" aria-label={tx(o.label)}>
                      {o.values.map(v => (
                        <button key={v.id} type="button" role="radio" aria-checked={sel[o.id] === v.id} className={sel[o.id] === v.id ? 'on' : ''} onClick={() => setSel(s => ({ ...s, [o.id]: v.id }))}>
                          {v.image && <img src={img(v.image)} alt="" loading="lazy" />}<span>{tx(v.label)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
                if (p.readyMade && o.values.length >= 2) return (
                  <div className="opt" role="listitem" key={o.id}>
                    <div className="opt-h"><span>{tx(o.label)}</span></div>
                    <Segmented label={tx(o.label)} value={sel[o.id]} onChange={v => { setSel(s => ({ ...s, [o.id]: v })); }}
                      options={o.values.map(v => ({ id: v.id, label: tx(v.label), hint: v.add ? `+${money(v.add, { bare: true })}` : undefined }))} />
                  </div>
                );
                const cur = tx(o.values.find(v => v.id === sel[o.id])?.label ?? '');
                if (o.values.length < 2) return <div className="cfg-row fixed" role="listitem" key={o.id}><div className="cfg-h static"><span className="cfg-l">{tx(o.label)}</span><span className="cfg-v">{cur}</span></div>{o.values[0]?.details && tx(o.values[0].details) ? <Specs text={tx(o.values[0].details)} /> : null}</div>;
                const pick = (id: string) => { setSel(s => ({ ...s, [o.id]: id })); setLastPick(o.id); };
                const hintOf = (v: OptionValue) => { const own = v.tiers?.find(x => String(x[0]) === sel.qty)?.[1]; const baseHere = p.tiers.find(x => String(x[0]) === sel.qty)?.[1] ?? 0; if (own == null && v.unit) return baseHere > 0 ? `+${money(onSale(p, v.unit), { bare: true })}` : money(onSale(p, v.unit)); return own != null ? money(onSale(p, own)) : v.add ? `${v.add < 0 ? '−' : '+'}${money(onSale(p, Math.abs(v.add)), { bare: true })}` : v.mult && v.mult > 1 ? `+${Math.round((v.mult - 1) * 100)}%` : undefined; };
                const chosen = o.values.find(v => v.id === sel[o.id]);
                const details = chosen?.details ? tx(chosen.details) : '';
                // up to 12 values: every choice on show, like "Size: A5 | A4 | A6"; pictures become swatches
                if (o.values.length <= 12) return (
                  <div className="cfg-row swatch-row" role="listitem" key={o.id}>
                    <div className="sw-h"><span className="cfg-l">{tx(o.label)}:</span> <b>{cur}</b></div>
                    <div className={`swatches ${o.values.some(v => v.image) ? 'pics' : o.values.length > 2 && o.values.some(v => tx(v.label).length > 18) ? 'long' : ''}`} role="radiogroup" aria-label={tx(o.label)}>
                      {o.values.map(v => {
                        const h = hintOf(v);
                        return (
                          <button key={v.id} type="button" role="radio" aria-checked={sel[o.id] === v.id} className={`swc ${sel[o.id] === v.id ? 'on' : ''}`} onClick={() => pick(v.id)}>
                            {v.image && <img src={img(v.image)} alt="" loading="lazy" />}
                            <span className="sw-l">{tx(v.label)}</span>
                            {h && <small className="sw-p num">{h}</small>}
                          </button>
                        );
                      })}
                    </div>
                    {details && <Specs text={details} />}
                  </div>
                );
                const open = openOpt === o.id;
                return (
                  <div className={`cfg-row ${open ? 'open' : ''}`} role="listitem" key={o.id}>
                    <button type="button" className="cfg-h" aria-expanded={open} aria-controls={`cfg-${o.id}`} onClick={() => setOpenOpt(open ? null : o.id)}>
                      <span className="cfg-l">{tx(o.label)}</span><span className="cfg-v">{cur}</span>
                      <ChevronDown size={18} className="cfg-c" aria-hidden />
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div id={`cfg-${o.id}`} className="cfg-b" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: .25, ease: [0.22, 1, 0.36, 1] }}>
                          <div>
                            <Segmented label={o.label} value={sel[o.id]} onChange={pick} options={o.values.map(v => ({ id: v.id, label: tx(v.label), hint: hintOf(v) }))} />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                    {details && <Specs text={details} />}
                  </div>
                );
              })}
              {p.options.some(o => o.values.some(v => /gsm/i.test(v.label))) && <p className="hint cfg-note">{t('gsm is paper weight: a higher number means thicker, sturdier paper.', 'gsm هو وزن الورق: كلما زاد الرقم زاد سمك الورق وصلابته.')}</p>}
            </div>

            <div className="opt">
              <div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div>
              {byPiece(p) ? <QtyStep value={Number(sel.qty) || 1} max={Math.max(1, most)} onChange={q => setSel(s => ({ ...s, qty: String(q) }))} /> : <>
              <div className={`qty-grid ${p.tiers.length === 3 ? 'three' : ''}`} role="radiogroup" aria-label={t('Quantity', 'الكمية')}>
                {p.tiers.filter(([q], i) => moreQty || i < 4 || sel.qty === String(q)).map(([q]) => {
                  const pr = priceOf(p, { ...sel, qty: String(q) });
                  const on = sel.qty === String(q);
                  return (
                    <button key={q} type="button" role="radio" aria-checked={on} disabled={p.stockQty != null && q > p.stockQty} className={on ? 'on' : ''} onClick={() => setSel(s => ({ ...s, qty: String(q) }))}>
                      <b className="num">{q.toLocaleString('en-US')}</b>
                      <span className="num">{money(pr.total)}</span>
                      <small className="num muted">{money(pr.unit, { bare: true })} / {!packOf(p) ? t('pc', 'قطعة') : p.packIn === 'carton' ? t('carton', 'كرتون') : t('pack', 'باكج')}</small>
                    </button>
                  );
                })}
              </div>
              {p.tiers.length > 4 && !moreQty && !p.tiers.slice(4).some(([q]) => sel.qty === String(q)) && (
                <button type="button" className="linkbtn qty-more" onClick={() => setMoreQty(true)}>{t(`Larger runs: ${p.tiers.slice(4).map(x => x[0].toLocaleString('en-US')).join(', ')}`, `كميات أكبر: ${p.tiers.slice(4).map(x => x[0].toLocaleString('en-US')).join('، ')}`)}</button>
              )}
              {p.anyQty && <div className="qty-any"><span>{t('Or any number', 'أو اختر أي عدد')}</span><QtyStep value={Number(sel.qty) || 1} max={Math.max(1, most)} onChange={q => setSel(s => ({ ...s, qty: String(q) }))} />
                {better && <button type="button" className="linkbtn" onClick={() => setSel(s => ({ ...s, qty: String(better.qty) }))}>{t(`${better.qty} pieces cost ${money(better.total)}: take them instead`, `${better.qty} قطعة بسعر ${money(better.total)}، خذها بدلاً من ذلك`)}</button>}</div>}
              {p.tiers.length > 1 && priceOf(p, { ...sel, qty: String(p.tiers[p.tiers.length - 1][0]) }).unit < priceOf(p, { ...sel, qty: String(p.tiers[0][0]) }).unit - .0005 && <small className="muted">{t('Bigger runs cost less per piece.', 'كلما زادت الكمية قلّ سعر القطعة.')}</small>}
              </>}
              {packTxt && <p className="pack-line">{packTxt}</p>}
              {left && <p className="stock-left">{left}</p>}
            </div>
            </>}

            {(p.extras ?? []).some(f => f.key !== nameField) && kind !== 'digital' && <div className="opt extras">
              {(p.extras ?? []).filter(f => f.key !== nameField).map(f => f.type === 'note' ? <p key={f.key} className="hint ex-note">{tx(f.label)}</p> : (
                <div className="ex-f" key={f.key} id={`ex-${f.key}`}>
                  <div className="opt-h"><span>{tx(f.label)}{f.required ? ' *' : ''}</span></div>
                  {f.type === 'text' && <input className="inp" value={(ex[f.key] as string) ?? ''} maxLength={120} onChange={e => setEx(s => ({ ...s, [f.key]: e.target.value }))} />}
                  {f.type === 'textarea' && <textarea className="inp" rows={3} value={(ex[f.key] as string) ?? ''} maxLength={600} onChange={e => setEx(s => ({ ...s, [f.key]: e.target.value }))} />}
                  {f.type === 'date' && <><input className="inp" type="date" min={earliest(f.minDays ?? 0)} value={(ex[f.key] as string) ?? ''} onChange={e => setEx(s => ({ ...s, [f.key]: e.target.value }))} />{!!f.minDays && <small className="muted">{t(`Earliest date: ${earliest(f.minDays)} (we need ${f.minDays} days to make it).`, `أقرب موعد: ${earliest(f.minDays)} (نحتاج ${f.minDays} أيام للتصنيع).`)}</small>}</>}
                  {(f.type === 'choice' || f.type === 'multi') && <div className="ex-opts" role={f.type === 'choice' ? 'radiogroup' : 'group'}>
                    {f.options?.map(o => { const cur = ([] as string[]).concat(ex[f.key] ?? []); const on = cur.includes(o.key);
                      return <button key={o.key} type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => setEx(s => ({ ...s, [f.key]: f.type === 'multi' ? (on ? cur.filter(k => k !== o.key) : [...cur, o.key]) : (on && !f.required ? '' : o.key) }))}>
                        <span>{tx(o.label)}</span>{o.price !== 0 && <small className="num">{o.price > 0 ? '+' : ''}{money(o.price, { bare: true })}</small>}</button>; })}
                  </div>}
                </div>))}
            </div>}

            {!noFile && !p.photoCal && <div className="opt" id="artwork">
              <div className="opt-h"><span>{t('Do you have a design ready?', 'هل لديك تصميم جاهز؟')}</span></div>
              <div className={`art-tabs n${modes.length}`} role="radiogroup" aria-label={t('Do you have a design ready?', 'هل لديك تصميم جاهز؟')}>
                {modes.includes('upload') && <button type="button" role="radio" aria-checked={art === 'upload'} className={art === 'upload' ? 'on' : ''} onClick={() => setArt('upload')}><FileUp size={20} /><b>{t('Upload my file', 'ارفع ملفي')}</b><small>{t('PDF, AI or image', 'PDF أو AI أو صورة')}</small></button>}
                {modes.includes('designer') && <button type="button" role="radio" aria-checked={art === 'designer'} className={art === 'designer' ? 'on' : ''} onClick={() => setArt('designer')}><PenTool size={20} /><b>{t('Design it online', 'صمّمه أونلاين')}</b><small>{t('No file? Use Prime Designer', 'لا يوجد ملف؟ استخدم Prime Designer')}</small></button>}
                {modes.includes('later') && <button type="button" role="radio" aria-checked={art === 'later'} className={art === 'later' ? 'on' : ''} onClick={() => setArt('later')}><Clock size={20} /><b>{t('Upload it later', 'أرفعه لاحقاً')}</b><small>{t('From your order page', 'من صفحة طلبك')}</small></button>}
              </div>

              {uvFile && <UvBackground id="uv-bg" value={uvBg} missing={uvAsk && uvBg === undefined} onChange={setUvBg} />}
              <AnimatePresence mode="wait" initial={false}>
                {art === 'upload' && !cardSize && !setOf && !p.cup && !p.wrap && !p.box && !p.stand && (
                  <motion.div key="up" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    {!file ? (
                      <div className={`drop ${drag ? 'over' : ''} ${err ? 'bad' : ''}`} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                        onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) accept(f); }}>
                        <Upload size={22} aria-hidden />
                        <b>{t('We check every file before printing.', 'نراجع كل ملف قبل الطباعة.')}</b>
                        <button type="button" className="btn ghost sm" onClick={() => inputRef.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
                        <small className="muted drop-hint">{t('or drop it here', 'أو اسحبه وأفلته هنا')}</small>
                        <button type="button" className="linkbtn" aria-expanded={specs} aria-controls="file-specs" onClick={() => setSpecs(!specs)}>{t('What files work?', 'ما الملفات المقبولة؟')}</button>
                        {specs && (
                          <ul id="file-specs" className="file-specs">
                            <li>{t('Best: a PDF at the product’s size, with 3 mm of extra image past the cut line on every edge (bleed).', 'الأفضل: ملف PDF بمقاس المنتج مع امتداد للتصميم 3 مم خارج خط القص من كل جهة (هامش القص).')}</li>
                            <li>{t('Colours in CMYK, 300 dpi, text converted to outlines.', 'ألوان CMYK ودقة 300 ونصوص محوّلة إلى منحنيات.')}</li>
                            <li>{t(`Also accepted: AI, EPS, TIFF, PNG and JPG, up to ${limitLabel()}.`, `نقبل أيضاً AI وEPS وTIFF وPNG وJPG حتى ${limitLabel()}.`)}</li>
                          </ul>
                        )}
                        <input ref={inputRef} type="file" hidden accept={ACCEPT.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; if (f) accept(f); }} />
                      </div>
                    ) : (
                      <div className="file-row">
                        <FileCheck2 size={22} />
                        <div><b className="clamp1">{file.name}</b><small className="muted num">{sizeLabel(file.size)} · {file.progress < 100 ? t('Preparing the file for printing…', 'جارٍ تجهيز الملف للطباعة…') : file.resized ? t(`Resized to 37 cm tall for printing (${file.resized.px} px): ${sizeLabel(file.resized.from)} → ${sizeLabel(file.resized.to)}.`, `صُغّر إلى ارتفاع 37 سم للطباعة (${file.resized.px} بكسل): ${sizeLabel(file.resized.from)} ← ${sizeLabel(file.resized.to)}.`) : t('We check every file before printing.', 'نراجع كل ملف قبل الطباعة.')}</small>
                          {file.uploadId ? <UploadBar id={file.uploadId} compact /> : <span className="bar"><i style={{ width: `${file.progress}%` }} /></span>}</div>
                        <button type="button" className="linkbtn" onClick={() => setFile(null)}>{t('Replace', 'استبدال')}</button>
                      </div>
                    )}
                  </motion.div>
                )}
                {art === 'designer' && (
                  <motion.div key="ds" className={`info-card ${designOk ? 'ok' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    {designOk ? <Check size={20} /> : <PenTool size={20} />}
                    <div>
                      <b>{designOk ? t('Design approved', 'تم اعتماد التصميم') : waiting ? t('Saved, not approved yet', 'التصميم محفوظ ولم يُعتمد بعد') : design ? t('The size changed: design it again', 'تغيّر المقاس: صمّمه من جديد') : t('Design it, approve it, then add it to the cart', 'صمّمه، اعتمده، ثم أضفه إلى السلة')}</b>
                      <p className="muted small">{designOk ? t('The print file is ready. You can add it to the cart.', 'ملف الطباعة جاهز، ويمكنك إضافته إلى السلة.') : waiting ? t('Open it and press “Approve design”. Then you can add it to the cart.', 'افتحه واضغط «اعتماد التصميم»، ثم أضفه إلى السلة.') : designSize ? t('Prime Designer opens at your size; when you approve, we prepare the print-ready file.', 'يفتح مصمم برايم بالمقاس الذي اخترته؛ وعند الاعتماد نجهّز ملف الطباعة.') : t('Choose the size first.', 'اختر المقاس أولاً.')}</p>
                      {(designOk || waiting) && !designing && <DesignPicture id={designOk ? design!.id : draft!.id} turn={turn} />}
                      <div className="ds-acts">
                        <button type="button" className={designOk ? 'btn ghost sm' : 'btn primary sm'} disabled={!designSize} onClick={() => { setErr(''); if (designOk) { setDesign(null); setDraft(null); } setDesigning(true); }}><PenTool size={15} />{designOk ? t('Start a new design', 'ابدأ تصميماً جديداً') : waiting ? t('Continue and approve', 'أكمل واعتمد') : t('Start designing', 'ابدأ التصميم')}</button>
                        {designOk && design?.proofUrl && <a className="link small" href={design.proofUrl} target="_blank" rel="noreferrer">{t('See the proof', 'شاهد البروفة')}</a>}
                      </div>
                    </div>
                  </motion.div>
                )}
                {designing && designSize && <DesignerModal productId={p.id} size={designSize} designId={waiting ? draft?.id : undefined}
                  order={{ title: tx(p.name), chips: (st?.spec ?? []).slice(0, 6), total: money(price.total), note: '' }}
                  onDraft={setDraft} onReady={d => { setDesign(d); setDraft(null); setDesigning(false); setTurn(n => n + 1); haptic('success'); showToast(t('Design approved. You can add it to the cart.', 'تم اعتماد التصميم. يمكنك إضافته إلى السلة.')); }}
                  onClose={() => { setDesigning(false); setTurn(n => n + 1); }} />}
                {art === 'later' && bigFile && (
                  <motion.div key="big" className="info-card warn" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    <Clock size={20} /><div><b>{t(`${bigFile.name} is ${sizeLabel(bigFile.size)}, above the ${limitLabel()} upload limit`, `حجم ${bigFile.name} ${sizeLabel(bigFile.size)}، أكبر من حد الرفع ${limitLabel()}`)}</b><p className="muted small">{t('No problem: add to cart and order as usual. After ordering you can send it by email with your order number.', 'لا مشكلة: أضفه للسلة واطلب كالمعتاد. بعد الطلب تظهر لك أزرار لإرساله بالإيميل أو واتساب مع رقم الطلب.')}</p></div>
                  </motion.div>
                )}
                {art === 'later' && !bigFile && (
                  <motion.div key="lt" className="info-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    <Clock size={20} /><div><b>{t('Upload it after you order', 'ارفعه بعد إتمام الطلب')}</b><p className="muted small">{t('The upload link is on your order page and in your email. ', 'رابط الرفع في صفحة طلبك وفي الإيميل. ')}{p.proof ? t('Printing starts once your file arrives and you approve the proof.', 'تبدأ الطباعة بعد وصول ملفك وموافقتك على البروفة.') : t('Printing starts once your file arrives and we’ve checked it.', 'تبدأ الطباعة بعد وصول ملفك ومراجعتنا له.')}</p></div>
                  </motion.div>
                )}
              </AnimatePresence>
              {err && !(studio && art === 'upload') && <p className="field-err" role="alert"><AlertCircle size={15} />{err}</p>}
            </div>}
          </div>

          {!studio && !ready && help}
        </div>

        {studio && <section className="pdp-studio" id="studio" onPointerDownCapture={() => setLook('design')} hidden={!p.nameArt && art !== 'upload'} aria-label={t('Your design on the product', 'تصميمك على المنتج')}>
          <h2>{p.nameArt ? t('Your name on the box', 'اسمك على العلبة') : p.photoCal ? t('Your pictures on the calendar', 'صورك على الرزنامة') : t('See your design on the product', 'شاهد تصميمك على المنتج')}</h2>
          {nameField && <NamePreview key={p.id} label={tx(fields.find(f => f.key === nameField)?.label ?? { en: 'Name', ar: 'الاسم' })} value={String(ex[nameField] ?? '')} onChange={v => { setErr(''); setEx(s => ({ ...s, [nameField]: v })); }} />}
          {p.photoCal && <PhotoCalendar key={p.id} onChange={a => { setCalArt(a); setErr(''); }} />}
          {p.cup && <CupPreview key={p.id} pieces={qty1 * (p.cup.pieces || 1)} onChange={a => { setCupArt(a); if (a.ready) setErr(''); }} />}
          {p.wrap && <PaperCupPreview key={p.id} size={p.wrap.size} onChange={a => { setCardArt(a); if (a.ready) setErr(''); }} />}
          {setOf && <StickerPreview key={p.id} size={(st!.api.sticker as { set: 'A4' | 'A5' | 'A6' }).set} uv={p.calc === 'uv_dtf'} onChange={a => { setSheetArt(a); if (a.ready) setErr(''); }} />}
          {p.stand && !ready && <StandPreview key={p.id} onChange={a => { setStandArt(a); if (a.ready) setErr(''); }} />}
          {p.box && <BoxPreview key={p.id} kind={p.box} onChange={a => { setCardArt(a); if (a.ready) setErr(''); }} />}
          {cardSize && <CardPreview key={p.id} card={cardSize} both={flat ? flat.both : dc?.sides === 'double'} hole={!!dc?.hole} sticker={onePiece} onChange={a => { setCardArt(a); if (a.ready) setErr(''); }} />}
          {colourNote && <div className="cp" id="colour-ok"><label className={`check-row cp-ok ${colourAsk && !colourOk ? 'missing' : ''}`}><input type="checkbox" checked={colourOk} onChange={e => setColourOk(e.target.checked)} /><span>{t('Printed colours can differ from the screen by about 20%. This is normal, because screens and ink show colour in different ways.', 'الألوان المطبوعة ممكن تختلف عن الشاشة بنسبة تقارب 20%، وهذا طبيعي بسبب فرق طريقة عرض الألوان بين الشاشة والحبر.')}</span></label>
            {colourAsk && !colourOk && <p className="field-err" role="alert"><AlertCircle size={15} />{t('Accept this note to add to the cart.', 'وافق على هذه الملاحظة للإضافة إلى السلة.')}</p>}</div>}
          {err && (art === 'upload' || !!p.nameArt) && <p className="field-err" id="studio-err" role="alert"><AlertCircle size={15} />{err}</p>}
        </section>}
        {ready && p.stand?.ready?.[sel[p.stand.option] as string] && <section className={`pdp-studio ${bench && wide ? 'moved' : ''}`}><h2>{t('How it looks at the door', 'شكله عند الباب')}</h2><ReadyStand picture={p.stand.ready[sel[p.stand.option] as string]} /></section>}
        {(studio || ready) && help}

        <aside className="pdp-buy">
          <div className="buy-card">
            <div className="buy-total"><span className="muted">{t('Total', 'الإجمالي')}</span>{p.noPrice ? <b className="big">{t('Price on request', 'السعر عند الطلب')}</b> : <span className="pr-pair">{price.total < price.was && <s className="num was">{money(price.was)}</s>}<Price value={price.total} className="big" /></span>}</div>
            {saleNote}
            {kind === 'digital' ? <div className="buy-unit muted">{t('One download link, sent right after payment', 'رابط تحميل واحد، يصلك فور الدفع')}</div> : unitLine && <div className="buy-unit muted">{unitLine}</div>}
            <ul className="buy-lines">
              {calc && st ? <>
                {st.rows.map(r => <li key={r.l}><span>{r.l}</span><span className="num">{r.v}</span></li>)}
              </> : isBag && bag ? <>
                <li><span>{t('Per bag', 'سعر الكيس')}</span><span className="num">{money(bag.each)} × {bag.qty}</span></li>
                <li><span>{t('Setup', 'التجهيز')}</span><span className="num">{money(bag.setup)}</span></li>
              </> : <li><span>{t('Base price', 'السعر الأساسي')}</span><span className="num">{money(price.base)}</span></li>}
              {price.total < price.was && <li className="sale-li"><span>{t('Sale', 'العرض')}</span><span className="num">−{money(price.was - price.total)}</span></li>}
              {!isBag && price.lines.filter(l => Math.abs(l.delta) > .0005).map(l => <li key={l.label}><span>{tx(l.value)}</span><span className="num">+{money(l.delta)}</span></li>)}
            </ul>
            <Deema total={price.total} />
            {quoteMode
              ? <QuoteButton p={p} line={quoteLine} spec={specTxt} className="btn primary block lg">{t('Request a quote', 'اطلب عرض سعر')}</QuoteButton>
              : <>
                <button type="button" className="btn primary block lg" disabled={out} onClick={onAdd}>{out ? t('Sold out', 'غير متوفر') : colourMiss ? t('Accept the colour note', 'وافق على ملاحظة الألوان') : canAdd && uvFile && uvBg === undefined ? t('Confirm the background', 'أكّد الخلفية') : canAdd ? t('Add to cart', 'أضف إلى السلة') : art === 'designer' ? (waiting ? t('Approve your design', 'اعتمد تصميمك') : t('Design and approve first', 'صمّم واعتمد أولاً')) : onSheet && sheetArt?.uploadId ? t('Approve the cut lines', 'اعتمد خطوط القص') : ((onCard || onBox || onWrap) && cardArt?.uploadId) || (onCup && cupArt?.uploadId) || (onStand && standArt?.uploadId) ? t('Approve the shape', 'اعتمد الشكل') : onCal ? (calArt?.full ? t('Check and approve', 'راجع واعتمد') : t('Add your 12 pictures', 'أضف صورك الـ12')) : t('Upload your file to continue', 'ارفع ملفك للمتابعة')}</button>
              </>}
            {!quoteMode && kind !== 'digital' && price.total < DEEMA_MIN && <p className="xsmall muted">{deemaHint}</p>}
            <ul className="trust"><li><ShieldCheck size={16} />{p.photoCal ? t('Printed exactly as you approve it here', 'تُطبع مثل ما تعتمدها هنا تماماً') : single ? (kind === 'digital' ? t('Secure payment, instant access', 'دفع آمن ووصول فوري') : t('Ready to ship, delivered in Kuwait', 'جاهز للشحن ويصل داخل الكويت')) : p.nameArt ? t('Printed with the name exactly as you see it here', 'تُطبع بالاسم مثل ما تشاهده هنا تماماً') : p.proof ? t('Proof for your approval before printing', 'بروفة لموافقتك قبل الطباعة') : t('We check your file before printing', 'نراجع ملفك قبل الطباعة')}</li><li><Check size={16} />{t('KNET, cards, Apple Pay or Deema', 'كي نت أو البطاقات أو Apple Pay أو ديما')}</li></ul>
          </div>
        </aside>
      </div>

      {p.desc && (tx(p.desc) || '').trim() && (
        <section className="pdp-desc" aria-label={t('Description', 'الوصف')}>
          <h2>{t('Description', 'الوصف')}</h2>
          <Rich text={tx(p.desc)} />
        </section>
      )}

      <ProductReviews slug={p.slug} />

      <div className="buybar only-m">
        <div>{p.noPrice ? <b className="bb-price">{t('Price on request', 'السعر عند الطلب')}</b> : <>{price.total < price.was && <s className="num was">{money(price.was, { bare: true })}</s>}<Price value={price.total} className="bb-price" /></>}{!!packOf(p) && <small className="muted">{qtyText(lang, p, price.qty)}</small>}{price.total >= DEEMA_MIN && <small className="muted num">{money(price.total / 4)} × 4 {t('with Deema', 'مع ديما')}</small>}</div>
        {quoteMode
          ? <QuoteButton p={p} line={quoteLine} spec={specTxt} className="btn primary">{t('Request a quote', 'اطلب عرض سعر')}</QuoteButton>
          : <button type="button" className="btn primary" disabled={out} onClick={onAdd}>{out ? t('Sold out', 'غير متوفر') : colourMiss ? t('Accept the colour note', 'وافق على ملاحظة الألوان') : canAdd && uvFile && uvBg === undefined ? t('Confirm the background', 'أكّد الخلفية') : canAdd ? t('Add to cart', 'أضف إلى السلة') : art === 'designer' ? (waiting ? t('Approve design', 'اعتمد التصميم') : t('Design first', 'صمّم أولاً')) : onSheet && sheetArt?.uploadId ? t('Approve the cut lines', 'اعتمد خطوط القص') : ((onCard || onBox || onWrap) && cardArt?.uploadId) || (onCup && cupArt?.uploadId) || (onStand && standArt?.uploadId) ? t('Approve the shape', 'اعتمد الشكل') : onCal ? (calArt?.full ? t('Check and approve', 'راجع واعتمد') : t('Add pictures', 'أضف الصور')) : t('Upload file', 'ارفع الملف')}</button>}
      </div>

      <section className="sec">
        <div className="sec-h"><h2>{t('You may also like', 'قد يعجبك أيضاً')}</h2></div>
        <Rail label={t('Related products', 'منتجات ذات صلة')} className="prods">{related.map(r => <ProductCard key={r.id} p={r} />)}</Rail>
      </section>
    </div>
    </VisualProvider>
  );
}

/** Share a product (the phone's share sheet; copies the link where there is none). */
function ShareButton({ title, slug }: { title: string; slug: string }) {
  const { t } = useLang();
  const { showToast } = useStore();
  const url = `${location.origin}/product/${encodeURIComponent(slug)}/`;
  const share = async () => {
    haptic();
    try { if (typeof navigator.share === 'function') { await navigator.share({ title, url }); return; } } catch (e) { if ((e as Error)?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); showToast(t('Link copied', 'تم نسخ الرابط')); } catch { showToast(url); }
  };
  return <button type="button" className="icon-btn share-btn" onClick={() => { void share(); }} aria-label={t('Share this product', 'مشاركة المنتج')}><Share size={19} /></button>;
}
