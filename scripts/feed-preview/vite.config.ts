import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/**
 * Dev-only: the feed (and the sound settings) in a plain browser, for screenshots. Not shipped.
 *   FEED_PREVIEW_OUT=<dir> npx vite build --config scripts/feed-preview/vite.config.ts
 * Serve <dir>; events come from <dir>/events.json (a KillEvent array), ?view=sounds shows the sound settings.
 */
export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [vue(), tailwindcss()],
  build: { outDir: process.env.FEED_PREVIEW_OUT || path.resolve(__dirname, '.out'), emptyOutDir: true },
});
