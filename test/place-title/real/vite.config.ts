import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { buildThemes } from '../../../scripts/themes/build.mjs';

/** The three in-game pages as the app builds them, for shots.sh. */
const root = path.resolve(__dirname, '../../..');
export default defineConfig({
  root,
  publicDir: path.join(root, 'public'),
  base: './',
  plugins: [{ name: 'themes', config: () => { buildThemes(path.join(root, 'public/themes')); } }, vue(), tailwindcss()],
  build: {
    outDir: path.join(root, 'test/place-title/.out/dist'),
    emptyOutDir: true,
    rollupOptions: { input: Object.fromEntries(['place-title', 'compass', 'party-overlay'].map((n) => [n, path.join(root, `${n}.html`)])) },
  },
});
