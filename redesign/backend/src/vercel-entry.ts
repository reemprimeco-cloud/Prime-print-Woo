import { createAppleVerifier } from './auth/apple.ts';
// Entry point for the Vercel deployment of the TEST site. The long-running server (src/server.ts) is for a normal host;
// this wraps the same app as a serverless function. Configuration comes from environment variables set in the Vercel project.
import { getRequestListener } from '@hono/node-server';
import pg from 'pg';
import { supabaseStore } from './storage.ts';
import { buildApp, type AppleVerifier, type Mailer } from './http/app.ts';

pg.types.setTypeParser(1700, v => Number(v));
pg.types.setTypeParser(20, v => Number(v));

import { createSealer } from './secrets.ts';
import { createSettings } from './settings.ts';
import { createMailer } from './mail/mailer.ts';
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`Missing ${k}`); return v; };
const testMode = process.env.TEST_MODE === '1';
// Digital product files: a private Supabase Storage bucket when its URL and service key are set, otherwise a local folder (DIGITAL_DIR).
const fileStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? supabaseStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.SUPABASE_BUCKET || 'digital-files' }) : undefined;
const photoStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? { url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.PHOTO_BUCKET || 'product-images' } : undefined;
const orderFileStore = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY ? supabaseStore({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_KEY, bucket: process.env.ORDER_FILES_BUCKET || 'order-files' }) : undefined;
const marketing = { metaPixelId: process.env.META_PIXEL_ID || undefined, metaCapiToken: process.env.META_CAPI_TOKEN || undefined, metaTestEventCode: process.env.META_TEST_EVENT_CODE || undefined, siteUrl: process.env.SITE_URL ?? '' };

const logMail = process.env.MAIL_MODE === 'log' && testMode;   // codes in the log: allowed on the test site only

const pool = new pg.Pool({
  connectionString: need('DATABASE_URL'),
  max: 3,                                                       // serverless: few connections per instance, the pooler does the rest
  // With DATABASE_SSL_CA (the database provider's public root certificate, PEM) the server's identity is verified. Without it, the connection is
  // encrypted but not verified (DATABASE_SSL=1), which is only acceptable for the test site.
  ssl: process.env.DATABASE_SSL_CA ? { ca: process.env.DATABASE_SSL_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true }
    : process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
});

// (the mailer is created below, once the settings store exists)
const apple: AppleVerifier = createAppleVerifier();

const settings = createSettings(pool as never, createSealer(process.env.SETTINGS_KEY || need('CODE_PEPPER')));
const siteUrl = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
const payments = siteUrl ? { publicUrl: siteUrl, apiUrl: siteUrl, fetch: (u: string, i?: object) => fetch(u, { ...i, signal: AbortSignal.timeout(15000) }) as never } : undefined;
const emailer = createMailer({ settings, siteUrl, pool: pool as never, logCodes: logMail, orderFiles: orderFileStore, digitalFiles: fileStore });
const mailer: Mailer = { sendLoginCode: (email, code, lang) => emailer.sendLoginCode(email, code, lang) };
/** Vercel keeps the function alive for work handed to waitUntil, after the answer has gone out. */
const background = (work: Promise<unknown>) => {
  const ctx = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined;
  const wait = ctx?.get?.()?.waitUntil; if (!wait) return false;
  wait(work); return true;
};
const app = buildApp({
  pool: pool as never, mailer, apple,
  config: { background, cookieSecure: true, allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean), codePepper: need('CODE_PEPPER'), sessionDays: 30, rateLimit: true, trustProxy: true, testMode, marketing, mail: emailer, photoStore, orderFileStore, fileRetentionDays: Number(process.env.FILE_RETENTION_DAYS) || 90, cronSecret: process.env.CRON_SECRET || undefined, settings, payments, fileStore, digitalDir: process.env.DIGITAL_DIR || undefined },
});
// Health check that also proves the database connection (the plain /health does not touch it).

export default getRequestListener(app.fetch);
