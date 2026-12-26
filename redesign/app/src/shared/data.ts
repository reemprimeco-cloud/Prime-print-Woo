/**
 * Mock catalogue, customers and orders for the prototypes.
 * Shapes mirror what the WooCommerce REST API returns (products, orders,
 * customers) closely enough that the mock can be swapped for real fetches.
 * Prices and names are sample data.
 */
import type { Faces } from '../../../backend/src/print/faces.ts';
import { salePercent, salePrice, saleRunning, type Sale } from '../../../backend/src/pricing/sale.ts';
import type { L10n } from './i18n';

const STORAGE = '/storage/v1/object/public/product-images/';
/** A picture's address. Product photos are asked for at the size the screen needs (480 for cards and small pictures, 960 for the gallery), never the original. */
export const img = (f: string, size: 480 | 960 = 480) => { if (!/^https?:/.test(f)) return `./img/${f}`; const i = f.indexOf(STORAGE); return i > 0 && /^p\//.test(f.slice(i + STORAGE.length)) ? `/photo/${size}/${f.slice(i + STORAGE.length)}` : f; };

export type ExtraField = { key: string; type: 'note' | 'text' | 'textarea' | 'date' | 'choice' | 'multi'; label: L10n; required?: boolean; minDays?: number; options?: { key: string; label: L10n; price: number }[] };
/** tiers: this choice's own total per quantity ([qty, total]), which replaces the product's price for that quantity (each agenda size its own price). details: this choice's specs. labelAr: Arabic typed in the back office (otherwise the glossary). */
export type OptionValue = { id: string; label: string; labelAr?: string; mult?: number; add?: number; image?: string; tiers?: [number, number][]; details?: L10n; isDefault?: boolean; /** price per piece of this choice, × quantity */ unit?: number };
export type OptionGroup = { id: string; label: string; labelAr?: string; values: OptionValue[] };
/** simple: one price, no choices. variable: choices (size, paper, finish…) and quantity tiers. digital: a file the customer downloads after paying; nothing is printed or delivered. */
export type ProductKind = 'simple' | 'variable' | 'digital';
export type Product = {
  /** Missing means variable, which is how every product started. */
  kind?: ProductKind;
  /** The design is Prime's own (cups, themes…): no customer file to upload. */
  readyMade?: boolean;
  /** Long description: plain text, a blank line starts a paragraph and a line starting with "- " is a bullet. */
  desc?: L10n;
  /** Extra fields at checkout (custom text, event date, add-ons with a price) and whether a design can be sent with a simple product. */
  extras?: ExtraField[]; allowArtwork?: boolean;
  /** Free labels for filtering in the back office. */
  tags?: string[];
  /** Priced by the paper-bag calculator (size, paper, handle). */
  bag?: boolean;
  /** The one price of a simple or digital product, in KWD. */
  price?: number;
  digital?: { fileName?: string; downloadLimit: number; expiryDays: number };
  id: number;
  slug: string;
  /** The lowest price, worked out by the server (choices included). */
  from?: number;
  /** Earlier links of this product; they open it and are replaced by the current one. */
  oldSlugs?: string[];
  /** How the server prices it: 'tiered' is the price table with choices; the others are calculators. */
  pricingModel?: string;
  cat: string;
  name: L10n;
  short: L10n;
  images: string[];
  badge?: L10n;
  tiers: [number, number][]; // [quantity, base price KWD]
  /** Running or planned sale. The prices of a product are always the normal ones. */
  sale?: Sale | null;
  /** No price set yet: shown as "price on request" with a WhatsApp quote button, never sold at 0.000 */
  noPrice?: boolean;
  /** 'pop_box': the server makes print files from the upload; the shop shrinks the layout to 37 cm tall first */
  printPrep?: string | null;
  options: OptionGroup[];
  turnaround: number; // working days after the file is approved for printing
  pack?: number;   // a ready-made product sold as a pack: how many pieces are in one
  packUnit?: 'set' | 'cup';   // what the pack is counted in, when not single pieces (a set is a lid and a side sticker, say)
  packIn?: 'carton';   // the pack is a carton
  readyOn?: string;   // a pre-order: the day it will be ready (YYYY-MM-DD)
  /** Optional. When on, orders of this product are sent a proof for the customer to approve. Off by default; staff can still ask for a proof on any single order when needed. */
  proof?: boolean;
  designer: boolean; // "Design online" available
  /** "Upload my file" and "Send it later" offered (missing = on). All three off: no design step. */
  upload?: boolean; later?: boolean;
  /** Size-and-quantity calculators priced on the server from the live site's own formulas. */
  faces?: Faces;   // business cards: which choices hold the size and the sides, for the preview
  wrap?: { size: '8oz' | '4oz'; pieces: number };   // printed paper cups: the design is shown on the cup, and the sheet files are made from it
  box?: 'bukhour' | 'bukhour-rect' | 'slide-10x14' | 'gergean-bag' | 'gergean-box';   // the sliding boxes: the design is shown on the open template and on the finished box
  /** door stands: `option` is the choice that says which design; `upload` its value for the customer's own; `ready` the pictures of ours */
  stand?: { option: string; upload: string; ready?: Record<string, string> };
  anyQty?: boolean;   // the numbers between the set quantities can be ordered too
  nameArt?: { design: 'cassette'; field: string };   // the customer's name in our own design: `field` is the extra field that holds it
  photoCal?: boolean;   // photo calendar: 12 pictures, placed on the months on the product page
  cup?: { pieces: number };   // printed cups: the design is shown on the cup, outside and inside
  sheetList?: import('../../../backend/src/pricing/cardPrice.ts').SheetList;   // die-cut cards: price per sheet for any size
  card?: import('../../../backend/src/pricing/cardPrice.ts').CardConfig;   // tags and bookmarks: fixed size with its own price per sheet
  calc?: 'paper_sticker' | 'pp_sticker' | 'uv_dtf' | 'diecut_cards';
  /** published: in the store. draft: being prepared. private: finished but hidden (for example a seasonal product). Hidden products cannot be bought. */
  status: 'published' | 'draft' | 'private';
  stock: 'in' | 'out';
  stockQty?: number;   // pieces left to sell; missing = not counted
  sold: number;
  /** Arabic text status, produced on save from the English source. */
  arStatus: 'auto' | 'reviewed' | 'edited';
};

export type Category = { id: string; parent?: string; name: { en: string; ar: string }; img: string; count: number };
export const categories: Category[] = [
  { id: 'stationery', name: { en: 'Stationery', ar: 'قرطاسية' }, img: 'cat-stationery.jpg', count: 4 },
  { id: 'packaging', name: { en: 'Packaging', ar: 'تغليف' }, img: 'luxury-box.jpg', count: 4 },
  { id: 'stickers', name: { en: 'Stickers & labels', ar: 'ملصقات وستيكرات' }, img: 'cat-stickers.jpg', count: 5 },
  { id: 'marketing', name: { en: 'Marketing', ar: 'مطبوعات تسويقية' }, img: 'calendars.jpg', count: 2 },
  { id: 'office', name: { en: 'Office', ar: 'مكتبيات' }, img: 'desk-set.jpg', count: 2 },
  { id: 'occasions', name: { en: 'Occasions', ar: 'المناسبات' }, img: 'occasions.jpg', count: 3 },
];

const finishing: OptionGroup = {
  id: 'finish', label: 'Finishing', values: [
    { id: 'none', label: 'None' },
    { id: 'round', label: 'Rounded corners', add: 1.5 },
    { id: 'spot', label: 'Spot UV', add: 6 },
    { id: 'foil', label: 'Gold foil', add: 9 },
  ],
};
const sides: OptionGroup = { id: 'sides', label: 'Sides', values: [{ id: 's1', label: 'Single-sided' }, { id: 's2', label: 'Double-sided', mult: 1.35 }] };

export const products: Product[] = [
  {
    id: 101, slug: 'business-cards', cat: 'stationery', status: 'published', stock: 'in', sold: 1284, arStatus: 'reviewed',
    name: { en: 'Business cards', ar: 'بطاقات أعمال' },
    short: { en: 'Crisp, heavy cards that make the first hello count. Matte, gloss, soft-touch or cotton stock.', ar: 'بطاقات سميكة وواضحة تترك انطباعاً أولاً مميزاً. ورق مطفي أو لامع أو مخملي أو قطني.' },
    images: ['cat-stationery.jpg', 'desk-set.jpg', 'notebooks.jpg'], badge: { en: 'Best seller', ar: 'الأكثر مبيعاً' },
    tiers: [[100, 4.5], [250, 7], [500, 9.25], [1000, 14], [2000, 24]], turnaround: 2, designer: true,
    options: [
      { id: 'size', label: 'Size', values: [{ id: '9x5', label: '9 × 5 cm' }, { id: '85x55', label: '8.5 × 5.5 cm' }, { id: 'sq', label: '6.5 × 6.5 cm', mult: 1.1 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'm350', label: 'Matte 350gsm' }, { id: 'g350', label: 'Gloss 350gsm' }, { id: 'st400', label: 'Soft-touch 400gsm', mult: 1.3 }, { id: 'c600', label: 'Cotton 600gsm', mult: 1.8 }] },
      sides, finishing,
    ],
  },
  {
    id: 102, proof: true, slug: 'rigid-boxes', cat: 'packaging', status: 'published', stock: 'in', sold: 312, arStatus: 'auto',
    name: { en: 'Rigid boxes', ar: 'علب فاخرة' },
    short: { en: 'Magnetic and lid-and-base gift boxes wrapped in printed or plain paper.', ar: 'علب هدايا بغطاء مغناطيسي أو غطاء وقاعدة، مغلّفة بورق مطبوع أو سادة.' },
    images: ['luxury-box.jpg', 'packaging.jpg', 'gift-wrapping.jpg'], badge: { en: 'Premium', ar: 'فاخر' },
    tiers: [[50, 62], [100, 105], [250, 230], [500, 410]], turnaround: 7, designer: false,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 's', label: '15 × 15 × 5 cm' }, { id: 'm', label: '20 × 20 × 8 cm', mult: 1.25 }, { id: 'l', label: '30 × 25 × 10 cm', mult: 1.6 }] },
      { id: 'paper', label: 'Material', values: [{ id: 'gb', label: 'Grey board 2mm' }] },
      { id: 'finish', label: 'Finishing', values: [{ id: 'none', label: 'None' }, { id: 'gold', label: 'Gold foil', add: 18 }, { id: 'emb', label: 'Embossing', add: 22 }] },
    ],
  },
  {
    id: 103, proof: true, slug: 'paper-bags', cat: 'packaging', status: 'published', stock: 'in', sold: 540, arStatus: 'reviewed',
    name: { en: 'Paper bags', ar: 'أكياس ورقية' },
    short: { en: 'Branded shopping bags on 230gsm or 250gsm paper, with your choice of handle.', ar: 'أكياس تسوّق بشعارك على ورق 230 أو 250 غم، مع اختيار نوع المقبض.' },
    images: ['bags-printing.jpg', 'packaging.jpg'],
    tiers: [[100, 38], [250, 79], [500, 135], [1000, 240]], turnaround: 6, designer: true,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 's', label: '18 × 8 × 22 cm' }, { id: 'm', label: '25 × 10 × 32 cm', mult: 1.2 }, { id: 'l', label: '32 × 12 × 42 cm', mult: 1.45 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'p230', label: '230gsm' }, { id: 'p250', label: '250gsm', mult: 1.09 }] },
      { id: 'handle', label: 'Handle', values: [{ id: 'tw', label: 'Twisted paper' }, { id: 'fl', label: 'Flat paper' }, { id: 'rb', label: 'Ribbon', add: 12 }] },
    ],
  },
  {
    id: 104, slug: 'stickers-labels', cat: 'stickers', status: 'published', stock: 'in', sold: 2210, arStatus: 'reviewed',
    name: { en: 'Stickers & labels', ar: 'ملصقات وستيكرات' },
    short: { en: 'Die-cut or sheet stickers on paper, white or clear vinyl. Waterproof options.', ar: 'ملصقات مقصوصة أو على شيت، ورقية أو فينيل أبيض أو شفاف، مع خيارات مقاومة للماء.' },
    images: ['cat-stickers.jpg', 'party-theme.jpg'], badge: { en: 'New finishes', ar: 'تشطيبات جديدة' },
    tiers: [[100, 6], [250, 11.5], [500, 19], [1000, 32]], turnaround: 2, designer: true,
    options: [
      { id: 'shape', label: 'Shape', values: [{ id: 'c', label: 'Circle' }, { id: 'sq', label: 'Square' }, { id: 'cu', label: 'Custom shape', mult: 1.2 }] },
      { id: 'size', label: 'Size', values: [{ id: '5', label: '5 × 5 cm' }, { id: '7', label: '7 × 7 cm', mult: 1.3 }, { id: '10', label: '10 × 10 cm', mult: 1.7 }] },
      { id: 'paper', label: 'Material', values: [{ id: 'p', label: 'Paper sticker' }, { id: 'wv', label: 'White vinyl', mult: 1.25 }, { id: 'cv', label: 'Clear vinyl', mult: 1.35 }] },
    ],
  },
  {
    id: 112, slug: 'paper-stickers', calc: 'paper_sticker', cat: 'stickers', status: 'published', stock: 'in', sold: 0, arStatus: 'reviewed',
    name: { en: 'Paper stickers', ar: 'ملصقات ورقية' },
    short: { en: 'Sheet stickers on paper in any size you enter, with optional lamination. See how they fit the sheet as you type.', ar: 'ملصقات ورقية على شيت بالمقاس الذي تدخله، مع تغليف اختياري. شاهد توزيعها على الشيت أثناء الكتابة.' },
    images: ['cat-stickers.jpg'], tiers: [[1, 3]], turnaround: 2, designer: true, options: [],
  },
  {
    id: 113, slug: 'pp-stickers', calc: 'pp_sticker', cat: 'stickers', status: 'published', stock: 'in', sold: 0, arStatus: 'reviewed',
    name: { en: 'PP stickers', ar: 'ملصقات PP' },
    short: { en: 'Durable PP stickers in any size you enter, with optional lamination. See how they fit the sheet as you type.', ar: 'ملصقات PP متينة بالمقاس الذي تدخله، مع تغليف اختياري. شاهد توزيعها على الشيت أثناء الكتابة.' },
    images: ['cat-stickers.jpg'], tiers: [[1, 5]], turnaround: 2, designer: true, options: [],
  },
  {
    id: 114, slug: 'uv-dtf', calc: 'uv_dtf', cat: 'stickers', status: 'published', stock: 'in', sold: 0, arStatus: 'reviewed',
    name: { en: 'UV DTF transfers', ar: 'ملصقات UV DTF' },
    short: { en: 'UV DTF transfer film, printed by the metre. Enter the size and quantity and see the nesting on the roll.', ar: 'فيلم UV DTF يُطبع بالمتر. أدخل المقاس والكمية وشاهد توزيع القطع على الرول.' },
    images: ['cat-stickers.jpg'], tiers: [[1, 5]], turnaround: 2, designer: false, options: [],
  },
  {
    id: 115, slug: 'die-cut-cards', calc: 'diecut_cards', cat: 'stationery', status: 'published', stock: 'in', sold: 0, arStatus: 'reviewed',
    name: { en: 'Die-cut cards', ar: 'بطاقات بقص خاص' },
    short: { en: 'Cards cut to any shape, from 50 pieces. Enter the size and see how many fit the sheet.', ar: 'بطاقات مقصوصة بأي شكل، من 50 قطعة. أدخل المقاس وشاهد كم تتسع في الشيت.' },
    images: ['cat-stationery.jpg'], tiers: [[50, 5]], turnaround: 2, designer: true, options: [],
  },
  {
    id: 105, slug: 'notepads', cat: 'office', status: 'published', stock: 'in', sold: 430, arStatus: 'auto',
    name: { en: 'Notepads', ar: 'نوت باد' },
    short: { en: 'Glued-top notepads with your logo on every sheet. 50 sheets per pad.', ar: 'نوت باد بلصق علوي وشعارك على كل ورقة. 50 ورقة في كل دفتر.' },
    images: ['notebooks.jpg', 'desk-set.jpg'],
    tiers: [[10, 18], [25, 39], [50, 70], [100, 125]], turnaround: 3, designer: true,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 'a6', label: 'A6' }, { id: 'a5', label: 'A5', mult: 1.4 }, { id: 'a4', label: 'A4', mult: 2.1 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'o80', label: 'Offset 80gsm' }] },
      { id: 'bind', label: 'Finishing', values: [{ id: 'gt', label: 'Glued top' }] },
    ],
  },
  {
    id: 106, slug: 'tent-cards', cat: 'marketing', status: 'published', stock: 'in', sold: 188, arStatus: 'reviewed',
    name: { en: 'Tent cards', ar: 'بطاقات طاولة' },
    short: { en: 'Folded table cards for cafés, events and receptions. Stands on its own.', ar: 'بطاقات طاولة مطوية للمقاهي والفعاليات والاستقبال، تقف وحدها.' },
    images: ['desk-set.jpg', 'occasions.jpg'],
    tiers: [[25, 9], [50, 15], [100, 26], [250, 55]], turnaround: 2, designer: true,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 'a6', label: '10 × 15 cm' }, { id: 'a5', label: '15 × 21 cm', mult: 1.35 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'm350', label: 'Matte 350gsm' }, { id: 'g350', label: 'Gloss 350gsm' }] },
      { id: 'lam', label: 'Lamination', values: [{ id: 'none', label: 'None' }, { id: 'ml', label: 'Matte lamination', mult: 1.15 }] },
    ],
  },
  {
    id: 107, proof: true, slug: 'booklets', cat: 'marketing', status: 'published', stock: 'in', sold: 96, arStatus: 'auto',
    name: { en: 'Booklets', ar: 'كتيّبات' },
    short: { en: 'Menus, catalogues and company profiles, stapled or perfect bound.', ar: 'قوائم طعام وكتالوجات وملفات تعريفية، بالتدبيس أو بالتجليد الحراري.' },
    images: ['calendars.jpg', 'notebooks.jpg'],
    tiers: [[25, 45], [50, 78], [100, 135], [250, 290]], turnaround: 5, designer: false,
    options: [
      { id: 'pages', label: 'Pages', values: [{ id: '8', label: '8' }, { id: '16', label: '16', mult: 1.6 }, { id: '24', label: '24', mult: 2.2 }] },
      { id: 'size', label: 'Size', values: [{ id: 'a5', label: 'A5' }, { id: 'a4', label: 'A4', mult: 1.5 }] },
      { id: 'bind', label: 'Finishing', values: [{ id: 'st', label: 'Stapled' }, { id: 'pb', label: 'Perfect bound', add: 15 }] },
    ],
  },
  {
    id: 108, proof: true, slug: 'binders', cat: 'office', status: 'published', stock: 'in', sold: 74, arStatus: 'reviewed',
    name: { en: 'Binders', ar: 'ملفات' },
    short: { en: 'Printed ring binders for schools and offices, designed online.', ar: 'ملفات حلقات مطبوعة للمدارس والمكاتب، تُصمَّم أونلاين.' },
    images: ['teacher-supplies.jpg', 'cat-stationery.jpg'],
    tiers: [[1, 3.5], [10, 30], [25, 70], [50, 125]], turnaround: 3, designer: true,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 'a4', label: 'A4' }] },
      { id: 'lam', label: 'Lamination', values: [{ id: 'gl', label: 'Gloss lamination' }, { id: 'ml', label: 'Matte lamination' }] },
    ],
  },
  {
    id: 109, slug: 'sleeves', cat: 'packaging', status: 'published', stock: 'in', sold: 141, arStatus: 'auto',
    name: { en: 'Sleeves', ar: 'أغلفة' },
    short: { en: 'Printed sleeves that slide over boxes, cups and trays.', ar: 'أغلفة مطبوعة تنزلق فوق العلب والأكواب والصواني.' },
    images: ['packaging.jpg', 'gifts-printing.jpg'],
    tiers: [[100, 22], [250, 46], [500, 80], [1000, 140]], turnaround: 4, designer: false,
    options: [
      { id: 'size', label: 'Size', values: [{ id: 's', label: '20 × 6 cm' }, { id: 'm', label: '28 × 8 cm', mult: 1.3 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'k', label: 'Kraft 120gsm' }, { id: 'w', label: 'White art 170gsm' }] },
    ],
  },
  {
    id: 110, slug: 'die-cut-items', cat: 'occasions', status: 'published', stock: 'in', sold: 260, arStatus: 'reviewed',
    name: { en: 'Die-cut items', ar: 'قطع بقص خاص' },
    short: { en: 'Toppers, tags and shaped cards cut to any outline for parties and Gergea’an.', ar: 'توبرز وتاغات وبطاقات بأي شكل للحفلات والقرقيعان.' },
    images: ['party-theme.jpg', 'ramadan.jpg', 'occasions.jpg'], badge: { en: 'Seasonal', ar: 'موسمي' },
    tiers: [[25, 7], [50, 12], [100, 20], [250, 42]], turnaround: 3, designer: true,
    options: [
      { id: 'shape', label: 'Shape', values: [{ id: 'c', label: 'Circle' }, { id: 'cu', label: 'Custom shape', mult: 1.15 }] },
      { id: 'paper', label: 'Paper', values: [{ id: 'm350', label: 'Matte 350gsm' }, { id: 'g350', label: 'Gloss 350gsm' }] },
      { id: 'finish', label: 'Finishing', values: [{ id: 'none', label: 'None' }, { id: 'gold', label: 'Gold foil', add: 6 }] },
    ],
  },
  {
    id: 111, slug: 'ramadan-gift-tags', cat: 'occasions', status: 'draft', stock: 'in', sold: 0, arStatus: 'auto',
    name: { en: 'Ramadan gift tags', ar: 'تاغات هدايا رمضان' },
    short: { en: 'Printed tags for Ramadan and Eid gifts.', ar: 'تاغات مطبوعة لهدايا رمضان والعيد.' },
    images: ['ramadan.jpg'],
    tiers: [[50, 8], [100, 14]], turnaround: 2, designer: true,
    options: [{ id: 'paper', label: 'Paper', values: [{ id: 'm350', label: 'Matte 350gsm' }] }],
  },
];

export type Selection = Record<string, string> & { qty: string };
/** The set quantity just above this one, when taking it costs the same or less in total. */
export function betterRun(p: Product, sel: Selection) {
  const next = p.anyQty ? p.tiers.find(t => t[0] > Number(sel.qty)) : undefined; if (!next) return null;
  const at = priceOf(p, { ...sel, qty: String(next[0]) }).total; return at <= priceOf(p, sel).total ? { qty: next[0], total: at } : null;
}
/** Priced for one piece only: the customer can order any number, each at that price. Same rule as backend/src/pricing/tiered.ts. */
export const byPiece = (p: Product) => (p.kind ?? 'variable') === 'variable' && !p.calc && !p.bag && p.tiers.length === 1 && p.tiers[0][0] === 1;
export const MAX_PIECES = 1000;

/** Whether the customer sends (or makes) a design for this product. Same rule as backend/src/artworkNeed.ts. */
/** This line chose one of our ready designs, so no file is needed. */
export const readyDesign = (p: Product, sel: Record<string, string | undefined>) => !!p.stand && sel[p.stand.option] !== p.stand.upload;
export const takesFile = (p: Product) => !(p.kind === 'digital' || p.readyMade || (p.kind === 'simple' && !p.allowArtwork) || (p.upload === false && !p.designer && p.later === false));

export function defaultSelection(p: Product): Selection {
  const s: Record<string, string> = { qty: String(p.tiers[Math.min(1, p.tiers.length - 1)][0]) };
  p.options.forEach(o => { s[o.id] = (o.values.find(v => v.isDefault) ?? o.values[0]).id; });
  return s as Selection;
}

/** Price = tier base × Π(option multipliers) + Σ(flat add-ons). Mirrors the
 *  pricing-matrix model edited in the admin. */
/** The choice that sets the price (its own price per quantity), if the product has one. */
export function ownPriceChoice(p: Product, sel: Selection) {
  for (const o of p.options) {
    const v = o.values.find(x => x.id === sel[o.id]) ?? o.values.find(x => x.isDefault) ?? o.values[0];
    if (v?.tiers?.length) return v;
  }
  return undefined;
}
export function priceOf(p: Product, sel: Selection): { base: number; total: number; was: number; unit: number; qty: number; lines: { label: string; value: string; delta: number }[] } {
  const qty = Number(sel.qty);
  if (byPiece(p) && qty > 1) {   // the price of one, times how many (same rule as the server)
    const one = priceOf(p, { ...sel, qty: '1' }), x = (v: number) => Math.round(v * qty * 1000) / 1000;
    return { base: x(one.base), total: x(one.total), was: x(one.was), unit: one.unit, qty, lines: one.lines.map(l => ({ ...l, delta: x(l.delta) })) };
  }
  if (p.anyQty && !p.tiers.some(t => t[0] === qty)) {   // between two set quantities: each piece at the price of the one below (same rule as the server)
    const from = Math.max(p.tiers[0][0], ...p.tiers.filter(t => t[0] <= qty).map(t => t[0])), set = priceOf(p, { ...sel, qty: String(from) }), x = (v: number) => Math.round(v / from * qty * 1000) / 1000, was = x(set.was), total = onSale(p, was);
    return { base: x(set.base), total, was, unit: total / qty, qty, lines: set.lines.map(l => ({ ...l, delta: x(l.delta) })) };
  }
  const own = ownPriceChoice(p, sel)?.tiers?.find(t => t[0] === qty)?.[1];
  const base = own ?? p.tiers.find(t => t[0] === qty)?.[1] ?? p.tiers[0][1];
  let mult = 1, add = 0, unit = 0;
  const lines: { label: string; value: string; delta: number }[] = [];
  p.options.forEach(o => {
    const v = o.values.find(x => x.id === sel[o.id]) ?? o.values.find(x => x.isDefault) ?? o.values[0];
    const before = (base + qty * unit) * mult + add;
    if (v.unit) unit += v.unit;
    if (v.mult) mult *= v.mult;
    if (v.add) add += v.add;
    lines.push({ label: o.label, value: v.label, delta: (base + qty * unit) * mult + add - before });
  });
  const was = Math.round(((base + qty * unit) * mult + add) * 1000) / 1000, total = onSale(p, was);
  return { base, total, was, unit: total / qty, qty, lines };
}

const oneprice = (p: Product) => p.kind === 'simple' || p.kind === 'digital';
/** An amount of this product with its sale taken off (unchanged when there is none). */
export const onSale = (p: Product, amount: number) => salePrice(p.sale, amount, oneprice(p));
/** The normal starting price, and the one the customer pays today. */
export const normalFrom = (p: Product) => p.from ?? p.tiers[0][1];
export const fromPrice = (p: Product) => onSale(p, normalFrom(p));
/** The number for the sale bubble (20 = 20% off), or 0. */
export const saleBubble = (p: Product) => (p.sale?.kind === 'percent' ? (saleRunning(p.sale) ? Math.round(p.sale.value) : 0) : salePercent(p.sale, normalFrom(p), oneprice(p)));

/* ---------------- Kuwait geography ---------------- */
export const governorates: { id: string; name: L10n; areas: L10n[] }[] = [
  { id: 'capital', name: { en: 'Capital', ar: 'العاصمة' }, areas: [
    { en: 'Abdullah Al-Salem', ar: 'عبدالله السالم' }, { en: 'Adailiya', ar: 'العديلية' }, { en: 'Bneid Al Qar', ar: 'بنيد القار' }, { en: 'Daiya', ar: 'الدعية' }, { en: 'Dasma', ar: 'الدسمة' }, { en: 'Dasman', ar: 'دسمان' }, { en: 'Doha', ar: 'الدوحة' }, { en: 'Faiha', ar: 'الفيحاء' }, { en: 'Ghornata', ar: 'غرناطة' }, { en: 'Jaber Al Ahmad', ar: 'جابر الأحمد' }, { en: 'Kaifan', ar: 'كيفان' }, { en: 'Khaldiya', ar: 'الخالدية' }, { en: 'Kuwait City', ar: 'مدينة الكويت' }, { en: 'Mansouriya', ar: 'المنصورية' }, { en: 'Mirqab', ar: 'المرقاب' }, { en: 'Mubarakiya Camps', ar: 'مخيمات المباركية' }, { en: 'Nahda', ar: 'النهضة' }, { en: 'North West Sulaibikhat', ar: 'شمال غرب الصليبيخات' }, { en: 'Nuzha', ar: 'النزهة' }, { en: 'Qadsiya', ar: 'القادسية' }, { en: 'Qibla', ar: 'القبلة' }, { en: 'Qortuba', ar: 'قرطبة' }, { en: 'Rawda', ar: 'الروضة' }, { en: 'Salhiya', ar: 'الصالحية' }, { en: 'Shamiya', ar: 'الشامية' }, { en: 'Sharq', ar: 'شرق' }, { en: 'Shuwaikh', ar: 'الشويخ' }, { en: 'Shuwaikh Administrative', ar: 'الشويخ الإدارية' }, { en: 'Shuwaikh Educational', ar: 'الشويخ التعليمية' }, { en: 'Shuwaikh Industrial 1', ar: 'الشويخ الصناعية 1' }, { en: 'Shuwaikh Industrial 2', ar: 'الشويخ الصناعية 2' }, { en: 'Shuwaikh Industrial 3', ar: 'الشويخ الصناعية 3' }, { en: 'Shuwaikh Medical', ar: 'الشويخ الطبية' }, { en: 'Shuwaikh Residential', ar: 'الشويخ السكنية' }, { en: 'Sulaibikhat', ar: 'الصليبيخات' }, { en: 'Surra', ar: 'السرة' }, { en: 'Yarmouk', ar: 'اليرموك' } ] },
  { id: 'hawalli', name: { en: 'Hawalli', ar: 'حولي' }, areas: [
    { en: 'Al-Bedae', ar: 'البدع' }, { en: 'Bayan', ar: 'بيان' }, { en: 'Hawally', ar: 'حولي' }, { en: 'Hitteen', ar: 'حطين' }, { en: 'Jabriya', ar: 'الجابرية' }, { en: 'Maidan Hawally', ar: 'ميدان حولي' }, { en: 'Ministries Zone', ar: 'منطقة الوزارات' }, { en: 'Mishrif', ar: 'مشرف' }, { en: 'Mubarak Al-Abdullah - West Mishref', ar: 'مبارك العبدالله - غرب مشرف' }, { en: 'Rumaithiya', ar: 'الرميثية' }, { en: 'Salam', ar: 'السلام' }, { en: 'Salmiya', ar: 'السالمية' }, { en: 'Salwa', ar: 'سلوى' }, { en: 'Shaab', ar: 'الشعب' }, { en: 'Shuhada', ar: 'الشهداء' }, { en: 'Siddiq', ar: 'الصديق' }, { en: 'Zahra', ar: 'الزهراء' } ] },
  { id: 'farwaniya', name: { en: 'Farwaniya', ar: 'الفروانية' }, areas: [
    { en: 'Abdullah Al-Mubarak', ar: 'عبدالله المبارك' }, { en: 'Airport', ar: 'المطار' }, { en: 'Andalous', ar: 'الأندلس' }, { en: 'Ardhiya', ar: 'العارضية' }, { en: 'Ardhiya 4', ar: 'العارضية 4' }, { en: 'Ardiya Small Industrial', ar: 'العارضية الحرفية' }, { en: 'Ardiya Storage Zone', ar: 'العارضية المخازن' }, { en: 'Ashbeliah', ar: 'اشبيلية' }, { en: 'Dhajeej', ar: 'الضجيج' }, { en: 'Farwaniya', ar: 'الفروانية' }, { en: 'Ferdous', ar: 'الفردوس' }, { en: 'Jeleeb Al-Shuyoukh', ar: 'جليب الشيوخ' }, { en: 'Khaitan', ar: 'خيطان' }, { en: 'Omariya', ar: 'العمرية' }, { en: 'Rabiya', ar: 'الرابية' }, { en: 'Rai', ar: 'الري' }, { en: 'Reggai', ar: 'الرقعي' }, { en: 'Rehab', ar: 'الرحاب' }, { en: 'Sabah Al-Nasser', ar: 'صباح الناصر' }, { en: 'Sheikh Saad Al Abdullah Airport', ar: 'مطار الشيخ سعد العبدالله' } ] },
  { id: 'mubarak', name: { en: 'Mubarak Al-Kabeer', ar: 'مبارك الكبير' }, areas: [
    { en: 'Abu Ftaira', ar: 'أبو فطيرة' }, { en: 'Abu Hasaniya', ar: 'أبو الحصانية' }, { en: 'Adan', ar: 'العدان' }, { en: 'Al Masayel', ar: 'المسايل' }, { en: 'Al-Qurain', ar: 'القرين' }, { en: 'Al-Qusour', ar: 'القصور' }, { en: 'Fnaitess', ar: 'الفنيطيس' }, { en: 'Messila', ar: 'المسيلة' }, { en: 'Mubarak Al-Kabir', ar: 'مبارك الكبير' }, { en: 'Sabah Al-Salem', ar: 'صباح السالم' }, { en: 'Sabhan Industrial', ar: 'صبحان الصناعية' }, { en: 'West Abu Fetera Small Industrial', ar: 'غرب أبو فطيرة الحرفية' } ] },
  { id: 'ahmadi', name: { en: 'Ahmadi', ar: 'الأحمدي' }, areas: [
    { en: 'Abu Halifa', ar: 'أبو حليفة' }, { en: 'Al-Ahmadi', ar: 'الأحمدي' }, { en: 'Dhaher', ar: 'الظهر' }, { en: 'Egaila', ar: 'العقيلة' }, { en: 'Fahad Al Ahmed', ar: 'فهد الأحمد' }, { en: 'Fahaheel', ar: 'الفحيحيل' }, { en: 'Fintas', ar: 'الفنطاس' }, { en: 'Hadiya', ar: 'هدية' }, { en: 'Jaber Al Ali', ar: 'جابر العلي' }, { en: 'Mahboula', ar: 'المهبولة' }, { en: 'Mangaf', ar: 'المنقف' }, { en: 'Riqqa', ar: 'الرقة' }, { en: 'Sabahiya', ar: 'الصباحية' }, { en: 'South Sabahiya', ar: 'جنوب الصباحية' } ] },
  { id: 'jahra', name: { en: 'Jahra', ar: 'الجهراء' }, areas: [
    { en: 'Al Naeem', ar: 'النعيم' }, { en: 'Alnasseem', ar: 'النسيم' }, { en: 'Aloyoun', ar: 'العيون' }, { en: 'Alqairawan', ar: 'القيروان' }, { en: 'Alqasr', ar: 'القصر' }, { en: 'Alsulaibiya', ar: 'الصليبية' }, { en: 'Alwaha', ar: 'الواحة' }, { en: 'Jahra Area', ar: 'الجهراء' }, { en: 'Saad Al Abdullah', ar: 'سعد العبدالله' } ] },
];

/** A governorate by its id, or by its English or Arabic name (the live orders carry the name). */
export const findGov = (v: string | undefined) => (v ? governorates.find(g => g.id === v || g.name.en.toLowerCase() === v.toLowerCase() || g.name.ar === v) : undefined);

export type Address = {
  id: string; label: string; governorate: string; area: string; block: string; street: string;
  avenue?: string; house: string; floor?: string; apartment?: string; notes?: string; isDefault?: boolean;
  /** Live site: who receives it and their phone (local digits, no +965). */
  recipient?: string; phone?: string;
  /** The pin dropped on the map, when the customer set one. */
  lat?: number; lng?: number;
};

/* ---------------- Orders, customers ---------------- */
/** Every stage the database knows. artwork, ready and delivery are kept only so older orders still read. */
const STAGE_KEYS = ['new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered'] as const;
/** The stages in use: production, pickup and delivery run in Prime Flow, so the store shows Received → In production → Completed. */
export const STAGES: Stage[] = ['new', 'production', 'delivered'];
/** Proofs are sent and approved in Prime Flow now; these stages stay only so older orders still read. */
export const PROOF_STAGES: Stage[] = ['proof', 'approved'];
export function flowFor(_o: { proof: 'none' | 'sent' | 'approved' | 'changes'; stage: Stage }): Stage[] {
  return STAGES;
}
export type Stage = typeof STAGE_KEYS[number] | 'cancelled' | 'failed';
export const stageLabel: Record<Stage, L10n> = {
  new: { en: 'Received', ar: 'تم الاستلام' },
  artwork: { en: 'Artwork check', ar: 'مراجعة التصميم' },
  proof: { en: 'Proof sent', ar: 'تم إرسال البروفة' },
  approved: { en: 'Approved', ar: 'تمت الموافقة' },
  production: { en: 'In production', ar: 'قيد الإنتاج' },
  ready: { en: 'Ready', ar: 'جاهز' },
  delivery: { en: 'Out for delivery', ar: 'خرج للتوصيل' },
  delivered: { en: 'Completed', ar: 'مكتمل' },
  cancelled: { en: 'Cancelled', ar: 'ملغي' },
  failed: { en: 'Failed payment', ar: 'فشل الدفع' },
};
export const stageTone: Record<Stage, 'info' | 'warn' | 'ok' | 'danger' | 'muted'> = {
  new: 'info', artwork: 'warn', proof: 'warn', approved: 'info', production: 'info', ready: 'ok', delivery: 'info', delivered: 'ok', cancelled: 'muted', failed: 'danger',
};

export type Customer = { id: number; name: string; nameAr: string; company?: string; phone: string; email: string; whatsapp: boolean; orders: number; spent: number; since: string; governorate: string; addresses: Address[] };

const cust = (id: number, name: string, nameAr: string, phone: string, gov: string, area: string, orders: number, spent: number, since: string, company?: string, whatsapp = true): Customer => ({
  id, name, nameAr, company, phone, whatsapp, orders, spent, since, governorate: gov,
  email: name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '') + '@example.com',
  addresses: [{ id: `a${id}`, label: company ? 'Office' : 'Home', governorate: gov, area, block: String((id % 12) + 1), street: String((id * 7) % 40 + 1), house: String((id * 13) % 90 + 1), isDefault: true }],
});

export const customers: Customer[] = [
  cust(1, 'Noura Al-Mutairi', 'نورة المطيري', '+965 5550 1201', 'hawalli', 'Salmiya', 14, 486.25, '2024-03-11', 'Bloom Café'),
  cust(2, 'Abdullah Al-Enezi', 'عبدالله العنزي', '+965 5550 1202', 'capital', 'Shuwaikh', 6, 212.5, '2025-01-20'),
  cust(3, 'Dana Al-Rashidi', 'دانة الرشيدي', '+965 5550 1203', 'ahmadi', 'Mangaf', 9, 341.75, '2024-08-02', 'Dana Sweets'),
  cust(4, 'Yousef Al-Kandari', 'يوسف الكندري', '+965 5550 1204', 'mubarak', 'Qurain', 3, 64.5, '2025-06-14'),
  cust(5, 'Maryam Al-Ajmi', 'مريم العجمي', '+965 5550 1205', 'jahra', 'Saad Al-Abdullah', 5, 128, '2025-02-28', undefined, false),
  cust(6, 'Khaled Al-Shammari', 'خالد الشمري', '+965 5550 1206', 'farwaniya', 'Ardiya', 11, 690.4, '2023-11-05', 'Nuqat Studio'),
  cust(7, 'Hessa Al-Otaibi', 'حصة العتيبي', '+965 5550 1207', 'capital', 'Kaifan', 2, 41.25, '2025-10-30'),
  cust(8, 'Fahad Al-Azmi', 'فهد العازمي', '+965 5550 1208', 'ahmadi', 'Fahaheel', 7, 255.9, '2024-05-18', 'Azmi Trading'),
  cust(9, 'Sara Al-Hajri', 'سارة الهاجري', '+965 5550 1209', 'hawalli', 'Jabriya', 4, 97.5, '2025-04-09'),
  cust(10, 'Bader Al-Fadhli', 'بدر الفضلي', '+965 5550 1210', 'capital', 'Yarmouk', 8, 402, '2024-01-22', 'Dar Al-Oud'),
  cust(11, 'Latifa Al-Dosari', 'لطيفة الدوسري', '+965 5550 1211', 'hawalli', 'Mishref', 3, 58.75, '2025-09-01'),
  cust(12, 'Ghadeer Behbehani', 'غدير بهبهاني', '+965 5550 1212', 'capital', 'Dasma', 12, 533.6, '2023-07-15', 'Ghadeer Events'),
];

export type OrderItem = { productId: number; name: L10n; img: string; qty: number; spec: (string | L10n)[]; total: number; artwork: 'uploaded' | 'designer' | 'missing' | /** a ready-made product: nothing to send */ 'none'; file?: string;
  /** Connected store only: every choice the customer made, with its label, plus the uploaded files and a preview address when one exists. */
  /** Film length or sheets, for production */ production?: L10n;
  detail?: { group: L10n; value: L10n }[]; files?: { name: string; status: string }[]; previewUrl?: string };
export type OrderAddress = { governorate?: L10n; area?: L10n; block?: string; street?: string; avenue?: string; house?: string; building?: string; floor?: string; apartment?: string; notes?: string; location?: { lat: number; lng: number } };
export type Order = {
  /** The whole order's film length and sheet counts, one per material (connected back office only). */
  production?: { material: L10n; amount: L10n }[];
  id: number; number: string; test?: boolean; seen?: boolean; coupon?: string; customerId: number; created: string; due: string; stage: Stage; items: OrderItem[];
  /** Orders board: when it was promised (48 hours after payment and file, Fridays skipped; absent while waiting for a file), when it was completed, when the review email went out. */
  promisedAt?: string; completedAt?: string; reviewSentAt?: string; area?: L10n;
  subtotal: number; delivery: number; discount: number; total: number;
  payment: { method: 'knet' | 'card' | 'deema'; status: 'paid' | 'pending' | 'failed' | 'refunded'; ref: string; /** the payment company's numbers */ tranId?: string; trackId?: string; instalmentsPaid?: number };
  shipping: { method: 'delivery' | 'pickup' | 'digital'; tracking?: string; driver?: string; eta?: string; /** Google Maps link to the customer's pin */ mapUrl?: string };
  proof: 'none' | 'sent' | 'approved' | 'changes';
  companyInvoice?: { name: string; crn?: string };
  late?: boolean; notes: { by: string; at: string; text: string }[];
  /** Connected store only: who this order is for, exactly as this order has it (a customer's other orders may say something else). */
  contact?: { name: string; phone: string; address?: OrderAddress };
  /** Connected store only: what the invoice needs beyond the screens. */
  extra?: { email?: string; phone?: string; customerNote?: string; address?: L10n; payGateway?: string; taxNumber?: string };
};

const p = (id: number) => products.find(x => x.id === id)!;
const item = (pid: number, qty: number, spec: string[], total: number, artwork: OrderItem['artwork'] = 'uploaded', file?: string): OrderItem =>
  ({ productId: pid, name: p(pid).name, img: p(pid).images[0], qty, spec, total, artwork, file: artwork === 'uploaded' ? file ?? `${p(pid).slug}-print.pdf` : undefined });

const day = (offsetH: number) => new Date(Date.UTC(2026, 11, 15, 9, 0) + offsetH * 3600e3).toISOString();

type Seed = [number, number, Stage, number, OrderItem[], Order['payment']['method'], Order['payment']['status'], Order['proof'], boolean?, Order['shipping']['method']?];
const seeds: Seed[] = [
  [10498, 1, 'new', -1, [item(101, 500, ['Matte 350gsm', 'Double-sided', 'Spot UV'], 18.488)], 'knet', 'paid', 'none'],
  [10497, 3, 'new', -2, [item(104, 250, ['Circle', '5 × 5 cm', 'White vinyl'], 14.375), item(110, 100, ['Custom shape', 'Gold foil'], 29)], 'deema', 'paid', 'none'],
  [10496, 6, 'artwork', -4, [item(103, 500, ['25 × 10 × 32 cm', '230gsm', 'Twisted paper'], 162)], 'card', 'paid', 'none'],
  [10495, 9, 'artwork', -6, [item(106, 100, ['10 × 15 cm', 'Matte 350gsm'], 26, 'designer')], 'knet', 'paid', 'none'],
  [10494, 12, 'proof', -20, [item(102, 100, ['20 × 20 × 8 cm', 'Gold foil'], 149.25)], 'knet', 'paid', 'sent'],
  [10493, 2, 'proof', -26, [item(101, 250, ['Cotton 600gsm', 'Single-sided'], 12.6)], 'deema', 'paid', 'sent', true],
  [10492, 8, 'proof', -30, [item(107, 50, ['16', 'A4', 'Perfect bound'], 132)], 'card', 'paid', 'changes'],
  [10491, 10, 'approved', -28, [item(105, 50, ['A5', 'Offset 80gsm'], 98)], 'knet', 'paid', 'approved'],
  [10490, 1, 'production', -48, [item(103, 250, ['18 × 8 × 22 cm', '250gsm', 'Ribbon'], 102.85)], 'knet', 'paid', 'approved', true],
  [10489, 4, 'production', -50, [item(104, 500, ['Square', '7 × 7 cm', 'Paper sticker'], 24.7)], 'knet', 'paid', 'approved'],
  [10488, 11, 'production', -54, [item(108, 10, ['A4', 'Gloss lamination'], 30, 'designer')], 'deema', 'paid', 'approved'],
  [10487, 5, 'ready', -70, [item(110, 50, ['Circle', 'Matte 350gsm', 'None'], 12)], 'card', 'paid', 'approved', false, 'pickup'],
  [10486, 7, 'ready', -72, [item(106, 50, ['15 × 21 cm', 'Gloss 350gsm'], 20.25)], 'knet', 'paid', 'approved'],
  [10485, 12, 'delivery', -76, [item(109, 500, ['28 × 8 cm', 'Kraft 120gsm'], 104)], 'knet', 'paid', 'approved'],
  [10484, 6, 'delivery', -80, [item(101, 1000, ['Soft-touch 400gsm', 'Double-sided', 'Gold foil'], 33.57)], 'deema', 'paid', 'approved'],
  [10483, 3, 'delivered', -100, [item(102, 50, ['15 × 15 × 5 cm', 'None'], 62)], 'card', 'paid', 'approved'],
  [10482, 10, 'delivered', -120, [item(103, 1000, ['32 × 12 × 42 cm', '230gsm', 'Flat paper'], 348)], 'knet', 'paid', 'approved'],
  [10481, 8, 'delivered', -140, [item(104, 1000, ['Custom shape', '10 × 10 cm', 'Clear vinyl'], 87.8)], 'deema', 'paid', 'approved'],
  [10480, 9, 'cancelled', -150, [item(105, 25, ['A6', 'Offset 80gsm'], 39)], 'knet', 'refunded', 'none'],
  [10479, 2, 'failed', -3, [item(101, 500, ['Gloss 350gsm', 'Single-sided'], 9.25)], 'card', 'failed', 'none'],
];

export const orders: Order[] = seeds.map(([num, cid, seedStage, h, items, method, status, proof, late, ship]) => {
  const stage: Stage = seedStage === 'artwork' ? 'new' : seedStage === 'ready' || seedStage === 'delivery' ? 'production' : seedStage;   // demo data predates the 3-stage flow
  const subtotal = Math.round(items.reduce((s, i) => s + i.total, 0) * 1000) / 1000;
  const delivery = ship === 'pickup' ? 0 : 2;
  const discount = num % 5 === 0 ? Math.round(subtotal * 0.1 * 1000) / 1000 : 0;
  const c = customers.find(x => x.id === cid)!;
  return {
    id: num, number: `PP-${num}`, customerId: cid, created: day(h), due: day(h + 24 * Math.max(...items.map(i => p(i.productId).turnaround)) + 24),
    stage, items, subtotal, delivery, discount, total: Math.round((subtotal + delivery - discount) * 1000) / 1000,
    payment: { method, status, ref: method === 'deema' ? `DM-${num * 7}` : `UP-${num}${method === 'knet' ? 'K' : 'C'}`, instalmentsPaid: method === 'deema' ? 1 : undefined },
    shipping: { method: ship ?? 'delivery',  },
    proof: PROOF_STAGES.includes(stage) || items.some(i => p(i.productId).proof) ? proof : 'none', late, notes: num % 3 === 0 ? [{ by: 'Reem', at: day(h + 2), text: 'Customer asked for the logo 10% larger.' }] : [],
    companyInvoice: c.company && num % 2 === 0 ? { name: c.company, crn: '' } : undefined,
  };
});

export const customerOf = (o: Order) => customers.find(c => c.id === o.customerId)!;

/** 14 days of revenue for charts, oldest first. */
export const revenue14 = [412.5, 388.25, 520.75, 301.4, 466, 610.8, 702.35, 455.1, 398.6, 540.25, 621.9, 587.45, 498.3, 655.7];
export const orders14 = [11, 9, 14, 8, 12, 16, 19, 12, 10, 14, 17, 15, 13, 18];
