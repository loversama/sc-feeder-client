// Builds the models of a set of gear from the player's own game files, one piece at a time (builder.mjs).
//   node build-gear.mjs <set.tsv> <workDir>
// set.tsv: item class, worn|rigid, m|f|s. The result is <workDir>/models with its manifest.json, which a
// development build shows with VOIDLOG_GEAR_DIR.
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { openBuilder } from './builder.mjs';
import { BASE } from './kinds.mjs';

const [setFile, work] = process.argv.slice(2);
const start = performance.now();
const since = () => Math.round(performance.now() - start);
const items = fs.readFileSync(setFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split('\t'));
// the undersuit first: it gives the body and the skeleton
items.sort((a, b) => (b[0] === BASE) - (a[0] === BASE));
const builder = await openBuilder(work);
const times = { open_ms: since() };
let failed = 0;
await Promise.all(items.map(([cls, how, body]) => builder.piece({ cls, how, body }).then(
  ({ made }) => console.log(cls, body, `done at ${since()} ms:`, made),
  (e) => (failed++, console.log(`FAIL\t${cls}\t${body}\t${e.message}`)),
)));
await builder.close();
times.total_ms = since();
console.log(JSON.stringify({ built: items.length - failed, failed, times, helper: builder.helperEvents }));
process.exitCode = failed ? 2 : 0;
