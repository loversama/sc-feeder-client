// Bundles page-api.test.ts with the real page-ipc.ts; Electron and the app modules around it come from stubs.cjs.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const stubs = path.join(here, 'stubs.cjs');
const STUBBED = new Set(['logger', 'auth-manager', 'server-config', 'window-manager', 'main-view', 'window-places', 'channel-manager', 'game-state', 'telemetry-manager', 'event-processor', 'frontend-connection', 'bodycam-manager', 'config-manager', 'server-connection', 'local3d', 'log-parser']);
const out = path.join(here, '.out', 'page-api.test.mjs');
await build({
  entryPoints: [path.join(here, 'page-api.test.ts')],
  bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: out, logLevel: 'warning',
  plugins: [{
    name: 'app-stubs',
    setup(b) {
      b.onResolve({ filter: /^(electron|custom-electron-titlebar\/main)$/ }, () => ({ path: stubs }));
      b.onResolve({ filter: /^\./ }, (a) => (a.importer.includes(`${path.sep}electron${path.sep}`) && !a.path.includes('shared/') && STUBBED.has(path.basename(a.path).replace(/\.ts$/, '')) ? { path: stubs } : undefined));
    },
  }],
});
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const first = spawnSync(process.execPath, ['--test', out], { stdio: 'inherit', env: { ...process.env, PAGE_API_PORT: String(port) } }).status ?? 1;


// The connection module itself, with the socket library stubbed.
const linkStubs = path.join(here, 'link-stubs.cjs');
const link = path.join(here, '.out', 'link.test.mjs');
await build({
  entryPoints: [path.join(here, 'link.test.ts')],
  bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: link, logLevel: 'warning',
  plugins: [{
    name: 'link-stubs',
    setup(b) {
      b.onResolve({ filter: /^socket\.io-client$|^\.\/(logger|auth-manager|window-manager|server-config|config-manager|link-stubs\.cjs)$/ }, () => ({ path: linkStubs }));
    },
  }],
});
const second = spawnSync(process.execPath, ['--test', link], { stdio: 'inherit' }).status ?? 1;

// The separate windows: the real page-ipc, window-places and window-reopen over a made-up screen.
const winStubs = path.join(here, 'windows-stubs.cjs');
const NOT_REAL = new Set([...STUBBED, 'window-manager', 'event-store-manager', 'map-window']);
NOT_REAL.delete('window-places');
const windows = path.join(here, '.out', 'windows.test.mjs');
await build({
  entryPoints: [path.join(here, 'windows.test.ts')],
  bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: windows, logLevel: 'warning',
  plugins: [{
    name: 'window-stubs',
    setup(b) {
      b.onResolve({ filter: /^(electron|custom-electron-titlebar\/main)$|windows-stubs\.cjs$/ }, () => ({ path: winStubs }));
      b.onResolve({ filter: /\/settings-store$/ }, () => ({ path: path.join(here, 'windows-store.mjs') }));
      b.onResolve({ filter: /^\./ }, (a) => (a.importer.includes(`${path.sep}electron${path.sep}`) && !a.path.includes('shared/') && NOT_REAL.has(path.basename(a.path).replace(/\.ts$/, '')) ? { path: winStubs } : undefined));
    },
  }],
});
process.exit(first || second || (spawnSync(process.execPath, ['--test', windows], { stdio: 'inherit' }).status ?? 1));
