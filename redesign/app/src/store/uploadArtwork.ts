import { api } from '../shared/api';

/** Sends one design file to an order item: the server hands out an upload address, the file goes straight to storage, then it is recorded. */
export async function uploadArtwork(number: string, token: string, itemId: number, f: File): Promise<void> {
  const base = `/orders/${encodeURIComponent(number)}/items/${itemId}/files`, q = `?token=${encodeURIComponent(token)}`;
  const plan = await api.post<{ key: string; upload: { url: string; headers: Record<string, string> } }>(`${base}/prepare${q}`, { fileName: f.name, size: f.size, contentType: f.type || 'application/octet-stream' });
  const put = await fetch(plan.upload.url, { method: 'PUT', headers: plan.upload.headers, body: f });
  if (!put.ok) throw new Error('upload');
  await api.post(`${base}/commit${q}`, { key: plan.key, fileName: f.name });
}
