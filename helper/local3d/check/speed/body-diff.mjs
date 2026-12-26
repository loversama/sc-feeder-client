// What differs between the near meshes of two painted stations, field by field.
//   node body-diff.mjs <painter folder> <a.near.bin> <b.near.bin>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [painter, a, b] = process.argv.slice(2);
const { MeshoptDecoder } = await import(pathToFileURL(path.join(painter, 'node_modules/meshoptimizer/meshopt_decoder.mjs')).href);
await MeshoptDecoder.ready;
function open(file) {
  const f = fs.readFileSync(file), n = f.readUInt32LE(4), head = JSON.parse(f.subarray(8, 8 + n)), m = head.meshes.body;
  const cut = ([at, len]) => new Uint8Array(f.subarray(8 + n + at, 8 + n + at + len));
  const v = new Uint8Array(m.verts * m.stride), t = new Uint8Array(m.count * 4);
  MeshoptDecoder.decodeVertexBuffer(v, m.verts, m.stride, cut(m.v));
  MeshoptDecoder.decodeIndexBuffer(t, m.count, 4, cut(m.t));
  return { m, v, t };
}
const [x, y] = [open(a), open(b)];
console.log('corners', x.m.verts, y.m.verts, 'indices', x.m.count, y.m.count, 'index bytes differ', x.t.reduce((n, q, i) => n + (q !== y.t[i]), 0));
const fields = { place: [0, 6], cell: [6, 8], normal: [8, 11], glow: [12, 16], paint: [16, 19], open: [19, 20], spot: [20, 28], star: [28, 29], rough: [29, 31], hangar: [31, 32] };
for (const [name, [from, to]] of Object.entries(fields)) {
  let n = 0, worst = 0;
  for (let i = 0; i < x.m.verts; i++) {
    let other = false;
    for (let k = from; k < to; k++) { const d = Math.abs(x.v[i * 32 + k] - y.v[i * 32 + k]); if (d) other = true; worst = Math.max(worst, d); }
    n += other;
  }
  if (n) console.log(name, 'differs in', n, 'corners, at most', worst, 'of 255');
}
