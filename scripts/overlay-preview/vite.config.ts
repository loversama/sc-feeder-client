import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

/** Static build of the party overlay preview (no Electron). Output dir from OVERLAY_PREVIEW_OUT. */
export default defineConfig({
  root: path.resolve(__dirname),
  // The app's public files (logo), as in the real build.
  publicDir: path.resolve(__dirname, '../../public'),
  base: './',
  plugins: [vue(), tailwindcss()],
  build: {
    outDir: process.env.OVERLAY_PREVIEW_OUT || path.resolve(__dirname, '.out'),
    emptyOutDir: true,
    rollupOptions: { input: { index: path.resolve(__dirname, 'index.html'), settings: path.resolve(__dirname, 'settings.html'), 'settings-window': path.resolve(__dirname, 'settings-window.html'), film: path.resolve(__dirname, 'film.html') } },
  },
});
