import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/** Static build of the What's new page (no Electron): npx vite build --config scripts/whats-new/vite.config.ts */
export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [vue(), tailwindcss()],
  build: { outDir: path.resolve(__dirname, '.out/preview'), emptyOutDir: true },
});
