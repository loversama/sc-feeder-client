// Both ways of working out a station's light on the same input, and what differs. The input is a file the painter
// wrote for the helper (kept with VOIDLOG_LIGHT_KEEP).
//
//   node light-compare.mjs <painter folder> <light.in> <helper> [threads]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const [painter, input, helper, threads = '4'] = process.argv.slice(2);
const { crew, makeTree, tracer, share } = await import(pathToFileURL(path.join(painter, 'scripts/paint/light.mjs')).href);
const b = fs.readFileSync(input);
const [tris, rays, nh, no] = [4, 8, 12, 16].map((at) => b.readUInt32LE(at));
let at = 20;
const take = (Type, n) => {
  const a = new Type(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + n * Type.BYTES_PER_ELEMENT));
  at += n * Type.BYTES_PER_ELEMENT;
  return a;
};
const [az, el, power] = take(Float64Array, 3);
const flat = take(Float64Array, nh * 3), more = take(Float64Array, no * 8);
const hangars = Array.from({ length: nh }, (_, i) => Array.from(flat.subarray(i * 3, i * 3 + 3)));
const P = take(Float64Array, tris * 9), N = take(Float64Array, tris * 9), UV = take(Float64Array, tris * 6), SURF = take(Int32Array, tris);

let began = performance.now();
const shared = (list, Type = Float64Array) => { const a = share(Type, list.length); a.set(list); return a; };
const tree = makeTree(P), ray = tracer(tree), team = crew(tree, { sun: { az, el }, rays }, Number(threads));
const parts = await team.run('refine', { P: shared(P), N: shared(N), UV: shared(UV), SURF: shared(SURF, Int32Array) }, tris);
const join = (name, Type) => { const o = new Type(parts.reduce((n, p) => n + p[name].length, 0)); let i = 0; for (const p of parts) { o.set(p[name], i); i += p[name].length; } return o; };
const soup = { P: join('p', Float64Array), N: join('n', Float64Array), UV: join('uv', Float64Array), SURF: join('surf', Int32Array) };
const keys = new Map(), corner = [], index = new Uint32Array(soup.SURF.length * 3);
for (let t = 0; t < soup.SURF.length; t++) for (let c = 0; c < 3; c++) {
  const v = t * 3 + c, { P, N, UV, SURF } = soup, key = `${Math.round(P[v * 3] * 2)},${Math.round(P[v * 3 + 1] * 2)},${Math.round(P[v * 3 + 2] * 2)},${Math.round(N[v * 3] * 20)},${Math.round(N[v * 3 + 1] * 20)},${Math.round(N[v * 3 + 2] * 20)},${SURF[t]},${Math.round(UV[v * 2] * 64)},${Math.round(UV[v * 2 + 1] * 64)}`;
  let i = keys.get(key);
  if (i === undefined) { i = corner.length; keys.set(key, i); corner.push([v, SURF[t], t]); }
  index[v] = i;
}
const shade = (await team.run('shade', { P: shared(soup.P), N: shared(soup.N), at: shared(corner.map((c) => c[0]), Int32Array), of: shared(corner.map((c) => c[2]), Int32Array), hangars, power, rays }, corner.length)).flatMap((x) => Array.from(x));
const hits = [];
for (let i = 0; i < no; i++) { const [ox, oy, oz, dx, dy, dz, max, want] = more.subarray(i * 8, i * 8 + 8); hits.push(ray(ox, oy, oz, dx, dy, dz, max, false, want === 1)); }
await team.stop();
const script_s = (performance.now() - began) / 1000;

const output = `${input}.out`;
began = performance.now();
const said = JSON.parse(execFileSync(helper, ['light', input, output, threads], { encoding: 'utf8' }).trim().split('\n').at(-1));
const helper_s = (performance.now() - began) / 1000;
const o = fs.readFileSync(output);
fs.rmSync(output);
const outTris = o.readUInt32LE(4), corners = o.readUInt32LE(8);
let from = 12;
const read = (Type, n) => { const a = new Type(o.buffer.slice(o.byteOffset + from, o.byteOffset + from + n * Type.BYTES_PER_ELEMENT)); from += n * Type.BYTES_PER_ELEMENT; return a; };
const got = { P: read(Float64Array, outTris * 9), N: read(Float64Array, outTris * 9), UV: read(Float64Array, outTris * 6), SURF: read(Int32Array, outTris), index: read(Uint32Array, outTris * 3), corner: read(Uint32Array, corners * 2), shade: read(Float32Array, corners * 3), hits: read(Float64Array, no) };

console.log(JSON.stringify({ script_s: +script_s.toFixed(2), helper_s: +helper_s.toFixed(2), helper: said, tris: [soup.SURF.length, outTris], corners: [corner.length, corners] }));
const differ = (name, a, b) => {
  let n = 0, worst = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!(a[i] === b[i] || (Number.isNaN(a[i]) && Number.isNaN(b[i])))) { n++; worst = Math.max(worst, Math.abs(a[i] - b[i]) || 0); }
  console.log(`${name}: ${n} of ${a.length} differ, at most ${worst}`);
};
for (const k of ['P', 'N', 'UV', 'SURF']) differ(k, soup[k], got[k]);
differ('index', index, got.index);
if (corner.length === corners) differ('shade', Float32Array.from(shade), got.shade);
differ('hits', Float64Array.from(hits), got.hits);
for (let t = 0; t < soup.SURF.length; t++) {
  let same = true;
  for (let i = 0; i < 9; i++) if (soup.P[t * 9 + i] !== got.P[t * 9 + i]) same = false;
  if (!same) { console.log('first other triangle', t, '\n ', Array.from(soup.P.subarray(t * 9, t * 9 + 18)).join(' '), '\n ', Array.from(got.P.subarray(t * 9, t * 9 + 18)).join(' ')); break; }
}
