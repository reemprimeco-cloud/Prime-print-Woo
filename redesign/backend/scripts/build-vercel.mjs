// Builds the Vercel "Build Output API" folder (redesign/.vercel/output) for the TEST site:
//   static/        the connected storefront and admin (already built by `npm run build:connected` in ../app)
//   functions/api  the API, bundled into one file
// Run from redesign/backend:  node scripts/build-vercel.mjs
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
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
await esbuild.build({
  entryPoints: [join(here, 'src/vercel-entry.ts')], bundle: true, platform: 'node', target: 'node22', format: 'cjs',
  outfile: join(out, 'functions/api.func/index.js'), external: ['pg-native'], logLevel: 'info',
});
// the entry has a default export; Vercel's launcher wants module.exports to be the handler
import { appendFileSync } from 'node:fs';
appendFileSync(join(out, 'functions/api.func/index.js'), '\nmodule.exports = module.exports.default || module.exports;\n');
writeFileSync(join(out, 'functions/api.func/package.json'), JSON.stringify({ type: 'commonjs' }));
writeFileSync(join(out, 'functions/api.func/.vc-config.json'), JSON.stringify({
  runtime: 'nodejs22.x', handler: 'index.js', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: false, regions: ['bom1'], maxDuration: 30,
}, null, 2));

writeFileSync(join(out, 'config.json'), JSON.stringify({
  version: 3,
  crons: [{ path: '/internal/purge-files', schedule: '0 3 * * *' }, { path: '/internal/send-notifications', schedule: '0 4 * * *' }],   // 06:00 Kuwait time, once a day
  routes: [
    { src: '^/$', dest: '/store.html' },
    { src: '^/admin$', status: 308, headers: { Location: '/admin/' } },
    { src: '^/admin/$', dest: '/admin/index.html' },
    { handle: 'filesystem' },
    { src: '^/(products|categories|price|orders|auth|me|staff|test|health|config|payments|downloads|marketing|internal|product|product-category|ar|shop|cart|checkout|my-account|my-account-2|privacy-policy|terms-conditions|terms-conditions-2|contact-us|about-us-2|our-profile|logo-design|design-editor|image-lab|home|home-2|enquiry-cart)(/.*)?$', dest: '/api' },
  ],
}, null, 2));
console.log('Build output ready at', out);
