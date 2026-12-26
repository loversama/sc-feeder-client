// A settlement planet's painted buildings, as the map loads them: from the painter's output, one picture sheet for all
// tile types (near files point into it), tiles.json, and each settlement's placements. Everything stays on the PC.
//
//   node planet-tiles.mjs <painted> <paint defs> <placements> <sites> <out> [--partial] [--sites 1,2]
//
// painted: <type>/publish.json and its files; paint defs: <type>.json and family-*.json; placements: <type>.json (rows
// [layer, mesh, 3x4]); sites: one {id, tiles: [[name, matrix]]} file per settlement. --partial: a site lists only the
// types that are painted.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { encodePng } from './png.mjs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const [P, DEFS, PLACED, SITES, out, ...args] = process.argv.slice(2);
if (!out) throw new Error('node planet-tiles.mjs <painted> <paint defs> <placements> <sites> <out> [--partial] [--sites 1,2]');
const partial = args.includes('--partial');
const only = args.includes('--sites') ? args[args.indexOf('--sites') + 1].split(',') : null;
mkdirSync(out, { recursive: true });

/** The painter's own pictures: 8 bit RGBA, not interlaced. */
function decodePng(b) {
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  if (b[24] !== 8 || b[25] !== 6 || b[28] !== 0) throw new Error('not an 8 bit RGBA picture');
  const data = [];
  for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) {
    if (b.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * 4, rgba = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0, up = y ? rgba[(y - 1) * stride + x] : 0, c = y && x >= 4 ? rgba[(y - 1) * stride + x - 4] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (a + up) >> 1;
      else if (filter === 4) {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      rgba[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + add) & 255;
    }
  }
  return { width, rgba };
}

// ---- the deck's lines and the lamps of a type, from its mesh and pieces

/** `mesh`: decoded corners (32 bytes each, painter's x, height, -y) and triangles; `reach`: metres of 32767. */
function markOf(bytes, index, reach) {
  const v = new DataView(bytes.buffer, bytes.byteOffset), at = (i) => [v.getInt16(i * 32, true), -v.getInt16(i * 32 + 4, true), v.getInt16(i * 32 + 2, true)].map((q) => (q / 32767) * reach);
  const flat = [], area = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [at(index[t]), at(index[t + 1]), at(index[t + 2])];
    const n = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const z = (a[2] + b[2] + c[2]) / 3, rise = Math.max(a[2], b[2], c[2]) - Math.min(a[2], b[2], c[2]);
    if (rise > 0.15 || Math.abs(n) < 0.02) continue;
    const key = Math.round(z * 4) / 4;
    area.set(key, (area.get(key) ?? 0) + Math.abs(n) / 2);
    flat.push([a, b, c, z, Math.abs(n) / 2]);
  }
  const deck = [...area].sort((a, b) => b[1] - a[1])[0];
  if (!deck || deck[1] < 200) return null;
  const on = flat.filter((f) => Math.abs(f[3] - deck[0]) < 0.3);
  // The deck's box without stragglers: the outer 2 % of the area on each side don't count.
  const edge = (k, sign) => {
    const list = on.map((f) => [sign * Math.min(...f.slice(0, 3).map((p) => sign * p[k])), f[4]]).sort((a, b) => sign * (a[0] - b[0]));
    let sum = 0;
    const want = on.reduce((s, f) => s + f[4], 0) * 0.02;
    for (const [x, a] of list) if ((sum += a) >= want) return x;
    return list[0][0];
  };
  const box = [edge(0, 1), edge(1, 1), edge(0, -1), edge(1, -1)];
  const w = box[2] - box[0], h = box[3] - box[1];
  return { z: deck[0], box: box.map((x) => +x.toFixed(2)), ring: [+((box[0] + box[2]) / 2).toFixed(2), +((box[1] + box[3]) / 2).toFixed(2), +(Math.min(w, h) * 0.3).toFixed(2)] };
}

const WARM = [1, 0.62, 0.3], WHITE = [1, 0.8, 0.55], RED = [1, 0.12, 0.08];
/** A few lamps: the pad's edge, one by each of up to four doors, one on a mast. `pieces`: ['', mesh, 3x4]. */
function lampsOf(type, pieces, mark, top) {
  const out = [], add = (p, c, dim = 1) => out.push([...p.map((x) => +x.toFixed(2)), ...c.map((x) => +(x * dim).toFixed(3))]);
  if (mark && type.startsWith('landing_pad')) {
    const [x0, y0, x1, y1] = mark.box;
    for (const x of [x0 + 0.6, (x0 + x1) / 2, x1 - 0.6])
      for (const y of [y0 + 0.6, (y0 + y1) / 2, y1 - 0.6]) if (x !== (x0 + x1) / 2 || y !== (y0 + y1) / 2) add([x, y, mark.z + 0.35], WHITE, 0.7);
  }
  const doors = [];
  for (const [, mesh, m] of pieces) {
    if (!/\/door[^/]*\.cg|_door_[^/]*\.cg|wall_[^/]*door/.test(mesh)) continue;
    const p = [m[0][3], m[1][3], m[2][3]];
    if (doors.every((d) => Math.hypot(d[0] - p[0], d[1] - p[1], d[2] - p[2]) > 8)) doors.push(p);
  }
  for (const [x, y, z] of doors.slice(0, 4)) add([x, y, z + 2.8], WARM);
  if (top && /^(watchtower|communications|surveyance|turret)/.test(type)) add([top[0], top[1], top[2] + 0.3], RED);
  return out;
}

// ---- the files

// The painter keeps older outputs beside the new ones: publish.json names the current.
const found = (t, what) => `${P}/${t}/${JSON.parse(readFileSync(`${P}/${t}/publish.json`)).bodies[t][what].file}`;
const open = (file) => {
  const b = readFileSync(file), n = b.readUInt32LE(4), head = JSON.parse(b.subarray(8, 8 + n));
  return { head, data: b.subarray(8 + n) };
};
const types = {}, cells = [], seen = new Map(), near = new Map();
let size = 0;
for (const t of readdirSync(P).sort()) {
  const far = open(found(t, 'far')), file = open(found(t, 'near')), m = file.head.meshes.body;
  const bytes = new Uint8Array(m.verts * 32);
  MeshoptDecoder.decodeVertexBuffer(bytes, m.verts, 32, file.data.subarray(m.v[0], m.v[0] + m.v[1]));
  const { width, rgba } = decodePng(readFileSync(found(t, 'nearTex')));
  const side = width / 8;
  if (size && side !== size) throw new Error(`${t}: cells of ${side}, not ${size}`);
  size = side;
  const to = new Map();
  for (let i = 0; i < m.verts; i++) {
    const c = bytes[i * 32 + 6];
    if (!c) continue;
    if (!to.has(c)) {
      const x = ((c - 1) % 8) * side, y = Math.floor((c - 1) / 8) * side, cell = Buffer.alloc(side * side * 4);
      for (let r = 0; r < side; r++) rgba.copy(cell, r * side * 4, ((y + r) * width + x) * 4, ((y + r) * width + x + side) * 4);
      const key = createHash('sha1').update(cell).digest('hex');
      if (!seen.has(key)) { cells.push(cell); seen.set(key, cells.length); }
      to.set(c, seen.get(key));
    }
    bytes[i * 32 + 6] = to.get(c);
  }
  near.set(t, { file, m, bytes });
  const radius = far.head.paint.radius, reach = m.scale * radius;
  const index = new Uint32Array(m.count);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), m.count, 4, file.data.subarray(m.t[0], m.t[0] + m.t[1]));
  const paint = JSON.parse(readFileSync(`${DEFS}/${t}.json`));
  const family = JSON.parse(readFileSync(`${DEFS}/family-${paint.family}.json`));
  const deck = t.startsWith('landing_pad') ? markOf(bytes, index, reach) : null;
  let top = null;
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < m.verts; i++) {
    const p = [view.getInt16(i * 32, true), -view.getInt16(i * 32 + 4, true), view.getInt16(i * 32 + 2, true)].map((q) => (q / 32767) * reach);
    if (!top || p[2] > top[2]) top = p;
  }
  types[t] = { near: `tile-${t}.near.bin`, mid: `tile-${t}.mid.bin`, far: `tile-${t}.far.bin`, radius,
    ...(deck ? { mark: { ...deck, ...family.marks, ...paint.marks } } : {}),
    lamps: lampsOf(t, JSON.parse(readFileSync(`${PLACED}/${t}.json`)), deck, top) };
  for (const level of ['mid', 'far']) copyFileSync(found(t, level), `${out}/tile-${t}.${level}.bin`);
}
if (cells.length > 255) throw new Error(`${cells.length} pictures: a corner holds 255`);
for (const [t, { file, m, bytes }] of near) {
  const v = Buffer.from(MeshoptEncoder.encodeVertexBuffer(bytes, m.verts, 32)), index = file.data.subarray(m.t[0], m.t[0] + m.t[1]);
  const head = Buffer.from(JSON.stringify({ ...file.head, meshes: { body: { ...m, v: [0, v.length], t: [v.length, index.length] } } }));
  const start = Buffer.from('VBD1\0\0\0\0'); start.writeUInt32LE(head.length, 4);
  writeFileSync(`${out}/tile-${t}.near.bin`, Buffer.concat([start, head, v, index]));
}
const across = Math.max(1, Math.ceil(Math.sqrt(cells.length))), width = across * size, sheet = Buffer.alloc(width * width * 4);
cells.forEach((cell, i) => {
  for (let r = 0; r < size; r++) cell.copy(sheet, ((Math.floor(i / across) * size + r) * width + (i % across) * size) * 4, r * size * 4, (r + 1) * size * 4);
});
writeFileSync(`${out}/tiles.png`, await encodePng(width, width, sheet));
writeFileSync(`${out}/tiles.json`, JSON.stringify({ v: 1, picture: 'tiles.png', cells: across, types }));
let sites = 0;
for (const f of readdirSync(SITES)) {
  const job = JSON.parse(readFileSync(`${SITES}/${f}`));
  if (only && !only.includes(String(job.id))) continue;
  let tiles = job.tiles.map(([name, m]) => [name.toLowerCase().replace('tile_ht_a_', ''), m.slice(0, 3).flat().map((x) => +x.toFixed(6))]);
  if (partial) tiles = tiles.filter(([t]) => types[t]);
  writeFileSync(`${out}/tiles-${job.id}.json`, JSON.stringify({ tiles }));
  sites++;
}
console.log(JSON.stringify({ types: Object.keys(types).length, pictures: cells.length, cell: size, sheet: width, sites }));
