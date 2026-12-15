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
    outDir: `dist/${app}`,
    emptyOutDir: true,
    rollupOptions: { input: `${app}.html` },
  },
});
