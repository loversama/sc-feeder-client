// The painter's light (`scripts/paint/light.mjs`) done by the helper instead: the same triangles go in, the same
// halved triangles, joined corners and shade come out, several times sooner. The files are described in src/bake/light.rs.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * `soup`: P, N, UV, SURF of the painter. `rays`: [ox, oy, oz, dx, dy, dz, max, 0 nearest or 1 farthest] to be traced
 * against the triangles as they went in. Returns the new soup, the index, the corners and their shade.
 */
export function lightNative(exe, work, { P, N, UV, SURF, sun, rays, hangars, power, more, threads }) {
  const tris = SURF.length;
  const head = Buffer.alloc(20);
  head.write('VLL1');
  [tris, rays, hangars.length, more.length].forEach((v, i) => head.writeUInt32LE(v, 4 + i * 4));
  const bytes = (list, Type = Float64Array) => new Uint8Array(Type.from(list).buffer);
  const input = path.join(work, 'light.in'), output = path.join(work, 'light.out');
  fs.mkdirSync(work, { recursive: true });
  const to = fs.openSync(input, 'w');
  for (const part of [head, bytes([sun.az, sun.el, power]), bytes(hangars.flat()), bytes(more.flat()), bytes(P), bytes(N), bytes(UV), bytes(SURF, Int32Array)]) fs.writeSync(to, part);
  fs.closeSync(to);
  const said = JSON.parse(execFileSync(exe, ['light', input, output, String(threads)], { encoding: 'utf8', windowsHide: true }).trim().split('\n').at(-1));
  const b = fs.readFileSync(output);
  if (!process.env.VOIDLOG_LIGHT_KEEP) fs.rmSync(input);
  fs.rmSync(output);
  const out = b.readUInt32LE(4), corners = b.readUInt32LE(8);
  let at = 12;
  const take = (Type, n) => {
    const a = new Type(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + n * Type.BYTES_PER_ELEMENT));
    at += n * Type.BYTES_PER_ELEMENT;
    return a;
  };
  return {
    P: take(Float64Array, out * 9), N: take(Float64Array, out * 9), UV: take(Float64Array, out * 6), SURF: take(Int32Array, out),
    index: take(Uint32Array, out * 3), corners: take(Uint32Array, corners * 2), shade: take(Float32Array, corners * 3), hits: take(Float64Array, more.length),
    said,
  };
}
