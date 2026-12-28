import * as esbuild from 'esbuild';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const out = path.join(root, 'test/place-title/.out');
const stubbed = /\/(window-manager|config-manager|party-overlay-window|overlay-window|game-window|win-keys)$|^\.\.\/logger$/;
await esbuild.build({
  entryPoints: [path.join(import.meta.dirname, 'main.ts')], bundle: true, platform: 'node', format: 'cjs', external: ['electron', 'koffi'], outfile: path.join(out, 'main.cjs'), logLevel: 'warning',
  plugins: [{ name: 'stubs', setup: (b) => b.onResolve({ filter: stubbed }, () => ({ path: path.join(import.meta.dirname, 'stubs.ts') })) }],
});
for (const name of ['place-title-preload', 'compass-preload', 'party-overlay-preload'])
  await esbuild.build({ entryPoints: [path.join(root, 'electron', `${name}.ts`)], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: path.join(out, 'preload', `${name}.cjs`), logLevel: 'warning' });
