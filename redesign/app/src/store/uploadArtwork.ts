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

/** POP box layouts are printed 37 cm tall: at 300 DPI that is 4,370 px. Anything taller is only a heavier upload. */
export const POP_HEIGHT_PX = Math.round((37 / 2.54) * 300);
const MAX_CANVAS = 16_000_000;   // iPhone canvases stop at about 16.7 million pixels
/** Above this, decoding the whole picture can take the phone's browser down (a 70 MB PNG is hundreds of MB once opened): such files upload as they are and the server shrinks them. */
const SAFE_DECODE_PIXELS = 24_000_000;
const SAFE_DECODE_BYTES = 30 * 1048576;

/** Width and height read from the file header, without opening the picture. PNG and JPEG; null when unknown. */
async function headerSize(f: File): Promise<[number, number] | null> {
  const b = new Uint8Array(await f.slice(0, 256 * 1024).arrayBuffer());
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer); return [v.getUint32(16), v.getUint32(20)];
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
      i += 2 + len;
    }
  }
  return null;
}

/**
 * Scales a PNG or JPG down to `maxH` pixels tall in the browser (transparency kept), before it is uploaded.
 * Returns the original file when it is already small enough, is another type, or the browser cannot do it.
 */
export async function shrinkToHeight(f: File, maxH = POP_HEIGHT_PX): Promise<{ file: File; from?: [number, number]; to?: [number, number] }> {
  const jpg = f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name), png = f.type === 'image/png' || /\.png$/i.test(f.name);
  if ((!jpg && !png) || typeof createImageBitmap !== 'function') return { file: f };
  let full: ImageBitmap | null = null;
  try {
    const hs = await headerSize(f);
    if (!hs) { if (f.size > SAFE_DECODE_BYTES) return { file: f }; }
    else {
      if (hs[1] <= maxH * 1.02) return { file: f };                                  // already 37 cm or less
      if (hs[0] * hs[1] > SAFE_DECODE_PIXELS || f.size > SAFE_DECODE_BYTES * 4) return { file: f };   // too big to open safely on a phone: the server shrinks it
    }
    full = await createImageBitmap(f);
    const { width: w, height: h } = full;
    if (h <= maxH * 1.02) return { file: f };
    const tw = Math.max(1, Math.round((w * maxH) / h)), th = maxH;
    // Best: the browser decodes straight to the target size. Otherwise halve step by step, never past the iPhone canvas limit.
    let src: CanvasImageSource = full, sw = w, sh = h;
    try {
      const direct = await createImageBitmap(f, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'high' });
      if (direct.width === tw && direct.height === th) { src = direct; sw = tw; sh = th; } else direct.close();
    } catch { /* not supported here */ }
    while (sh > th * 2 || sw * sh > MAX_CANVAS) {
      const k = sw * sh * 0.25 > MAX_CANVAS ? Math.sqrt((MAX_CANVAS * 0.95) / (sw * sh)) : 0.5;   // halve, or jump straight under the canvas limit
      const nw = Math.max(tw, Math.round(sw * k)), nh = Math.max(th, Math.round(sh * k));
      if (nw >= sw) break;
      const c = document.createElement('canvas'); c.width = nw; c.height = nh;
      const x = c.getContext('2d'); if (!x) return { file: f };
      x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, nw, nh);
      src = c; sw = nw; sh = nh;
    }
    const c = document.createElement('canvas'); c.width = tw; c.height = th;
    const x = c.getContext('2d'); if (!x) return { file: f };
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, tw, th);
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', 0.95));
    if (!blob) return { file: f };                       // the print size is what matters, so the 37 cm version is used even in the rare case it is not smaller
    return { file: new File([blob], f.name, { type: blob.type, lastModified: Date.now() }), from: [w, h], to: [tw, th] };
  } catch { return { file: f }; }
  finally { full?.close(); }
}
