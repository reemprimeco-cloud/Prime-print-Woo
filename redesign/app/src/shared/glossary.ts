/**
 * Print-trade glossary: the fixed English → Arabic terms the shop uses.
 *
 * Reem enters products in English only. Arabic is produced automatically:
 *  1. Option labels and values (paper, finish, size, sides…) are looked up here.
 *     They are exact by construction: one approved Arabic term per English term.
 *  2. Free text (titles, descriptions) goes through machine translation on save,
 *     with this glossary passed in as required terminology, then is shown in the
 *     editor as "Auto-translated" with a one-click override and a lock.
 * The storefront never translates at view time; it reads the stored Arabic.
 */
export const GLOSSARY: Record<string, string> = {
  // size calculators
  'Cut each piece': 'قص كل قطعة',
  'Sticker sheet, kiss-cut': 'شيت ملصقات، قص نصفي', 'Sticker sheet, not cut': 'شيت ملصقات، بدون قص',
  'One side': 'وجه واحد',
  'With a hole': 'مع ثقب',
  'With background': 'مع الخلفية',
  'Without background': 'بدون خلفية',
  'Both sides': 'وجهان',
  'Matt lamination': 'سلوفان مطفي',
  'Star': 'نجمة',
  'Heart': 'قلب',
  'Hexagon': 'سداسي',
  'Triangle': 'مثلث',
  'Round': 'دائري',
  // products and categories
  'Business cards': 'بطاقات أعمال',
  'Tent cards': 'بطاقات طاولة',
  'Rigid boxes': 'علب فاخرة',
  'Paper bags': 'أكياس ورقية',
  'Notepads': 'نوت باد',
  'Booklets': 'كتيّبات',
  'Stickers & labels': 'ملصقات وستيكرات',
  'Binders': 'ملفات',
  'Sleeves': 'أغلفة',
  'Die-cut items': 'قطع بقص خاص',
  'Stationery': 'قرطاسية',
  'Packaging': 'تغليف',
  'Marketing': 'مطبوعات تسويقية',
  'Office': 'مكتبيات',
  'Stickers': 'ملصقات',
  // option groups
  'Size': 'المقاس',
  'Paper': 'الورق',
  'Quantity': 'الكمية',
  'Sides': 'الطباعة',
  'Finishing': 'التشطيب',
  'Shape': 'الشكل',
  'Pages': 'عدد الصفحات',
  'Handle': 'المقبض',
  'Lamination': 'لامنيشن (حماية)',
  'Material': 'الخامة',
  // option values
  'Matte 350gsm': 'مطفي 350 غم',
  'Gloss 350gsm': 'لامع 350 غم',
  'Soft-touch 400gsm': 'ملمس مخملي 400 غم',
  'Cotton 600gsm': 'قطني 600 غم',
  '230gsm': '230 غم',
  '250gsm': '250 غم',
  'Kraft 120gsm': 'كرافت 120 غم',
  'White art 170gsm': 'آرت أبيض 170 غم',
  'Offset 80gsm': 'أوفست 80 غم',
  'Grey board 2mm': 'كرتون رمادي 2 مم',
  'White vinyl': 'فينيل أبيض',
  'Clear vinyl': 'فينيل شفاف',
  'Paper sticker': 'ملصق ورقي',
  'Single-sided': 'وجه واحد',
  'Double-sided': 'وجهان',
  'None': 'بدون',
  'Rounded corners': 'زوايا دائرية',
  'Spot UV': 'سبوت يو في',
  'Gold foil': 'تذهيب',
  'Silver foil': 'تفضيض',
  'Matte lamination': 'سلوفان مطفي',
  'Gloss lamination': 'سلوفان لامع',
  'Embossing': 'بصمة بارزة',
  'Twisted paper': 'حبل ورقي ملفوف',
  'Ribbon': 'شريطة',
  'Flat paper': 'مقبض ورقي مسطح',
  'Square': 'مربع',
  'Circle': 'دائري',
  'Custom shape': 'شكل مخصص',
  'Rectangle': 'مستطيل',
  'Stapled': 'تدبيس',
  'Perfect bound': 'تجليد حراري',
  'Glued top': 'لصق علوي',
  'pcs': 'قطعة',
  // colours and common choices
  'Color': 'اللون', 'Design': 'التصميم', 'Design Color': 'لون التصميم', 'Black': 'أسود', 'White': 'أبيض', 'Red': 'أحمر', 'Green': 'أخضر', 'Blue': 'أزرق', 'Navy Blue': 'كحلي', 'Beige': 'بيج', 'Pink': 'وردي', 'Yellow': 'أصفر', 'Brown': 'بني', 'Grey': 'رمادي', 'Gold': 'ذهبي', 'Silver': 'فضي',
};

/** Exact glossary lookup; unknown terms fall back to English so nothing is
 *  ever shown half-translated. Sizes and numbers pass through unchanged. */
export function glossaryAr(en: string): string {
  if (GLOSSARY[en]) return GLOSSARY[en];
  if (/^[\d\s.×x\-–cmgsmA]+$/i.test(en)) return en.replace(/cm/g, 'سم').replace(/gsm/g, 'غم');
  return en;
}
