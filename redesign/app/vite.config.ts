import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One codebase, two apps. APP=store builds the storefront, APP=admin the back office.
// The preview and the back office are one HTML file each. The live store is split: its code sits in /assets under names that change
// with the content, so a returning visitor downloads nothing again, and pages like checkout arrive after the first screen.
const app = process.env.APP === 'admin' ? 'admin' : 'store';
const live = process.env.VITE_CONNECTED === '1';
const split = live && app === 'store';

/** The live store asks for the catalogue while the page's code is still on its way. */
const early = (): Plugin => ({ name: 'early-catalogue', transformIndexHtml: { order: 'pre', handler: html => html.replace('<!--early-->', split ? "<script>window.__early={};['/products','/categories'].forEach(function(u){var p=fetch(u,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw new Error(r.status);return r.json()});p.catch(function(){});window.__early[u]=p})</script>" : '') } });

export default defineConfig({
  base: './',
  plugins: [react(), early(), ...(split ? [] : [viteSingleFile({ removeViteModuleLoader: true })])],
  build: {
    // VITE_CONNECTED=1 builds the connected test site into its own folder, so the preview build is never touched
    outDir: `${live ? 'dist-connected' : 'dist'}/${app}`,
    emptyOutDir: true,
    rollupOptions: { input: `${app}.html` },
  },
});
