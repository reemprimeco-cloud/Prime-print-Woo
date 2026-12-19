import { api } from '../shared/api';

import { publicConfig } from '../shared/config';

/** Largest file the server accepts (500 GB on the Supabase Pro plan). The live value comes from the server; file storage may still refuse a file, which is handled the same way. */
export let UPLOAD_MAX_MB = 500 * 1024;
void publicConfig().then(c => { if (c.maxUploadMb) UPLOAD_MAX_MB = c.maxUploadMb; });
export class TooLargeError extends Error {}
/** Tells the order that this item's file will come by email or WhatsApp (staff see a note). Never throws. */
export async function markSendLater(number: string, token: string, itemId: number, f: { name: string; size: number }) {
  await api.post(`/orders/${encodeURIComponent(number)}/items/${itemId}/send-later?token=${encodeURIComponent(token)}`, { fileName: f.name, sizeMb: Math.round(f.size / 1048576) }).catch(() => undefined);
}
export const sizeLabel = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1048576)} MB`);
export const limitLabel = () => (UPLOAD_MAX_MB >= 1024 ? `${Math.round(UPLOAD_MAX_MB / 1024)} GB` : `${UPLOAD_MAX_MB} MB`);

/** Sends one design file to an order item: the server hands out an upload address, the file goes straight to storage, then it is recorded. */
export async function uploadArtwork(number: string, token: string, itemId: number, f: File): Promise<void> {
  const base = `/orders/${encodeURIComponent(number)}/items/${itemId}/files`, q = `?token=${encodeURIComponent(token)}`;
  const plan = await api.post<{ key: string; upload: { url: string; headers: Record<string, string> } }>(`${base}/prepare${q}`, { fileName: f.name, size: f.size, contentType: f.type || 'application/octet-stream' });
  if (f.size > UPLOAD_MAX_MB * 1048576) throw new TooLargeError(`larger than ${UPLOAD_MAX_MB} MB`);
  const put = await fetch(plan.upload.url, { method: 'PUT', headers: plan.upload.headers, body: f });
  if (put.status === 413 || (put.status === 400 && /too ?large|EntityTooLarge/i.test(await put.text().catch(() => '')))) throw new TooLargeError('too large');
  if (!put.ok) throw new Error('upload');
  await api.post(`${base}/commit${q}`, { key: plan.key, fileName: f.name });
}
