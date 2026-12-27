// Builds one painted station on this PC: the helper reads the placements, meshes, materials and textures out of the
// game archive, the map's paint builder turns them into the files the map loads. Everything on the way goes into
// <work>/cache, the station into <work>/out; neither is ever uploaded.
//
//   node station.mjs <station id> <workDir>
//
// VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE as for builder.mjs. VOIDLOG_PAINT: a folder holding the map's scripts/paint and
// data/paint. VOIDLOG_KEEP keeps the cache.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { startHelper } from './builder.mjs';
import { exportStation } from './station-export.mjs';

const [id, work] = process.argv.slice(2);
const paint = process.env.VOIDLOG_PAINT;
if (!work || !paint) throw Error('usage: station.mjs <station id> <workDir>, with VOIDLOG_PAINT set');
const { source, gameLamps } = JSON.parse(fs.readFileSync(path.join(paint, 'data/paint', `${id}.json`), 'utf8'));

const cache = path.join(work, 'cache');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(cache, { recursive: true });
const times = {};
let lapAt = Date.now();
const began = lapAt;
let peakDisk = 0;
const size = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).reduce((n, e) => {
  try {
    return e.isFile() ? n + fs.statSync(path.join(e.parentPath, e.name)).size : n;
  } catch {
    return n;
  }
}, 0) : 0;
const lap = (name) => {
  times[name] = (Date.now() - lapAt) / 1000;
  peakDisk = Math.max(peakDisk, size(work));
  console.log(`${name}: ${times[name]} s`);
  lapAt = Date.now();
};

const helperDir = path.join(work, 'helper');
const helper = startHelper(helperDir);
await helper.started;
lap('open the archive');
const { placements, failed, rows } = await exportStation({ helper, helperDir, cache, source: { ...source, lamps: gameLamps === true } });
lap('export');
await helper.close();
const helperDone = helper.events.find((e) => e.event === 'done');
const cacheBytes = size(cache);

// ---- paint ----
await new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(paint, 'scripts/paint/build.mjs'), id, placements, cache, path.join(work, 'out')], { stdio: 'inherit' });
  child.on('error', reject);
  child.on('close', (code) => (code ? reject(Error(`the painter ended with ${code}`)) : resolve()));
});
lap('paint');
const report = {
  total_s: (Date.now() - began) / 1000, times, peak_disk_mb: Math.round(peakDisk / 1e6), cache_mb: Math.round(cacheBytes / 1e6),
  out_mb: Math.round(size(path.join(work, 'out')) / 1e5) / 10, placements: rows,
  helper_peak_mb: helperDone?.peak_working_set_mb, node_peak_mb: Math.round(process.resourceUsage().maxRSS / 1024), failed,
};
if (!process.env.VOIDLOG_KEEP) fs.rmSync(cache, { recursive: true, force: true });
fs.rmSync(helperDir, { recursive: true, force: true });
fs.writeFileSync(path.join(work, 'station-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ...report, failed: Object.fromEntries(Object.entries(failed).map(([k, v]) => [k, v.length])) }));
