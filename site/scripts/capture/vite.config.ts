/** Serves `harness.html` with pact's own source, for `shoot.ts`. Run from the repository root: `bunx vite --config site/scripts/capture/vite.config.ts` */
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = path.resolve(import.meta.dirname, '../../..');
export default defineConfig({
  root,
  // no .env: pact then runs without a backend, so nothing can reach the real one
  envDir: false,
  plugins: [react(), tailwindcss()],
  cacheDir: path.join(root, 'node_modules/.vite-capture'),
  // the app and this harness must share one React: the extension's, not the site's
  resolve: { alias: { '@': path.join(root, 'src'), '~': path.join(root, 'src') }, dedupe: ['react', 'react-dom'] },
  server: { port: 3012, strictPort: true, hmr: false },
});
