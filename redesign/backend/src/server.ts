// Starts the API. Configuration comes from the environment; nothing secret lives in the code.
//   DATABASE_URL     postgres connection string (required)
//   CODE_PEPPER      long random secret used to hash sign-in codes (required)
//   ALLOWED_ORIGINS  comma-separated browser origins allowed to call the API, e.g. https://primekw.net,https://admin.primekw.net
//   PORT             default 8787
//   NODE_ENV=production turns on Secure cookies and the proxy header
//   TEST_MODE=1      TEST SITE ONLY: fake payment button (refused when NODE_ENV=production)
//   STORE_DIR / ADMIN_DIR  built storefront / admin folders to serve from this same server (same origin: no CORS, cookies just work)
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createPool } from './db/pool.ts';
import { supabaseStore } from './storage.ts';
import { buildApp, type AppleVerifier, type Mailer } from './http/app.ts';

import { createSealer } from './secrets.ts';
import { createSettings } from './settings.ts';
import { createMailer } from './mail/mailer.ts';
const need = (k: string) => { const v = process.env[k]; if (!v) { console.error(`Missing ${k}`); process.exit(1); } return v; };
const prod = process.env.NODE_ENV === 'production';
const testMode = process.env.TEST_MODE === '1';
// Digital product files: a private Supabase Storage bucket when its URL and service key are set, otherwise a local folder (DIGITAL_DIR).
const fileStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? supabaseStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.SUPABASE_BUCKET || 'digital-files' }) : undefined;
const photoStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? { url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.PHOTO_BUCKET || 'product-images' } : undefined;
const orderFileStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? supabaseStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.ORDER_FILES_BUCKET || 'order-files' }) : undefined;
const marketing = { metaPixelId: process.env.META_PIXEL_ID || undefined, metaCapiToken: process.env.META_CAPI_TOKEN || undefined, metaTestEventCode: process.env.META_TEST_EVENT_CODE || undefined, siteUrl: process.env.SITE_URL ?? '' };

if (prod && testMode) { console.error('TEST_MODE must not be on in production'); process.exit(1); }
const pepper = need('CODE_PEPPER');
if (prod && pepper.length < 32) { console.error('CODE_PEPPER must be at least 32 characters in production'); process.exit(1); }

// Development mailer: prints the code. Replaced by the real email sender (Resend) before launch.
// (the mailer is created below, once the settings store exists)
// Fails closed until the real Apple identity-token check (Apple's public keys + our app id) is added.
const apple: AppleVerifier = { verify: async () => { throw new Error('Sign in with Apple is not configured yet'); } };

const pool = createPool(need('DATABASE_URL'));
const settings = createSettings(pool, createSealer(process.env.SETTINGS_KEY || pepper));
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
const payments = siteUrl ? { publicUrl: siteUrl, apiUrl: siteUrl, fetch: (u: string, i?: object) => fetch(u, { ...i, signal: AbortSignal.timeout(15000) }) as never } : undefined;
const emailer = createMailer({ settings, siteUrl, pool, logCodes: !prod, orderFiles: orderFileStore, digitalFiles: fileStore });
const mailer: Mailer = { sendLoginCode: (email, code, lang) => emailer.sendLoginCode(email, code, lang) };
const app = buildApp({
  pool, mailer, apple,
  config: { cookieSecure: prod, allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean), codePepper: pepper, sessionDays: 30, rateLimit: true, trustProxy: prod, testMode, marketing, mail: emailer, photoStore, orderFileStore, fileRetentionDays: Number(process.env.FILE_RETENTION_DAYS) || 90, cronSecret: process.env.CRON_SECRET || undefined, settings, payments, fileStore, digitalDir: process.env.DIGITAL_DIR || undefined },
});

// One server for the API and both sites, so the browser talks to its own origin.
const storeDir = process.env.STORE_DIR, adminDir = process.env.ADMIN_DIR;
if (storeDir) app.use('/img/*', serveStatic({ root: storeDir }));
if (storeDir) app.use('/assets/*', serveStatic({ root: storeDir }));
if (storeDir) app.use('/designer/*', serveStatic({ root: storeDir }));   // Prime Designer (the editor in the product page's iframe)
if (adminDir) {
  app.get('/admin', c => c.redirect('/admin/'));
  app.use('/admin/*', serveStatic({ root: adminDir, rewriteRequestPath: p => p.replace(/^\/admin/, '') || '/' }));
  app.get('/admin/', serveStatic({ path: `${adminDir}/admin.html` }));
}
if (storeDir) app.get('/', serveStatic({ path: `${storeDir}/store.html` }));
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`API listening on :${port}`);
