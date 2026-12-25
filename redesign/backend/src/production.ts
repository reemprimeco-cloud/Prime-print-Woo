/**
 * What an order line needs on the machine: the film length on the UV roll, or how many sheets. Worked out from the size and quantity with the
 * same layout as the price and the customer's preview, so it also covers orders placed before this existed. For staff only; no costs.
 */
import { bleedFor, cardLayout } from './print/cardLayout.ts';
import { DIECUT_SHEET, PAPER_SET_SHEET, PAPER_SHEET, PP_BIG, PP_SHEET, UV_ROLL, isSetSize, nestSet, nestSticker } from './pricing/geometry.ts';

type Two = { en: string; ar: string };
export type ProductionInfo = {
  kind: 'film' | 'sheet';
  /** film: the length to print, cm. sheet: 0. */ filmCm: number;
  /** sheet: how many sheets. film: 0. */ sheets: number;
  /** pieces across the roll and rows along it, or pieces on one sheet */ across: number; rows: number; perSheet: number;
  /** which sheet or roll: groups lines of the same material in the order's total */ material: Two;
  text: Two;
};
const MATERIAL: Record<string, Two> = {
  uv_dtf: { en: `UV DTF film, ${UV_ROLL.w} cm roll`, ar: `فيلم UV DTF، رول ${UV_ROLL.w} سم` },
  paper_sticker: { en: `Paper sticker sheets, ${PAPER_SHEET.w} × ${PAPER_SHEET.h} cm`, ar: `شيتات ملصق ورقي ${PAPER_SHEET.w} × ${PAPER_SHEET.h} سم` },
  pp_sticker: { en: 'PP sticker sheets', ar: 'شيتات ملصق PP' },
  diecut_cards: { en: `Card sheets, ${DIECUT_SHEET.fullW} × ${DIECUT_SHEET.fullH} cm`, ar: `شيتات بطاقات ${DIECUT_SHEET.fullW} × ${DIECUT_SHEET.fullH} سم` },
};

export function productionInfo(model: string | null, config: unknown, qty: number): ProductionInfo | null {
  if (!model || !(model in MATERIAL)) return null;
  const c = (config ?? {}) as { sticker?: { w?: unknown; h?: unknown; set?: unknown; lay?: unknown }; diecut?: { w?: unknown; h?: unknown; shape?: unknown } };
  const s = model === 'diecut_cards' ? c.diecut : c.sticker, w = Number(s?.w), h = Number(s?.h);
  if (!(w > 0) || !(h > 0) || !(qty > 0)) return null;
  if (model === 'diecut_cards' && w >= 2 && h >= 2) {   // laid out with full bleed and the shop's marks, as in the print file
    const l = cardLayout({ w: w * 10, h: h * 10, bleed: bleedFor(String(c.diecut?.shape)) }, qty); if (!l) return null;
    return { kind: 'sheet', filmCm: 0, sheets: l.sheets, across: l.cols, rows: l.rows, perSheet: l.perSheet, material: MATERIAL[model]!,
      text: { en: `${l.sheets} ${l.sheets === 1 ? 'sheet' : 'sheets'} · ${l.perSheet} per sheet (${l.cols} × ${l.rows})`, ar: `عدد الشيتات ${l.sheets} · ${l.perSheet} في الشيت (${l.cols} × ${l.rows})` } };
  }
  const set = c.sticker?.set, n = isSetSize(set) ? nestSet(model as 'uv_dtf', set, qty, c.sticker?.lay === 'up' || c.sticker?.lay === 'side' ? c.sticker.lay : undefined) : nestSticker(model as 'uv_dtf', w, h, qty);
  if (!n.fits) return null;
  const material = isSetSize(set) && model === 'paper_sticker' ? { en: `Paper sticker sheets, ${PAPER_SET_SHEET.fullW} × ${PAPER_SET_SHEET.fullH} cm`, ar: `شيتات ملصق ورقي ${PAPER_SET_SHEET.fullW} × ${PAPER_SET_SHEET.fullH} سم` } : MATERIAL[model]!;
  if (n.pp) {   // on the shop's cutter sheets, the ones that were paid for
    const { big, small, perBig, perSmall } = n.pp, say = (cm: string, per: string) => [...(big ? [`${big} × (${PP_BIG.label} ${cm}, ${perBig} ${per})`] : []), ...(small ? [`${small} × (${PP_SHEET.label} ${cm}, ${perSmall} ${per})`] : [])].join(' + ');
    return { kind: 'sheet', filmCm: 0, sheets: n.sheets, across: n.cols, rows: n.rows, perSheet: n.slots, material, text: { en: say('cm', 'per sheet'), ar: say('سم', 'في الشيت') } };
  }
  if (n.kind === 'roll') return { kind: 'film', filmCm: n.sheetH, sheets: 0, across: n.cols, rows: n.rows, perSheet: 0, material,
    text: { en: `Film length ${n.sheetH} cm · ${n.cols} across × ${n.rows} rows on the ${n.sheetW} cm roll${isSetSize(set) ? `, sheets ${n.rotated ? 'lying (horizontal)' : 'standing (vertical)'}` : ''}`, ar: `طول الفيلم ${n.sheetH} سم · ${n.cols} بالعرض × ${n.rows} صفوف على رول ${n.sheetW} سم${isSetSize(set) ? `، الشيتات ${n.rotated ? 'بالعرض' : 'بالطول'}` : ''}` } };
  return { kind: 'sheet', filmCm: 0, sheets: n.sheets, across: n.cols, rows: n.rows, perSheet: n.slots, material,
    text: { en: `${n.sheets} ${n.sheets === 1 ? 'sheet' : 'sheets'} · ${n.slots} per sheet (${n.cols} × ${n.rows})${n.rotated ? ', turned 90°' : ''}`, ar: `عدد الشيتات ${n.sheets} · ${n.slots} في الشيت (${n.cols} × ${n.rows})${n.rotated ? '، مع تدوير 90°' : ''}` } };
}

/** The whole order, one line per material: film lengths and sheets of the same kind added up. */
export function productionTotals(list: (ProductionInfo | null)[]): { material: Two; amount: Two }[] {
  const by = new Map<string, { material: Two; film: number; sheets: number }>();
  for (const p of list) if (p) { const t = by.get(p.material.en) ?? { material: p.material, film: 0, sheets: 0 }; t.film += p.filmCm; t.sheets += p.sheets; by.set(p.material.en, t); }
  return [...by.values()].map(t => ({ material: t.material, amount: t.film ? { en: `${t.film} cm`, ar: `${t.film} سم` } : { en: String(t.sheets), ar: String(t.sheets) } }));
}
