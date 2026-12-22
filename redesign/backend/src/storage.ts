/**
 * Where the files of digital products live. Two drivers, same interface:
 *  - supabase: a PRIVATE bucket. The browser uploads straight to it with a one-time signed URL (so big files do not pass through the
 *    serverless function), and customers download through a signed URL that lives 60 seconds. The service key stays on the server.
 *  - local: a folder on the server's disk (development and tests).
 * Nothing here is ever public: a file is reachable only through /downloads/:token, which counts the download first.
 */
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';

export type UploadPlan = { method: 'PUT'; url: string; headers: Record<string, string>; direct: boolean };
export type FileStore = {
  prepareUpload(key: string, o: { contentType: string; size: number; localUrl: string }): Promise<UploadPlan>;
  /** Size in bytes when the file exists, otherwise null. */
  info(key: string): Promise<{ size: number } | null>;
  /** A response that delivers the file as an attachment (a stream, or a short-lived redirect). */
  serve(key: string, filename: string): Promise<Response | null>;
  /** A link that reads the file for `seconds` (the designer's images, fetched by the editor and the print service). */
  link?(key: string, seconds: number): Promise<string | null>;
  remove(key: string): Promise<void>;
  /** Copies a file inside the storage, whatever its size. False when the source is gone. */
  copy(from: string, to: string): Promise<boolean>;
  /** The whole file in memory (server-side processing of small files), or null when it is missing or larger than `maxBytes`. */
  read(key: string, maxBytes: number): Promise<Buffer | null>;
  /** Stores bytes made on the server (never called with customer input directly). */
  write(key: string, data: Buffer, contentType: string): Promise<void>;
  /** Names directly under a folder: files as they are, sub-folders with a trailing '/'. */
  list(prefix: string): Promise<string[]>;
  /** local driver only: write the uploaded bytes. */
  save?(key: string, body: ReadableStream<Uint8Array> | null): Promise<number>;
};

/** Largest file a customer may send: 500 GB, the most Supabase Pro allows per file (the project's global storage limit must be set to match). MAX_UPLOAD_MB lowers it. */
export const MAX_BYTES = (Number(process.env.MAX_UPLOAD_MB) || 500 * 1024) * 1024 * 1024;
export const ALLOWED_EXT = ['pdf', 'zip', 'png', 'jpg', 'jpeg', 'svg', 'psd', 'ai', 'eps', 'tif', 'tiff', 'mp4', 'mov', 'mp3', 'wav', 'docx', 'xlsx', 'pptx', 'txt', 'csv'];
export const safeName = (n: string) => n.normalize('NFKD').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').replace(/^\.+/, '').slice(0, 100) || 'file';

export function localStore(dir: string): FileStore {
  const root = resolve(dir);
  const path = (key: string) => { const p = resolve(root, key); if (!p.startsWith(root + sep)) throw new Error('bad key'); return p; };
  return {
    prepareUpload: async (_k, o) => ({ method: 'PUT', url: o.localUrl, headers: { 'x-prime-upload': '1', 'content-type': 'application/octet-stream' }, direct: false }),
    info: async key => { const s = await stat(path(key)).catch(() => null); return s?.isFile() ? { size: s.size } : null; },
    serve: async (key, filename) => {
      const s = await stat(path(key)).catch(() => null);
      if (!s?.isFile()) return null;
      return new Response(Readable.toWeb(createReadStream(path(key))) as ReadableStream, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(s.size), 'content-disposition': `attachment; filename="${safeName(filename)}"`, 'cache-control': 'no-store' } });
    },
    remove: async key => { await rm(path(key), { force: true }); },
    copy: async (from, to) => { const d = path(to); await mkdir(dirname(d), { recursive: true }); return copyFile(path(from), d).then(() => true, () => false); },
    list: async prefix => { const d = await readdir(path(prefix.replace(/\/$/, '') || '.'), { withFileTypes: true }).catch(() => []); return d.map(e => (e.isDirectory() ? `${e.name}/` : e.name)); },
    read: async (key, maxBytes) => { const st = await stat(path(key)).catch(() => null); if (!st?.isFile() || st.size > maxBytes) return null; return readFile(path(key)); },
    write: async (key, data) => { const p = path(key); await mkdir(dirname(p), { recursive: true }); await writeFile(p, data); },
    save: async (key, body) => {
      const p = path(key); await mkdir(dirname(p), { recursive: true });
      if (!body) { await writeFile(p, ''); return 0; }
      const chunks: Uint8Array[] = []; let n = 0;
      const reader = body.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > MAX_BYTES) throw new Error('too large'); chunks.push(value); }
      await writeFile(p, Buffer.concat(chunks)); return n;
    },
  };
}

export function supabaseStore(o: { url: string; serviceKey: string; bucket?: string; fetchImpl?: typeof fetch }): FileStore {
  const base = o.url.replace(/\/$/, '') + '/storage/v1', bucket = o.bucket ?? 'digital-files', f = o.fetchImpl ?? fetch;
  // New-style secret keys (sb_secret_…) are not JWTs and go only in the apikey header; the old service_role JWT is also sent as a bearer token.
  const auth: Record<string, string> = o.serviceKey.startsWith('sb_secret_') ? { apikey: o.serviceKey } : { authorization: `Bearer ${o.serviceKey}`, apikey: o.serviceKey };
  const enc = (key: string) => key.split('/').map(encodeURIComponent).join('/');
  const call = (path: string, init: RequestInit = {}) => f(base + path, { ...init, headers: { ...auth, ...(init.headers as Record<string, string> | undefined) } });
  return {
    prepareUpload: async (key, o2) => {
      const r = await call(`/object/upload/sign/${bucket}/${enc(key)}`, { method: 'POST' });
      if (!r.ok) throw new Error(`storage refused the upload plan (HTTP ${r.status})`);
      const j = await r.json() as { url?: string };
      if (!j.url) throw new Error('storage returned no upload url');
      return { method: 'PUT', url: base + j.url.replace(/^\/storage\/v1/, ''), headers: { 'content-type': o2.contentType || 'application/octet-stream' }, direct: true };
    },
    info: async key => {
      const r = await call(`/object/info/${bucket}/${enc(key)}`);
      if (!r.ok) return null;
      const j = await r.json() as { size?: number; metadata?: { size?: number } };
      return { size: Number(j.size ?? j.metadata?.size ?? 0) };
    },
    serve: async (key, filename) => {
      const r = await call(`/object/sign/${bucket}/${enc(key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }) });
      if (!r.ok) return null;
      const j = await r.json() as { signedURL?: string };
      if (!j.signedURL) return null;
      const url = base + j.signedURL.replace(/^\/storage\/v1/, '') + `&download=${encodeURIComponent(safeName(filename))}`;
      return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
    },
    link: async (key, seconds) => {
      const r = await call(`/object/sign/${bucket}/${enc(key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: seconds }) });
      if (!r.ok) return null;
      const j = await r.json() as { signedURL?: string };
      return j.signedURL ? base + j.signedURL.replace(/^\/storage\/v1/, '') : null;
    },
    remove: async key => { await call(`/object/${bucket}/${enc(key)}`, { method: 'DELETE' }).catch(() => undefined); },
    copy: async (from, to) => (await call('/object/copy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bucketId: bucket, sourceKey: from, destinationKey: to }) })).ok,
    list: async prefix => {
      const r = await call(`/object/list/${bucket}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prefix: prefix.replace(/\/$/, ''), limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } }) });
      if (!r.ok) return [];
      const j = await r.json() as { name: string; id: string | null }[];
      return j.filter(x => x.name && x.name !== '.emptyFolderPlaceholder').map(x => (x.id ? x.name : `${x.name}/`));
    },
    read: async (key, maxBytes) => {
      const r = await call(`/object/${bucket}/${enc(key)}`);
      if (!r.ok) return null;
      if (Number(r.headers.get('content-length') ?? 0) > maxBytes) { await r.body?.cancel(); return null; }
      const b = Buffer.from(await r.arrayBuffer());
      return b.length > maxBytes ? null : b;
    },
    write: async (key, data, contentType) => {
      const r = await call(`/object/${bucket}/${enc(key)}`, { method: 'POST', headers: { 'content-type': contentType, 'x-upsert': 'true' }, body: new Uint8Array(data) });
      if (!r.ok) throw new Error(`storage refused the file (HTTP ${r.status})`);
    },
  };
}
