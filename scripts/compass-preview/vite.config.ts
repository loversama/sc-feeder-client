/** The compass window's page on its own, for pictures without the game (shots.mjs). */
import path from 'node:path';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const root = path.resolve(__dirname, '../..');
export default defineConfig({ root, base: './', plugins: [vue()], build: { rollupOptions: { input: path.join(root, 'compass.html') } } });
