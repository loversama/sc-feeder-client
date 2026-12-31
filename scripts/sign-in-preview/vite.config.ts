import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/**
 * Dev-only: the sign-in window's page in a plain browser with a stand-in for the app, for pictures and tests. Not shipped.
 *   npx vite build --config scripts/sign-in-preview/vite.config.ts
 */
export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  publicDir: path.resolve(__dirname, '../../public'),
  plugins: [vue(), tailwindcss()],
  build: { outDir: process.env.SIGN_IN_PREVIEW_OUT || path.resolve(__dirname, '.out'), emptyOutDir: true },
});
