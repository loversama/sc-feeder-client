// Two painted places side by side: the heads of the files, the meshes field by field, the pictures pixel by pixel.
//
//   node compare.mjs <painter folder> <out dir a> <out dir b>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [painter, A, B] = process.argv.slice(2);
const { MeshoptDecoder } = await import(pathToFileURL(path.join(painter, 'node_modules/meshoptimizer/meshopt_decoder.mjs')).href);
const { decodePng } = await import(pathToFileURL(path.join(painter, 'scripts/paint/png.mjs')).href);
await MeshoptDecoder.ready;
const files = (dir) => Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'publish.json'), 'utf8')).bodies)[0];
const [a, b] = [files(A), files(B)];
if (Object.keys(a).sort().join() !== Object.keys(b).sort().join()) console.log('FILES DIFFER', Object.keys(a), Object.keys(b));

/** Every number or word of `x` that `y` has otherwise. */
function head(x, y, at, out) {
  if (typeof x === 'number' && typeof y === 'number') { if (Math.abs(x - y) > 1e-6 * Math.max(1, Math.abs(x))) out.push(`${at}: ${x} / ${y}`); }
  else if (x && typeof x === 'object') for (const k of new Set([...Object.keys(x), ...Object.keys(y ?? {})])) { if (k !== 'v' && k !== 't') head(x[k], y?.[k], `${at}.${k}`, out); }
  else if (x !== y) out.push(`${at}: ${x} / ${y}`);
}
function open(dir, entry) {
  const f = fs.readFileSync(path.join(dir, entry.file)), n = f.readUInt32LE(4), h = JSON.parse(f.subarray(8, 8 + n));
  const cut = ([at, len]) => new Uint8Array(f.subarray(8 + n + at, 8 + n + at + len));
  const meshes = Object.entries(h.meshes).map(([name, m]) => {
    const v = new Uint8Array(m.verts * m.stride), t = new Uint8Array(m.count * 4);
    MeshoptDecoder.decodeVertexBuffer(v, m.verts, m.stride, cut(m.v));
    MeshoptDecoder.decodeIndexBuffer(t, m.count, 4, cut(m.t));
    return { name, m, v, t: new Uint32Array(t.buffer) };
  });
  return { h, meshes, raw: Object.fromEntries(Object.entries(h.raw ?? {}).map(([k, at]) => [k, cut(at)])) };
}
const fields = { place: [0, 6], cell: [6, 8], normal: [8, 11], glow: [12, 16], paint: [16, 19], open: [19, 20], spot: [20, 28], star: [28, 29], rough: [29, 31], hangar: [31, 32] };
for (const key of Object.keys(a)) {
  if (!b[key]) continue;
  const bytes = `${a[key].bytes} / ${b[key].bytes} bytes`;
  if (a[key].sha256 === b[key].sha256) { console.log(`${key}: identical, ${bytes}`); continue; }
  if (a[key].file.endsWith('.png')) {
    const [x, y] = [A, B].map((dir, i) => decodePng(fs.readFileSync(path.join(dir, (i ? b : a)[key].file))));
    let sum = 0, worst = 0, other = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      let d = 0;
      for (let c = 0; c < 4; c++) { const e = Math.abs(x.data[i + c] - y.data[i + c]); sum += e; d = Math.max(d, e); }
      if (d) other++;
      worst = Math.max(worst, d);
    }
    console.log(`${key}: ${x.width}/${y.width} px, ${other} pixels differ, mean ${(sum / x.data.length).toFixed(5)}, worst ${worst}, ${bytes}`);
    continue;
  }
  const [x, y] = [open(A, a[key]), open(B, b[key])];
  const out = [];
  head(x.h, y.h, key, out);
  console.log(`${key}: ${bytes}; head ${out.length ? `differs in ${out.length}: ${out.slice(0, 8).join('; ')}` : 'the same'}`);
  for (const [name, r] of Object.entries(x.raw)) console.log(`  ${name}: ${r.reduce((n, q, i) => n + (q !== y.raw[name]?.[i]), 0)} of ${r.length} bytes differ`);
  x.meshes.forEach((p, i) => {
    const q = y.meshes[i];
    const notes = [`${p.m.verts}/${q.m.verts} corners`, `${p.m.count / 3}/${q.m.count / 3} triangles`, `${p.t.reduce((n, v, k) => n + (v !== q.t[k]), 0)} indices differ`];
    if (p.m.verts === q.m.verts) for (const [field, [from, to]] of Object.entries(fields)) {
      let n = 0, worst = 0;
      for (let v = 0; v < p.m.verts; v++) {
        let other = false;
        for (let k = from; k < to; k++) { const d = Math.abs(p.v[v * 32 + k] - q.v[v * 32 + k]); if (d) other = true; worst = Math.max(worst, d); }
        n += other;
      }
      if (n) notes.push(`${field} differs in ${n} (at most ${worst})`);
    }
    console.log(`  ${p.name}: ${notes.join(', ')}`);
  });
}
