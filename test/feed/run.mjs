// Bundles test/feed/*.test.ts (Electron / network modules replaced by stubs) and runs them with Electron's own
// Node, because better-sqlite3 is built for Electron: the tests use the real database, store and processor.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(here, '../../electron/modules');
const STUBBED = new Set(['window-manager', 'notification-manager', 'csv-logger', 'logger', 'config-manager', 'rsi-scraper', 'definitionsService', 'session-manager',
  'auth-manager', 'app-lifecycle', 'server-config', 'server-link', 'zone-history-manager', 'zone-resolver', 'zone-classifier', 'telemetry/debug-bus']);
const stubs = {
  name: 'feed-test-stubs',
  setup(b) {
    b.onResolve({ filter: /^electron$/ }, () => ({ path: path.join(here, 'stubs/electron.ts') }));
    // a test of a stubbed module itself asks for it with "?real"
    b.onResolve({ filter: /\?real$/ }, (args) => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -'?real'.length)) + '.ts' }));
    b.onResolve({ filter: /^\./ }, (args) => {
      const rel = path.relative(modules, path.resolve(args.resolveDir, args.path)).replace(/\\/g, '/').replace(/\.ts$/, '');
      if (STUBBED.has(rel)) return { path: path.join(here, 'stubs/app-modules.ts') };
    });
  },
};
const outdir = path.join(here, '.out');
const only = process.argv.slice(2);
const tests = fs.readdirSync(here).filter((f) => f.endsWith('.test.ts') && (!only.length || only.some((n) => f.includes(n))));
await build({
  entryPoints: tests.map((f) => path.join(here, f)), outdir, outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', format: 'esm', packages: 'external', plugins: [stubs], logLevel: 'warning',
});
const electron = createRequire(import.meta.url)('electron');
let failed = 0;
for (const f of tests) {
  const r = spawnSync(electron, [path.join(outdir, f.replace(/\.ts$/, '.mjs'))], {
    stdio: 'inherit',
    env: { ...process.env, FEED_TEST_DIR: '', ELECTRON_RUN_AS_NODE: '1', FEED_FIXTURES: path.join(here, 'fixtures') },
  });
  failed ||= r.status ?? 1;
}
process.exit(failed);
