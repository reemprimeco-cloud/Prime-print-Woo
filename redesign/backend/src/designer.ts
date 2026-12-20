/**
 * Prime Designer in the new store: the routes the editor (redesign/designer/binder-editor) calls, ported from the WordPress
 * plugin prime-binder-designer 0.5.9 (class-rest-api.php, class-render-client.php). Same rules, same messages; only the
 * storage and database are the store's. The print service on the shop's NAS is unchanged.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context, Hono } from 'hono';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { FileStore } from './storage.ts';
import type { Settings } from './settings.ts';
import { isParametricTemplate, normalizeBagParams, normalizeParametricParams, parametricSpecFor, parametricSpecFromDesign } from '../../designer/binder-shared/src/index.ts';

export type DesignerDeps = {
  pool: Pool; store: FileStore | null; settings: Settings | undefined; siteUrl: string;
  limited: (c: Context, group: string, max: number) => boolean;
  isStaff: (c: Context) => Promise<boolean>;
};
type Row = {
  id: number; product_id: number | null; session_token: string; template: string; mode: string; design_json: unknown; status: 'draft' | 'rendering' | 'ready' | 'failed';
  validation_warnings: unknown; render_error: unknown; render_job_id: string | null; preview_key: string | null; proof_key: string | null; print_key: string | null; updated_at: Date;
};
const UPLOAD_TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const UPLOAD_MAX = 40 * 1024 * 1024;
const err = (c: Context, status: number, code: string, message: string, extra: Record<string, unknown> = {}) => c.json({ code, message, data: { status, ...extra } }, status as 400);

export const proofKind = (template: string) => (template === 'uvdtf' ? 'png' : 'rgb');
export const printKind = (template: string) => (template === 'uvdtf' ? 'tiff' : 'cmyk');
const EXT: Record<string, string> = { rgb: 'pdf', cmyk: 'pdf', png: 'png', tiff: 'tif' };
const MIME: Record<string, string> = { rgb: 'application/pdf', cmyk: 'application/pdf', png: 'image/png', tiff: 'image/tiff' };
const MAGIC: Record<string, string[]> = { rgb: ['%PDF-'], cmyk: ['%PDF-'], png: ['\x89PNG'], tiff: ['II*\0', 'MM\0*'] };
export const looksLike = (kind: string, b: Buffer) => (MAGIC[kind] ?? MAGIC.cmyk).some(m => b.subarray(0, m.length).toString('latin1') === m);

async function service(settings: Settings | undefined) {
  const v = settings ? await settings.values('designer') : {};
  const url = (v.url ?? '').trim().replace(/\/$/, ''), secret = v.secret ?? '';
  return /^https:\/\/[^\s/]+/.test(url) && secret.length >= 16 ? { url, secret } : null;
}
export const signBody = (secret: string, raw: string) => `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
export function verifySignature(secret: string, raw: string, header: string | undefined) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const want = Buffer.from(signBody(secret, raw)), got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function registerDesigner(app: Hono, d: DesignerDeps) {
  const { pool } = d;
  const P = '/designer-api';
  const token = (c: Context) => { const t = c.req.header('x-binder-session') ?? c.req.query('session_token') ?? ''; return /^[A-Za-z0-9-]{16,64}$/.test(t) ? t : ''; };
  const get = async (id: number) => (await pool.query<Row>('SELECT * FROM designs WHERE id = $1', [id])).rows[0];
  const owned = async (c: Context, id: number) => {
    const row = Number.isInteger(id) && id > 0 ? await get(id) : undefined;
    if (!row) return null;
    if (await d.isStaff(c)) return row;
    const t = token(c);
    return t && t.length === row.session_token.length && timingSafeEqual(Buffer.from(t), Buffer.from(row.session_token)) ? row : null;
  };
  const link = async (key: string | null, seconds: number) => (key && d.store?.link ? d.store.link(key, seconds) : null);
  const present = async (c: Context, row: Row) => ({
    id: row.id, design_id: row.id, product_id: row.product_id, template: row.template, mode: row.mode, status: row.status,
    preview_url: await link(row.preview_key, 7 * 86400), proof_url: await link(row.proof_key, 86400),
    validation_warnings: row.validation_warnings ?? [], errors: row.render_error ?? null, updated_at: row.updated_at,
    ...((await d.isStaff(c)) ? { print_url: await link(row.print_key, 3600) } : {}),
  });
  const update = (id: number, set: Record<string, unknown>) => {
    const keys = Object.keys(set);
    return pool.query(`UPDATE designs SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...keys.map(k => (set[k] !== null && typeof set[k] === 'object' ? JSON.stringify(set[k]) : set[k]))]);
  };
  const needToken = (c: Context) => (token(c) ? null : err(c, 401, 'binder_no_session', 'A session token is required.'));

  // ---- template geometry ----
  app.get(`${P}/template/:template`, async c => {
    const template = c.req.param('template');
    if (!isParametricTemplate(template)) return err(c, 404, 'binder_unknown_template', 'Unknown template.');
    const q = c.req.query();
    const params = template === 'bag' ? normalizeBagParams({ w_mm: q.w, h_mm: q.h, d_mm: q.d }) : normalizeParametricParams(template as 'sticker' | 'uvdtf', { w_mm: q.w, h_mm: q.h, shape: q.shape ?? 'rectangle' });
    if (!params) return err(c, 400, 'binder_bad_size', template === 'bag' ? 'Enter a bag width of 6–50 cm, a height of 8–60 cm and a depth of 3–25 cm.' : 'Enter a size between 1 and 100 cm (60 cm for a UV DTF transfer) and choose a shape.');
    const spec = parametricSpecFor(template, params);
    if (!spec) return err(c, 404, 'binder_unknown_template', 'Unknown template.');
    return c.json({ template, spec, binding: 'ltr', overlay_url: '' });   // the editor draws the sticker and bag guides from the spec
  });

  // ---- images for a design: straight to storage, then checked ----
  app.post(`${P}/upload/prepare`, async c => {
    const no = needToken(c); if (no) return no;
    if (d.limited(c, 'designer-up', 60)) return err(c, 429, 'binder_rate_limited', 'Too many requests. Please wait a while and try again.');
    if (!d.store) return err(c, 503, 'binder_upload_failed', 'File upload is not set up on this server.');
    const b = z.object({ fileName: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).optional() }).parse(await c.req.json());
    const ext = b.fileName.split('.').pop()?.toLowerCase() ?? '';
    if (!UPLOAD_TYPES[ext]) return err(c, 400, 'binder_upload_type', 'Upload a JPG, PNG or WebP image.');
    if (b.size > UPLOAD_MAX) return err(c, 413, 'binder_upload_size', 'The image is larger than 40 MB.');
    const key = `designs/uploads/${new Date().toISOString().slice(0, 10).replace(/-/g, '')}/${randomBytes(12).toString('hex')}.${ext === 'jpeg' ? 'jpg' : ext}`;
    const sig = createHmac('sha256', `designer-upload|${token(c)}`).update(key).digest('base64url');
    const upload = await d.store.prepareUpload(key, { contentType: UPLOAD_TYPES[ext], size: b.size, localUrl: `${P}/upload/content?key=${encodeURIComponent(key)}&sig=${sig}` });
    return c.json({ key, sig, upload });
  });
  app.put(`${P}/upload/content`, async c => {   // local storage only (development and tests)
    const key = c.req.query('key') ?? '', sig = c.req.query('sig') ?? '';
    if (!d.store?.save || !key.startsWith('designs/uploads/') || key.includes('..') || sig.length < 20) return err(c, 400, 'binder_upload_failed', 'Upload not allowed here.');
    return c.json({ ok: true, size: await d.store.save(key, c.req.raw.body) });
  });
  app.post(`${P}/upload/commit`, async c => {
    const no = needToken(c); if (no) return no;
    if (!d.store) return err(c, 503, 'binder_upload_failed', 'File upload is not set up on this server.');
    const b = z.object({ key: z.string().regex(/^designs\/uploads\/\d{8}\/[a-f0-9]{24}\.(jpg|png|webp)$/), sig: z.string().min(20).max(100) }).parse(await c.req.json());
    const want = createHmac('sha256', `designer-upload|${token(c)}`).update(b.key).digest('base64url');
    if (want !== b.sig) return err(c, 403, 'binder_upload_failed', 'This upload does not belong to this design session.');
    const buf = await d.store.read(b.key, UPLOAD_MAX);
    if (!buf) return err(c, 400, 'binder_upload_failed', 'The image did not arrive. Try again.');
    const sharp = (await import('sharp')).default;
    const m = await sharp(buf, { limitInputPixels: 200_000_000 }).metadata().catch(() => null);
    const mime = m?.format === 'jpeg' ? 'image/jpeg' : m?.format === 'png' ? 'image/png' : m?.format === 'webp' ? 'image/webp' : null;
    if (!m?.width || !m.height || !mime) { await d.store.remove(b.key); return err(c, 400, 'binder_upload_type', 'This file is not a readable JPG, PNG or WebP image.'); }
    const url = await link(b.key, 30 * 86400);
    if (!url) return err(c, 503, 'binder_upload_failed', 'The image could not be prepared. Try again.');
    return c.json({ url, source_px: { w: m.width, h: m.height }, bytes: buf.length, mime });
  });

  // ---- designs ----
  app.post(`${P}/design`, async c => {
    const no = needToken(c); if (no) return no;
    if (d.limited(c, 'designer-save', 240)) return err(c, 429, 'binder_rate_limited', 'Too many requests. Please wait a while and try again.');
    const b = z.object({ id: z.number().int().positive().optional(), session_token: z.string().optional(), product_id: z.number().int().positive(), template: z.string().max(20), mode: z.string().max(20), design_json: z.record(z.string(), z.unknown()), validation_warnings: z.unknown().optional() }).parse(await c.req.json());
    const ok = (await pool.query('SELECT 1 FROM products WHERE id = $1 AND designer_enabled', [b.product_id])).rowCount;
    if (!ok || !isParametricTemplate(b.template)) return err(c, 400, 'binder_bad_product', 'This product does not use this template.');
    const design = b.design_json as { template?: string; mode?: string; elements?: unknown };
    if (design.template !== b.template || design.mode !== b.mode || !Array.isArray(design.elements) || design.elements.length > 60) return err(c, 400, 'binder_bad_design', 'The design does not match its template.');
    if (!parametricSpecFromDesign(b.template, design)) return err(c, 400, 'binder_bad_design', 'The design does not carry a valid size.');
    const json = JSON.stringify(design);
    if (json.length > 900_000) return err(c, 413, 'binder_bad_design', 'The design is too large.');
    const warnings = b.validation_warnings === undefined ? null : JSON.stringify(b.validation_warnings);
    let id = b.id ?? 0;
    if (id) {
      const row = await owned(c, id);
      if (!row) return err(c, 404, 'binder_not_found', 'Design not found.');
      if (!['draft', 'failed'].includes(row.status)) return err(c, 409, 'binder_locked', 'This design has been submitted and can no longer be edited.');
      await pool.query("UPDATE designs SET template = $2, mode = $3, design_json = $4, validation_warnings = $5, status = 'draft', render_error = NULL, updated_at = now() WHERE id = $1", [id, b.template, b.mode, json, warnings]);
    } else {
      id = (await pool.query<{ id: number }>('INSERT INTO designs (product_id, session_token, template, mode, design_json, validation_warnings) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [b.product_id, token(c), b.template, b.mode, json, warnings])).rows[0].id;
    }
    return c.json(await present(c, (await get(id))!));
  });
  app.get(`${P}/design/:id`, async c => {
    const row = await owned(c, Number(c.req.param('id')));
    if (!row) return err(c, 404, 'binder_not_found', 'Design not found.');
    return c.json({ ...(await present(c, row)), design_json: row.design_json });
  });

  const payload = async (row: Row) => {
    const name = row.product_id ? (await pool.query<{ name_en: string }>('SELECT name_en FROM products WHERE id = $1', [row.product_id])).rows[0]?.name_en : null;
    const title = `Prime Printing design #${row.id}`;
    return { design_id: row.id, template: row.template, session_token: row.session_token, design_json: row.design_json, title: name ? `${name} — ${title}` : title };
  };
  const post = (svc: { url: string; secret: string }, path: string, body: unknown, ms: number) =>
    fetch(svc.url + path, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json', 'x-binder-secret': svc.secret }, body: JSON.stringify(body) });

  app.post(`${P}/design/:id/preview`, async c => {
    const row = await owned(c, Number(c.req.param('id')));
    if (!row) return err(c, 404, 'binder_not_found', 'Design not found.');
    const svc = await service(d.settings);
    if (!svc || !d.store) return err(c, 503, 'binder_not_configured', 'The design service is not available yet.');
    if (d.limited(c, 'designer-pv', 30)) return err(c, 429, 'binder_rate_limited', 'Too many requests. Please wait a while and try again.');
    const res = await post(svc, '/preview', await payload(row), 60_000).catch(() => null);
    if (!res) return err(c, 502, 'binder_service_unreachable', 'The design service could not be reached.');
    if (res.status !== 200 || !(res.headers.get('content-type') ?? '').startsWith('image/png')) {
      const body = await res.json().catch(() => ({})) as { errors?: unknown };
      return err(c, res.status === 422 ? 422 : 502, 'binder_preview_failed', 'A preview could not be made.', { errors: body.errors ?? [] });
    }
    const key = `designs/${row.id}/preview-${randomBytes(8).toString('hex')}.png`;
    await d.store.write(key, Buffer.from(await res.arrayBuffer()), 'image/png');
    if (row.preview_key) await d.store.remove(row.preview_key);
    await update(row.id, { preview_key: key });
    return c.json({ id: row.id, preview_url: await link(key, 7 * 86400) });
  });

  const finishFailed = (row: Row, errors: unknown[], code: string) => update(row.id, { status: 'failed', render_error: errors.length ? errors : [{ code, severity: 'error' }] });
  const finishReady = async (row: Row, outcome: { files?: Record<string, string>; pdf_rgb_url?: string; pdf_cmyk_url?: string; warnings?: unknown[] }) => {
    const svc = await service(d.settings);
    if (!svc || !d.store) return 'not configured';
    const keys: Record<string, string> = {};
    for (const kind of [proofKind(row.template), printKind(row.template)]) {
      const url = outcome.files?.[kind] ?? (kind === 'rgb' ? outcome.pdf_rgb_url : kind === 'cmyk' ? outcome.pdf_cmyk_url : undefined);
      if (!url) { await finishFailed(row, [], 'missing_file'); return 'missing_file'; }
      // only files from the print service itself, never a redirect
      if (new URL(url).host !== new URL(svc.url).host) { await finishFailed(row, [], 'foreign_file'); return 'foreign_file'; }
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(180_000) }).catch(() => null);
      const buf = r && r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null;
      if (!buf || !looksLike(kind, buf)) { await update(row.id, { render_error: { download: kind, error: buf ? 'wrong file type' : 'download failed' } }); return 'download_failed'; }
      const key = `designs/${row.id}/${kind === proofKind(row.template) ? 'proof' : 'print'}-${row.id}.${EXT[kind]}`;
      await d.store.write(key, buf, MIME[kind]);
      keys[kind] = key;
    }
    const warnings = [...(Array.isArray(row.validation_warnings) ? row.validation_warnings : []), ...(outcome.warnings ?? [])];
    await update(row.id, { status: 'ready', proof_key: keys[proofKind(row.template)], print_key: keys[printKind(row.template)], validation_warnings: warnings, render_error: null });
    return 'ok';
  };

  app.post(`${P}/design/:id/finalize`, async c => {
    const row = await owned(c, Number(c.req.param('id')));
    if (!row) return err(c, 404, 'binder_not_found', 'Design not found.');
    if (row.status === 'rendering' || row.status === 'ready') return c.json(await present(c, row));
    const svc = await service(d.settings);
    if (!svc) return err(c, 503, 'binder_not_configured', 'The design service is not available yet. Please try again later.');
    if (d.limited(c, 'designer-fin', 12)) return err(c, 429, 'binder_rate_limited', 'Too many requests. Please wait a while and try again.');
    await update(row.id, { status: 'rendering', render_error: null, render_job_id: null });
    const res = await post(svc, '/render', { ...(await payload(row)), callback_url: `${d.siteUrl.replace(/\/$/, '')}${P}/render-callback` }, 20_000).catch(() => null);
    if (!res) { await update(row.id, { status: 'draft', render_error: { unreachable: true } }); return err(c, 502, 'binder_service_unreachable', 'The design service could not be reached. Please try again.'); }
    const body = await res.json().catch(() => ({})) as { job_id?: string; errors?: unknown[] };
    if (res.status === 202 && body.job_id) { await update(row.id, { render_job_id: String(body.job_id).slice(0, 100) }); return c.json(await present(c, (await get(row.id))!)); }
    if (res.status === 422) { await update(row.id, { status: 'failed', render_error: body.errors ?? [] }); return err(c, 422, 'binder_validation_failed', 'This design cannot be printed as it is.', { errors: body.errors ?? [] }); }
    await update(row.id, { status: 'draft', render_error: { service_http: res.status } });
    return err(c, [429, 503].includes(res.status) ? res.status : 502, 'binder_service_busy', 'The design service is busy. Please try again in a moment.', { retry_after: Number(res.headers.get('retry-after') ?? 0) });
  });

  app.get(`${P}/design/:id/status`, async c => {
    let row = await owned(c, Number(c.req.param('id')));
    if (!row) return err(c, 404, 'binder_not_found', 'Design not found.');
    if (row.status === 'rendering' && row.render_job_id && Date.now() - new Date(row.updated_at).getTime() > 45_000) {
      const svc = await service(d.settings);
      const job = svc ? await fetch(`${svc.url}/jobs/${encodeURIComponent(row.render_job_id)}`, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { 'x-binder-secret': svc.secret } }).then(r => (r.ok ? r.json() : null)).catch(() => null) as { status?: string; outcome?: Record<string, unknown>; errors?: unknown[]; error?: string } | null : null;
      if (job?.status === 'ready' && job.outcome) await finishReady(row, job.outcome);
      else if (job?.status === 'failed') await finishFailed(row, job.errors ?? [], job.error ?? 'render_failed');
      row = (await get(row.id))!;
    }
    return c.json(await present(c, row));
  });

  app.post(`${P}/render-callback`, async c => {
    const raw = await c.req.text();
    const svc = await service(d.settings);
    if (!svc || !verifySignature(svc.secret, raw, c.req.header('x-binder-signature'))) return err(c, 401, 'binder_bad_signature', 'Invalid signature.');
    let p: { design_id?: number; job_id?: string; status?: string; errors?: unknown[]; error?: string } & Record<string, unknown>;
    try { p = JSON.parse(raw); } catch { return err(c, 400, 'binder_bad_body', 'Bad body.'); }
    const row = await get(Number(p.design_id ?? 0));
    if (!row || !p.job_id || (row.render_job_id && row.render_job_id !== p.job_id)) return err(c, 404, 'binder_unknown_job', 'Unknown design or job.');
    if (row.status !== 'rendering') return c.json({ ok: true, already: true });
    if (p.status === 'ready') { const r = await finishReady(row, p as never); return r === 'ok' ? c.json({ ok: true }) : err(c, 502, 'binder_download_failed', r); }
    await finishFailed(row, p.errors ?? [], String(p.error ?? 'render_failed'));
    return c.json({ ok: true });
  });
}

/** The print service's health, for the Integrations "Test" button (the old plugin's "Test connection"). */
export async function designerHealth(settings: Settings) {
  const svc = await service(settings);
  if (!svc) return [{ name: 'Print service', ok: false, message: 'Enter the service address (https://…) and the shared secret first' }];
  const r = await fetch(`${svc.url}/healthz`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(e => e as Error);
  if (r instanceof Error) return [{ name: 'Print service', ok: false, message: `Could not reach it: ${r.message}` }];
  if (r.status !== 200) return [{ name: 'Print service', ok: false, message: `It answered HTTP ${r.status}` }];
  const h = await r.json().catch(() => ({})) as Record<string, unknown>;
  const yes = (k: string) => h[k] === true || h[k] === 'yes' || (typeof h[k] === 'object' && h[k] !== null && (h[k] as { ok?: boolean }).ok === true);
  return [
    { name: 'Print service', ok: true, message: 'Reachable' },
    ...['ghostscript', 'icc_profile', 'print_page'].map(k => ({ name: k === 'icc_profile' ? 'ICC profile' : k === 'print_page' ? 'Print page' : 'Ghostscript', ok: yes(k), message: yes(k) ? 'yes' : 'no' })),
  ];
}
