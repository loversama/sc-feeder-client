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
import { pathToFileURL } from 'node:url';
import { startHelper } from './builder.mjs';

const [id, work] = process.argv.slice(2);
const paint = process.env.VOIDLOG_PAINT;
if (!work || !paint) throw Error('usage: station.mjs <station id> <workDir>, with VOIDLOG_PAINT set');
const { encodePng } = await import(pathToFileURL(path.join(paint, 'scripts/paint/png.mjs')).href);
const { source } = JSON.parse(fs.readFileSync(path.join(paint, 'data/paint', `${id}.json`), 'utf8'));

/** The containers that make up the outside of a station; the rest are rooms, which the map never shows. */
const OUTSIDE = /^(rs_ext_|secdock_(cradle|attach)|station_ext_|wpn_pltfrm_|docking_(ext|arm|ring))|^docking_int_001_overlay/;
/** Approach buoys, kilometres out; the paint builder leaves this layer out. */
const BUOY = /addon_hngr_beacon/;
const NEAR_MIN = 150;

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
const failed = {};
/** Sends jobs, `after` is told about each as it ends; what one made is moved away before the next batch. */
async function jobs(kind, lines, after) {
  for (let at = 0; at < lines.length; at += 16) {
    const batch = lines.slice(at, at + 16);
    const done = await helper.send(batch.map((l) => l.line));
    done.forEach((d, i) => {
      if (d.ok) after?.(batch[i], d);
      else (failed[kind] ??= []).push(batch[i].line.split('\t')[1]);
    });
  }
}
const move = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
};
/** Where the helper put an archive path, below `top`: under the archive's own spelling of it. */
function made(top, rel) {
  let at = path.join(helperDir, top);
  for (const part of `data/${rel.replace(/^data\//i, '')}`.split('/')) {
    const name = fs.readdirSync(at).find((n) => n.toLowerCase() === part.toLowerCase());
    if (!name) throw Error(`not made: ${rel}`);
    at = path.join(at, name);
  }
  return at;
}

// ---- where everything stands ----
await jobs('station', [{ line: `station\t${source.container}` }]);
const placed = JSON.parse(fs.readFileSync(path.join(helperDir, 'station', `${source.container.replace(/\.[^.]*$/, '').toLowerCase()}.json`), 'utf8'));
for (const [container, why] of placed.failed) console.warn(`left out, could not be read: ${container}: ${why}`);
// the map's station files were painted without the meshes that only an entity's class names
const tree = placed.rows.filter((row) => !row[4]);
const rows = [];
for (const [container, mesh, matrix] of tree) {
  if (!mesh || !OUTSIDE.test(container)) continue;
  let base = mesh.toLowerCase().replace(/\\/g, '/').replace(/\.cgf$/, '.cgfm').replace(/\.cga$/, '.cgam');
  if (!base.startsWith('data/')) base = `data/${base}`;
  rows.push([BUOY.test(base) ? 'Beacons' : 'Structure', base, matrix]);
}
const placements = path.join(cache, 'placements.json');
// The painter takes a dock beacon's lamp from the name its own lists give it (one row per finish, ending `_lamp`);
// the game has one mesh for all of them, so the row says `_lamp` and the painter strips it again.
fs.writeFileSync(placements, JSON.stringify(rows.map(([layer, base, m]) => [layer, base.replace(/(secdock_beacon_[a-z])\.cgfm$/, '$1_lamp.cgfm'), m])));
const bases = [...new Set(rows.filter((r) => r[0] !== 'Beacons').map((r) => r[1]))].sort();
lap('read the placements');

// ---- meshes: the near one of everything, the coarser ones of the parts large enough to be drawn ----
const cached = (level, base) => path.join(cache, `glb${level}`, `${base.replace(/\//g, '__')}.glb`);
const meshJobs = (list, level) => list.map((base) => ({ base, level, name: base.replace(/(\.cg[fa]m)$/, `${level}$1`) }))
  .map((j) => ({ ...j, line: `mesh\t${j.name}` }));
const keep = (j) => move(made('mesh', `${j.name}.glb`), cached(j.level, j.base));
await jobs('mesh', meshJobs(bases, ''), keep);
function widest(base) {
  const f = cached('', base);
  if (!fs.existsSync(f)) return Infinity; // only a coarser level may exist: ask for them
  const b = fs.readFileSync(f);
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives) {
      const a = json.accessors[p.attributes.POSITION];
      for (let c = 0; c < 3; c++) [lo[c], hi[c]] = [Math.min(lo[c], a.min[c]), Math.max(hi[c], a.max[c])];
    }
  }
  return hi[0] >= lo[0] ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 0;
}
const large = bases.filter((b) => widest(b) >= NEAR_MIN);
for (const level of ['_lod2', '_lod3', '_lod4']) await jobs('mesh level', meshJobs(large, level), keep);
lap('export the meshes');

// ---- which materials a mesh names (in its .cgf), those files as text, and the pictures they name ----
const mtlmap = {};
await jobs('cgf', large.map((base) => ({ base, line: `entry\t${base.slice(0, -1)}` })), (j) => {
  const f = made('entry', j.base.slice(0, -1));
  const names = (fs.readFileSync(f, 'latin1').match(/[A-Za-z0-9_/]+/g) ?? []).map((s) => s.toLowerCase()).filter((s) => /^objects\/.*\//.test(s));
  if (names.length) mtlmap[j.base] = [...new Set(names)].sort().slice(0, 4);
  fs.rmSync(f);
});
fs.writeFileSync(path.join(cache, 'mtlmap.json'), JSON.stringify(mtlmap));
const data = path.join(cache, 'x', 'Data');
const texts = new Map();
async function materials(names) {
  const wanted = [...new Set(names.map((n) => n.replace(/\\/g, '/').replace(/\.mtl$/i, '')))].filter((n) => !texts.has(n.toLowerCase()));
  await jobs('material', wanted.map((n) => ({ n, line: `xml\t${n}.mtl` })), (j) => {
    const to = path.join(data, `${j.n.replace(/^data\//i, '')}.mtl`);
    move(made('xml', `${j.n}.mtl`), to);
    texts.set(j.n.toLowerCase(), fs.readFileSync(to, 'utf8'));
  });
}
await materials(Object.values(mtlmap).map((m) => m[0]));
const layersOf = (xml) => [...xml.matchAll(/<Layer\b[^>]*\bName="Primary"[^>]*>/g)].map((m) => m[0].match(/\bPath="([^"]+)"/)?.[1]).filter(Boolean);
await materials([...texts.values()].flatMap(layersOf));
const pictures = new Set();
for (const xml of texts.values()) {
  for (const m of xml.matchAll(/<Texture\b[^>]*>/g)) {
    const file = m[0].match(/\bFile="([^"]+)"/)?.[1];
    if (file && /\bMap="TexSlot1"/.test(m[0])) pictures.add(file.replace(/\\/g, '/').replace(/^data\//i, ''));
  }
}
lap('read the materials');
for (const picture of pictures) {
  await jobs('texture', [{ line: `tex\t${picture}\t65536` }], (j, done) => {
    for (const n of Object.values(done.textures ?? {})) {
      const raw = path.join(helperDir, 'tex', `${n}.rgba`);
      const b = fs.readFileSync(raw);
      peakDisk = Math.max(peakDisk, size(cache) + b.length);
      const to = path.join(data, picture.replace(/\.\w+$/, '.png'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, encodePng(b.readUInt32LE(0), b.readUInt32LE(4), b.subarray(8)));
      fs.rmSync(raw);
    }
  });
}
lap('read the pictures');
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
  out_mb: Math.round(size(path.join(work, 'out')) / 1e5) / 10, placements: rows.length, meshes: bases.length, large: large.length, pictures: pictures.size,
  helper_peak_mb: helperDone?.peak_working_set_mb, node_peak_mb: Math.round(process.resourceUsage().maxRSS / 1024), failed,
};
if (!process.env.VOIDLOG_KEEP) fs.rmSync(cache, { recursive: true, force: true });
fs.rmSync(helperDir, { recursive: true, force: true });
fs.writeFileSync(path.join(work, 'station-report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify({ ...report, failed: Object.fromEntries(Object.entries(failed).map(([k, v]) => [k, v.length])) }));
