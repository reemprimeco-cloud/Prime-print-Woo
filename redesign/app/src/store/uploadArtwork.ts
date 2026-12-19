import { api } from '../shared/api';

/** Matches the server and the file storage cap (50 MB on the current storage plan). */
export const UPLOAD_MAX_MB = 50;
export class TooLargeError extends Error {}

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
