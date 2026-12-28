// Bundles live-connection.test.ts with the app's real connection modules; what needs Electron or the disk around
// them is replaced by stubs-live.ts.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.resolve(here, '../../electron/modules');
const STUBBED = new Set(['logger', 'auth-manager', 'server-config', 'config-manager', 'window-manager', 'event-processor', 'log-parser', 'telemetry/debug-bus']);
const stubs = path.join(here, 'stubs-live.ts');
const out = path.join(here, '.out/live-connection.test.mjs');
await build({
  entryPoints: [path.join(here, 'live-connection.test.ts')], outfile: out, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'warning',
  plugins: [{
    name: 'live-test-stubs',
    setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: stubs }));
      b.onResolve({ filter: /^\./ }, (a) => {
        const rel = path.relative(modules, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, '');
        if (STUBBED.has(rel)) return { path: stubs };
      });
    },
  }],
});
process.exit(spawnSync(process.execPath, ['--test', out], { stdio: 'inherit' }).status ?? 1);
