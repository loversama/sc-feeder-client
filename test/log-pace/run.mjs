// Bundles the tests; the log-watcher test gets stubs for everything but the reading rules. Then node --test.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const stubs = {
  name: 'watcher-stubs',
  setup(b) {
    b.onResolve({ filter: /^\./ }, (args) => {
      if (path.basename(args.importer) !== 'log-watcher.ts' || /log-(pace|upload)$/.test(args.path)) return;
      return { path: path.join(here, 'stubs.ts') };
    });
  },
};
const names = ['log-pace', 'log-watcher'];
for (const n of names) {
  await build({
    entryPoints: [path.join(here, `${n}.test.ts`)], outfile: path.join(here, '.out', `${n}.test.mjs`),
    bundle: true, platform: 'node', format: 'esm', packages: 'external', plugins: [stubs], logLevel: 'warning',
  });
}
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...names.map((n) => path.join(here, '.out', `${n}.test.mjs`))], { stdio: 'inherit' });
process.exit(r.status ?? 1);
