import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived signed links for staff file downloads. The staff order page gets one per file, so the download works even where the
 * sign-in cookie is not sent (the iPhone Home Screen app and in-app browsers hand links to Safari). Only signed-in staff ever receive them.
 */
export const STAFF_LINK_HOURS = 12;
const sig = (secret: string, fileId: number, exp: number) => createHmac('sha256', secret).update(`staff-file.${fileId}.${exp}`).digest('base64url');
const urlName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-80) || 'file';

export function staffFileLink(secret: string, fileId: number, name: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + STAFF_LINK_HOURS * 3600;
  return `/staff/files/${fileId}/${exp}/${sig(secret, fileId, exp)}/${urlName(name)}`;
}
export function checkStaffFileLink(secret: string, fileId: number, exp: number, given: string, now = Date.now()) {
  if (!secret || !Number.isInteger(fileId) || !Number.isInteger(exp) || exp * 1000 < now) return false;
  const want = Buffer.from(sig(secret, fileId, exp)), got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}
