import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One codebase, two apps. APP=store builds the storefront, APP=admin the back office.
// Each build inlines JS/CSS into a single HTML file; images stay in /img.
const app = process.env.APP === 'admin' ? 'admin' : 'store';

export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    // VITE_CONNECTED=1 builds the connected test site into its own folder, so the preview build is never touched
    outDir: `${process.env.VITE_CONNECTED === '1' ? 'dist-connected' : 'dist'}/${app}`,
    emptyOutDir: true,
    rollupOptions: { input: `${app}.html` },
  },
});
