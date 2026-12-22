/** Shop contact details. One place to change them. */
export const SHOP_WA = '96565068000';
export const SHOP_PHONE = '+965 6506 8000';
/** wa.me link with a prefilled message. */
export const waUrl = (text?: string) => `https://wa.me/${SHOP_WA}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const SHOP_EMAIL = 'sales@primekw.net';
export const SHOP_INSTAGRAM = 'prime_kw';
export const INSTAGRAM_URL = `https://instagram.com/${SHOP_INSTAGRAM}`;
