import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({ root: __dirname, base: './', publicDir: path.resolve(__dirname, '../../public'), plugins: [vue(), tailwindcss()], build: { outDir: path.resolve(__dirname, '../out/overlay'), emptyOutDir: true } });
