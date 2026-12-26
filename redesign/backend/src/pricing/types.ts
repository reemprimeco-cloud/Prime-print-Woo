import type { Sale } from './sale.ts';

/** Shapes mirror the database (db/schema.sql). The pricing code never talks to the database itself: callers load the rows and pass them in. */
import type { CupDesign } from '../print/cupMock.ts';
import type { StandPlan } from '../print/stand.ts';
import type { CalPlan } from '../print/photoCal.ts';
import type { CardDesign } from '../print/cardDesign.ts';
export type OptionValueRow = { key: string; mult: number; add: number; isDefault?: boolean; /** this choice's own total per quantity (each size its own price) */ tiers?: PriceTierRow[]; /** this choice's price per piece, added for every piece (a variable product's price can come from its choices alone) */ unit?: number };
export type OptionGroupRow = { key: string; kind: 'choice' | 'addon_text' | 'addon_file'; required: boolean; values: OptionValueRow[] };
export type PriceTierRow = { qty: number; base: number };
export type PricingModel = 'tiered' | 'area_formula' | 'paper_bag' | 'diecut_cards' | 'paper_sticker' | 'pp_sticker' | 'uv_dtf';

/** Extra fields a product asks for at checkout (custom text, event date, add-ons with a price…), imported from the old store's add-on forms. */
export type ExtraField = {
  key: string; type: 'note' | 'text' | 'textarea' | 'date' | 'choice' | 'multi';
  label: { en: string; ar: string }; required?: boolean;
  minDays?: number;   // date fields: the earliest date is this many days after the order (time to make it)
  options?: { key: string; label: { en: string; ar: string }; price: number }[];   // choice and multi: a fixed fee per order line for each option picked
};

export type CatalogProduct = {
  id: number;
  /** for coupons limited to categories */
  categoryId?: number | null;
  status: 'draft' | 'published' | 'archived';
  inStock: boolean;
  /** pieces left when the stock is counted */
  stockQty?: number | null;
  /** simple and digital products have one price; variable ones use options and quantity tiers. */
  kind?: 'simple' | 'variable' | 'digital';
  pricingModel: PricingModel;
  pricingConfig: Record<string, unknown>;
  minOrderTotal?: number | null;
  tiers: PriceTierRow[];
  groups: OptionGroupRow[];
  extras?: ExtraField[];
  sale?: Sale | null;
};

/** What the browser sends for one cart line. Only inputs, never prices. */
export type LineInput = {
  productId: number;
  qty: number;
  options?: Record<string, string>;   // group key → value key
  extras?: Record<string, string | string[]>;   // extra field key → text, date, option key, or option keys
  bag?: { w: number; h: number; d: number; paper: string; handle: string };
  /** Stickers and UV DTF: size in cm, plus optional lamination (stickers) or cutting (UV DTF). `shape` is recorded for production and never changes the price. */
  /** Die-cut cards: size in cm, lamination (none / matt / gloss), sides, and shape (recorded, never priced). */
  diecut?: { w: number; h: number; lamination?: '' | 'matt' | 'gloss'; sides?: 'single' | 'double'; shape?: string; /** bookmarks: a punched hole, free */ hole?: boolean };
  sticker?: { w: number; h: number; lamination?: boolean; cutting?: boolean; shape?: string; /** each piece is a ready sheet of this size with a group of kiss-cut stickers; the size (w, h) then comes from it */ set?: 'A4' | 'A5' | 'A6'; /** UV DTF sheets: standing or lying on the roll, as the customer chose; without it, whichever uses less film */ lay?: 'up' | 'side'; /** paper and PP sheets: the customer saw the cut lines and agreed. Never priced. */ approved?: true; /** UV DTF: print the design with its background; the customer confirms it, the price is the same */ background?: boolean };
  /** Printed cups: the approved sticker outside and inside the cup. Never priced. */
  cup?: CupDesign;
  /** Door stands: the approved cut line and the picture's place. Never priced. */
  stand?: StandPlan;
  /** Photo calendar: the picture of each month. */
  months?: CalPlan;
  /** Tags and bookmarks: where the customer placed and approved the design on each side. Kept with the line for the print files, never priced. */
  design?: CardDesign;
};

/** A cart line as it arrives at checkout: the pricing inputs plus how the artwork will be supplied. */
export type OrderLineInput = LineInput & { artwork?: 'uploaded' | 'designer' | 'later'; /** an accepted quote's secret: the price and choices come from it */ quote?: string };

export type PricedLine = {
  productId: number;
  qty: number;
  unit: number;          // KWD, 3 decimals
  total: number;         // KWD, 3 decimals
  base?: number;
  /** the line's price without the sale, when the product is on sale */
  was?: number;
  lines: { group: string; value: string; delta: number }[];
  /** True when the run is too large to price online: it must go through a quote, not the cart. */
  quote?: boolean;
  detail?: Record<string, unknown>;
};

export type PricingErrorCode =
  | 'NO_PRICE' | 'PRODUCT_UNAVAILABLE' | 'BAD_QTY' | 'UNKNOWN_OPTION' | 'UNKNOWN_VALUE' | 'MISSING_OPTION'
  | 'MODEL_NOT_SUPPORTED' | 'BAD_SIZE' | 'QUOTE_ONLY' | 'COUPON_INVALID' | 'EMPTY_CART' | 'OUT_OF_STOCK';

export class PricingError extends Error {
  code: PricingErrorCode;
  field?: string;
  constructor(code: PricingErrorCode, message: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

/** KWD has 3 decimals: round exactly like the storefront does. */
export const kwd = (n: number) => Math.round(n * 1000) / 1000;
