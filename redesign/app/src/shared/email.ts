/**
 * The address as the server should get it. Copying from WhatsApp or a contact card, and phone autofill, can bring invisible characters along
 * (text-direction marks, zero-width spaces): the address looks right on screen but would be refused.
 */
export const cleanEmail = (v: string) => v.replace(/\p{Cf}/gu, '').trim().toLowerCase();
