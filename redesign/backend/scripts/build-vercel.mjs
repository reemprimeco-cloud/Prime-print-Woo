// Builds the Vercel "Build Output API" folder (redesign/.vercel/output) for the TEST site:
//   static/        the connected storefront and admin (already built by `npm run build:connected` in ../app)
//   functions/api  the API, bundled into one file
// Run from redesign/backend:  node scripts/build-vercel.mjs
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const app = resolve(here, '../app');
const out = resolve(here, '../.vercel/output');
const require = createRequire(join(app, 'package.json'));
const esbuild = require('esbuild');

for (const d of ['store', 'admin']) if (!existsSync(join(app, 'dist-connected', d))) { console.error(`Missing ${app}/dist-connected/${d}: run "npm run build:connected" in app first`); process.exit(1); }

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'static/admin'), { recursive: true });
mkdirSync(join(out, 'functions/api.func'), { recursive: true });

// static sites
cpSync(join(app, 'dist-connected/store'), join(out, 'static'), { recursive: true });
cpSync(join(app, 'dist-connected/admin'), join(out, 'static/admin'), { recursive: true });
cpSync(join(out, 'static/admin/admin.html'), join(out, 'static/admin/index.html'));

// API: one CommonJS file, everything bundled in
// The PDF library reads its own data files at run time (font tables), so it is not bundled: it ships next to the function with its dependencies.
const PDF_LIBS = ['pdfkit', 'fontkit', 'pdf-lib', 'sharp', 'pdfjs-dist', '@napi-rs/canvas'];   // pdfjs + canvas render Canva PDF layouts for POP boxes, also only on demand   // sharp (image library, native code) prepares UV print files; like pdfkit it is only ever loaded on demand
await esbuild.build({
  entryPoints: [join(here, 'src/vercel-entry.ts')], bundle: true, platform: 'node', target: 'node22', format: 'cjs',
  outfile: join(out, 'functions/api.func/index.js'), external: ['pg-native', ...PDF_LIBS], logLevel: 'info',
});
{
  const nm = join(here, 'node_modules'); const seen = new Set();
  const take = name => {
    if (seen.has(name)) return; seen.add(name);
    const dir = join(nm, name); if (!existsSync(join(dir, 'package.json'))) return;   // optional or peer dependency that is not installed
    cpSync(dir, join(out, 'functions/api.func/node_modules', name), { recursive: true });
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) take(dep);   // optional = the platform's native build
  };
  for (const l of PDF_LIBS) take(l);
  // pdf.js: only the Node build, its fonts and character maps are used; the browser viewer and the modern build are left out
  const pj = join(out, 'functions/api.func/node_modules/pdfjs-dist');
  for (const d of ['build', 'web', 'image_decoders', 'types', 'legacy/web', 'legacy/image_decoders']) rmSync(join(pj, d), { recursive: true, force: true });
  console.log('PDF libraries copied:', [...seen].length, 'packages');
}
// the entry has a default export; Vercel's launcher wants module.exports to be the handler
import { appendFileSync } from 'node:fs';
appendFileSync(join(out, 'functions/api.func/index.js'), '\nmodule.exports = module.exports.default || module.exports;\n');
writeFileSync(join(out, 'functions/api.func/package.json'), JSON.stringify({ type: 'commonjs' }));
writeFileSync(join(out, 'functions/api.func/.vc-config.json'), JSON.stringify({
  runtime: 'nodejs22.x', handler: 'index.js', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: false, regions: ['bom1'], maxDuration: 60,
}, null, 2));

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  // the built pages carry one inline module, hence 'unsafe-inline' for scripts; framing, plugins, base tag and form targets are locked
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://connect.facebook.net https://maps.googleapis.com https://*.googleapis.com https://*.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https://*.supabase.co https://www.facebook.com https://connect.facebook.net https://*.googleapis.com https://*.gstatic.com https://maps.google.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
};
// Prime Designer runs in an iframe on the product page: its own pages may be framed by this site, nothing else
const DESIGNER_HEADERS = { 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self'") };
writeFileSync(join(out, 'config.json'), JSON.stringify({
  version: 3,
  crons: [{ path: '/internal/purge-files', schedule: '0 3 * * *' }, { path: '/internal/send-notifications', schedule: '0 4 * * *' }, { path: '/internal/quickbooks-sync', schedule: '*/15 * * * *' }, { path: '/internal/primeflow-sync', schedule: '*/15 * * * *' }, { path: '/internal/payments-check', schedule: '*/10 * * * *' }],   // 06:00 Kuwait time, once a day
  routes: [
    // security headers on every response (HTML and API); `continue` lets the routes below still match
    { src: '/(.*)', headers: SECURITY_HEADERS, continue: true },
    { src: '^/designer/(.*)$', headers: DESIGNER_HEADERS, continue: true },
    { src: '^/assets/(.*)$', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },   // the store's code: the name changes with the content
    { src: '^/img/(.*)$', headers: { 'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800' }, continue: true },
    { src: '^/$', has: [{ type: 'query', key: 'p' }], dest: '/api' },   // an address copied from a product (or category): the page with its own title and picture
    { src: '^/$', has: [{ type: 'query', key: 'c' }], dest: '/api' },
    { src: '^/$', dest: '/store.html' },
    { src: '^/admin$', status: 308, headers: { Location: '/admin/' } },
    { src: '^/admin/$', dest: '/admin/index.html' },
    { handle: 'filesystem' },
    { src: '^/(api|job|feeds|robots.txt|sitemap.xml|pf|unsubscribe|visit|contact|saved-cart|app|designer-api|client-logos|uploads|quickbooks|products|categories|photo|price|quotes|geo|orders|auth|me|staff|test|health|config|payments|downloads|marketing|internal|product|product-category|ar|shop|cart|checkout|my-account|my-account-2|privacy-policy|terms-conditions|terms-conditions-2|contact-us|about-us-2|our-profile|logo-design|design-editor|image-lab|home|home-2|enquiry-cart)(/.*)?$', dest: '/api' },
  ],
}, null, 2));
console.log('Build output ready at', out);
