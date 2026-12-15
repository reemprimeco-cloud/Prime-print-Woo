// Starts the API. Configuration comes from the environment; nothing secret lives in the code.
//   DATABASE_URL     postgres connection string (required)
//   CODE_PEPPER      long random secret used to hash sign-in codes (required)
//   ALLOWED_ORIGINS  comma-separated browser origins allowed to call the API, e.g. https://primekw.net,https://admin.primekw.net
//   PORT             default 8787
//   NODE_ENV=production turns on Secure cookies and the proxy header
import { serve } from '@hono/node-server';
import { createPool } from './db/pool.ts';
import { buildApp, type AppleVerifier, type Mailer } from './http/app.ts';

const need = (k: string) => { const v = process.env[k]; if (!v) { console.error(`Missing ${k}`); process.exit(1); } return v; };
const prod = process.env.NODE_ENV === 'production';
const pepper = need('CODE_PEPPER');
if (prod && pepper.length < 32) { console.error('CODE_PEPPER must be at least 32 characters in production'); process.exit(1); }

// Development mailer: prints the code. Replaced by the real email sender (Resend) before launch.
const mailer: Mailer = { sendLoginCode: async (email, code) => { if (prod) throw new Error('No email sender configured'); console.log(`[dev] sign-in code for ${email}: ${code}`); } };
// Fails closed until the real Apple identity-token check (Apple's public keys + our app id) is added.
const apple: AppleVerifier = { verify: async () => { throw new Error('Sign in with Apple is not configured yet'); } };

const app = buildApp({
  pool: createPool(need('DATABASE_URL')), mailer, apple,
  config: { cookieSecure: prod, allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean), codePepper: pepper, sessionDays: 30, rateLimit: true, trustProxy: prod },
});
const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port });
console.log(`API listening on :${port}`);
