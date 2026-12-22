import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

/** Compiles the page's .vue files for person-page.ts, which node then runs. */
export default defineConfig({
  root: path.resolve(__dirname, '../..'),
  plugins: [
    // the dial and the heart line draw into a real DOM; they have no sentences to check
    { name: 'no-drawing', enforce: 'pre', resolveId: (id) => (/\/(ShipScope|HeartLine)\.vue$/.test(id) ? '\0drawing' : null), load: (id) => (id === '\0drawing' ? 'export default { render: () => null }' : null) },
    vue(),
  ],
  logLevel: 'warn',
  publicDir: false,
  build: {
    outDir: path.resolve(__dirname, '.out/person-page'),
    emptyOutDir: true,
    minify: false,
    target: 'node20',
    lib: { entry: path.resolve(__dirname, 'person-page.ts'), formats: ['es'], fileName: () => 'person-page.mjs' },
    rollupOptions: { external: ['vue', 'three', /^node:/, /^meshoptimizer/, /^three\//] },
  },
});
