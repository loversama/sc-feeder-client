// A settlement planet's painted buildings, as the map loads them: from the painter's output, one picture sheet for all
// tile types (near files point into it), tiles.json, and each settlement's placements. Everything stays on the PC.
//
//   node planet-tiles.mjs <painted> <paint defs> <placements> <sites> <out> [--partial] [--sites 1,2] [--planet <planet.json>]
//
// painted: <type>/publish.json and its files; paint defs: <type>.json and family-*.json; placements: <type>.json (rows
// [layer, mesh, 3x4]); sites: one {id, tiles: [[name, matrix]]} file per settlement. --partial: a site lists only the
// types that are painted. --planet: also write far-<site>.bin, the model a settlement shows from far off, out of the
// painted far files, in the planet's modelColors.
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
const planet = args.includes('--planet') ? JSON.parse(readFileSync(args[args.indexOf('--planet') + 1])) : null;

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

/**
 * The largest rectangle that lies on the deck all over: a box round everything at deck height also takes in side
 * platforms and ramps, and the painted line would run across them. Small gaps (fittings let into the deck) count
 * as deck.
 */
function largestRect(on, cell = 0.5) {
  const xs = on.flatMap((f) => f.slice(0, 3).map((p) => p[0])), ys = on.flatMap((f) => f.slice(0, 3).map((p) => p[1]));
  const x0 = xs.reduce((a, b) => Math.min(a, b)), y0 = ys.reduce((a, b) => Math.min(a, b));
  const W = Math.ceil((xs.reduce((a, b) => Math.max(a, b)) - x0) / cell), H = Math.ceil((ys.reduce((a, b) => Math.max(a, b)) - y0) / cell);
  let grid = new Uint8Array(W * H);
  const side = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  for (const [a, b, c] of on) {
    const lo = (k, o) => Math.max(0, Math.floor((Math.min(a[k], b[k], c[k]) - o) / cell)), hi = (k, o, n) => Math.min(n - 1, Math.floor((Math.max(a[k], b[k], c[k]) - o) / cell));
    for (let j = lo(1, y0); j <= hi(1, y0, H); j++)
      for (let i = lo(0, x0); i <= hi(0, x0, W); i++) {
        const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell, u = side(a, b, x, y), v = side(b, c, x, y), w = side(c, a, x, y);
        if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) grid[j * W + i] = 1;
      }
  }
  // Grow by two cells and shrink by two: gaps under 2 m close, the outline stays.
  for (const want of [1, 1, 0, 0]) {
    const next = grid.slice();
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++)
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
          if ((grid[(j + dj) * W + i + di] && i + di >= 0 && i + di < W ? 1 : 0) === want) next[j * W + i] = want;
    grid = next;
  }
  // Rows of filled cells above each column, and the widest rectangle under them.
  const tall = new Array(W + 1).fill(0);
  let best = 0, box = null;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) tall[i] = grid[j * W + i] ? tall[i] + 1 : 0;
    const stack = [];
    for (let i = 0; i <= W; i++) {
      while (stack.length && tall[stack.at(-1)] >= tall[i]) {
        const h = tall[stack.pop()], left = stack.length ? stack.at(-1) + 1 : 0;
        if (h * (i - left) > best) (best = h * (i - left)), (box = [x0 + left * cell, y0 + (j + 1 - h) * cell, x0 + i * cell, y0 + (j + 1) * cell]);
      }
      stack.push(i);
    }
  }
  return box;
}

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
  const box = largestRect(on);
  if (!box) return null;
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

// ---- the model from far off: the types' own far files, put in place

/** Corners of one grid cell become one, per colour; empty and doubled triangles go. Cell in 1/50 m. */
function merged(points, faces, cell, snap) {
  const ids = new Uint32Array(points.length / 4), grid = new Map(), v = [], f = [], seen = new Set();
  for (let i = 0; i < points.length; i += 4) {
    const at = [0, 1, 2].map((k) => Math.round(points[i + k] / cell[k]));
    const key = `${at},${points[i + 3]}`;
    let id = grid.get(key);
    if (id === undefined) {
      grid.set(key, (id = v.length / 4));
      for (let k = 0; k < 3; k++) v.push(snap ? at[k] * cell[k] : points[i + k]);
      v.push(points[i + 3]);
    }
    ids[i / 4] = id;
  }
  for (let i = 0; i < faces.length; i += 3) {
    let a = ids[faces[i]], b = ids[faces[i + 1]], c = ids[faces[i + 2]];
    if (a === b || b === c || a === c) continue;
    while (a > b || a > c) [a, b, c] = [b, c, a];
    const key = `${a},${b},${c}`;
    if (seen.has(key)) continue;
    seen.add(key);
    f.push(a, b, c);
  }
  return { v, f };
}

/** A painted far file as corners x, y, z (1/50 m, the building's frame, z up) and a colour number. */
function farType(t, radius) {
  const { head, data } = open(found(t, 'far')), m = head.meshes.body;
  const bytes = new Uint8Array(m.verts * 32), index = new Uint32Array(m.count);
  MeshoptDecoder.decodeVertexBuffer(bytes, m.verts, 32, data.subarray(m.v[0], m.v[0] + m.v[1]));
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), m.count, 4, data.subarray(m.t[0], m.t[0] + m.t[1]));
  // 1 is the planet's window colour (it glows at night); paint takes the nearest of the others, never a lamp.
  const colours = planet.modelColors.map((c, i) => [i, c]).filter(([i]) => i !== 1 && i !== 2);
  const view = new DataView(bytes.buffer), unit = (m.scale * radius * 50) / 32767, points = new Array(m.verts * 4);
  for (let i = 0; i < m.verts; i++) {
    const o = i * 32;
    points[i * 4] = view.getInt16(o, true) * unit;
    points[i * 4 + 1] = -view.getInt16(o + 4, true) * unit;
    points[i * 4 + 2] = view.getInt16(o + 2, true) * unit;
    let best = 1, near = Infinity;
    if (!bytes[o + 15]) {
      for (const [n, c] of colours) {
        const d = (c[0] - bytes[o + 16]) ** 2 + (c[1] - bytes[o + 17]) ** 2 + (c[2] - bytes[o + 18]) ** 2;
        if (d < near) (near = d), (best = n);
      }
    }
    points[i * 4 + 3] = best;
  }
  // The painter's own lamps (lit surfaces outside), in radii, x, height, -y.
  const lamps = (head.lamps ?? []).map((l) => [l[0] * radius, -l[2] * radius, l[1] * radius]);
  return { ...merged(points, index, [65, 65, 55], false), lamps };
}

/** One settlement's far model, in the format of utils/starmap/planet/modelFile.ts. */
function farSite(tiles, types, info) {
  const points = [], faces = [], doors = [];
  for (const [t, m] of tiles) {
    const one = types.get(t);
    if (!one) continue;
    const base = points.length / 4;
    for (let i = 0; i < one.v.length; i += 4) {
      for (let r = 0; r < 3; r++) {
        const p = m[r * 4] * one.v[i] + m[r * 4 + 1] * one.v[i + 1] + m[r * 4 + 2] * one.v[i + 2] + m[r * 4 + 3] * 50;
        points.push(Math.max(-32767, Math.min(32767, Math.round(p))));
      }
      points.push(one.v[i + 3]);
    }
    for (const i of one.f) faces.push(base + i);
    // Its lamps and the door lamps (the warm ones of tiles.json), put back after thinning: they show at night.
    for (const l of [...one.lamps, ...info[t].lamps.filter((l) => l[3] === 1 && l[4] > 0.3)]) doors.push([0, 1, 2].map((r) => m[r * 4] * l[0] + m[r * 4 + 1] * l[1] + m[r * 4 + 2] * l[2] + m[r * 4 + 3]));
  }
  const { v, f } = merged(points, faces, [130, 130, 110], true);
  // A lamp is a small solid in the planet's lamp colour (number 2), large enough to stand out of the wall the door is in.
  for (const [x, y, z] of doors) {
    const base = v.length / 4;
    for (const [dx, dy, dz] of [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]]) {
      v.push(...[x + dx * 1.1, y + dy * 1.1, z + dz * 1.1].map((q) => Math.max(-32767, Math.min(32767, Math.round(q * 50)))), 2);
    }
    for (const i of [0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2]) f.push(base + i);
  }
  // Only the corners still used, numbered in the order the triangles meet them.
  const order = new Int32Array(v.length / 4).fill(-1), used = new Int16Array(v.length), index = new Uint32Array(f.length);
  let count = 0;
  f.forEach((old, i) => {
    if (order[old] < 0) {
      order[old] = count;
      for (let k = 0; k < 4; k++) used[count * 4 + k] = v[old * 4 + k];
      count++;
    }
    index[i] = order[old];
  });
  const p = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(used.buffer, 0, count * 8), count, 8);
  const t = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(index.buffer), index.length, 4);
  const head = new Uint32Array([0x4d58594e, count, index.length, p.length, t.length]);
  return { bytes: zlib.gzipSync(Buffer.concat([Buffer.from(head.buffer), p, t]), { level: 9 }), triangles: index.length / 3 };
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
let sites = 0, farBytes = 0, farTriangles = 0;
const fars = planet && new Map(Object.entries(types).map(([t, { radius }]) => [t, farType(t, radius)]));
for (const f of readdirSync(SITES)) {
  const job = JSON.parse(readFileSync(`${SITES}/${f}`));
  if (only && !only.includes(String(job.id))) continue;
  let tiles = job.tiles.map(([name, m]) => [name.toLowerCase().replace('tile_ht_a_', ''), m.slice(0, 3).flat().map((x) => +x.toFixed(6))]);
  if (partial) tiles = tiles.filter(([t]) => types[t]);
  writeFileSync(`${out}/tiles-${job.id}.json`, JSON.stringify({ tiles }));
  if (fars) {
    const model = farSite(tiles, fars, types);
    writeFileSync(`${out}/far-${job.id}.bin`, model.bytes);
    farBytes += model.bytes.length;
    farTriangles += model.triangles;
  }
  sites++;
}
// How the map lights a settlement's far model (its glowing parts at night, the plain blocks' colours).
if (fars) writeFileSync(`${out}/settlements.json`, JSON.stringify({ glow: { open: [0.84, 0.49, 0.21], amongSiteLights: [0.31, 0.16, 0.055] }, blocks: { walls: '#566371', roofs: '#b8bcb9' } }));
console.log(JSON.stringify({ types: Object.keys(types).length, pictures: cells.length, cell: size, sheet: width, sites, ...(fars ? { farBytes, farTriangles } : {}) }));
