import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/** Static build of the Telemetry page with synthetic data (no Electron). Output dir from TELEMETRY_PREVIEW_OUT. */
export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [vue(), tailwindcss()],
  build: { outDir: process.env.TELEMETRY_PREVIEW_OUT || path.resolve(__dirname, '.out'), emptyOutDir: true },
});
