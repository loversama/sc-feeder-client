import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({ root: fileURLToPath(new URL('.', import.meta.url)), base: './', plugins: [still(), vue()] });

function still() {
  const stub = fileURLToPath(new URL('./still-stub.ts', import.meta.url));
  return { name: 'still-stub', enforce: 'pre' as const, resolveId: (source: string, from?: string) => (/(^|\/)still$/.test(source) && from && from !== stub ? stub : null) };
}
