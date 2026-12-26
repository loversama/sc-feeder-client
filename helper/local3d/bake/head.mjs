// The real male and female head, as a body file of its own (the figure draws it in place of the plain one). The rules
// are those the hosted head files were built with: features are darkened through the shade byte, and the poses are
// those of the plain body file.
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

// cut: lowest point kept (inside the neck sock); jaw: below it the neck stays on show under a helmet
const BODY = { m: { head: 'male02_t2_head_diff', brows: 'brows_002_opac', cut: 1.56, sock: 1.64, jaw: 1.615 }, f: { head: 'female01_t2_head_diff', brows: 'brows_001_opac', cut: 1.51, sock: 1.57, jaw: 1.565 } };

/** The textures a head is coloured from: skin, brows, cropped hair, eyes. */
export const HEAD_TEXTURES = {
  m: ['Objects/Characters/Human/heads/male/npc/male02/textures/male02_t2_head_diff.tif', 'objects/characters/human/heads/shared/brows/male/npc/m_brows_002/textures/brows_002_opac.tif', 'Objects/Characters/Human/heads/shared/hair_v2/sc/female/textures/f_hair_03_scalp.tif', 'Objects/Characters/Human/heads/shared/eyes/textures/human_eye_brown_diff.tif'],
  f: ['Objects/Characters/Human/heads/female/npc/female01/textures/female01_t2_head_diff.tif', 'objects/characters/human/heads/shared/brows/male/npc/m_brows_001/textures/brows_001_opac.tif', 'Objects/Characters/Human/heads/shared/hair_v2/sc/female/textures/f_hair_03_scalp.tif', 'Objects/Characters/Human/heads/shared/eyes/textures/human_eye_brown_diff.tif'],
};

const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let x = 0; for (let k = 0; k < 4; k++) x += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = x } return o };
const TOGAME = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];
const lum = c => .3 * c[0] + .59 * c[1] + .11 * c[2], mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t), clamp = x => Math.max(0, Math.min(1, x));
const HAIR = [58, 44, 36], BROW = [70, 50, 40];
// one mesh of the export, standing in the skeleton's rest pose
function meshes(d, body, skeletons) {
  const par = new Map(); for (const n of d.getRoot().listNodes()) for (const c of n.listChildren()) if (!par.has(c)) par.set(c, n);
  const W = new Map(), w = n => { if (W.has(n)) return W.get(n); const p = par.get(n), m = mul(p ? w(p) : TOGAME, n.getMatrix()); W.set(n, m); return m };
  const boneOf = n => { for (; n; n = par.get(n)) if (skeletons[body].includes(n.getName())) return n.getName(); return 'Hips' };
  return (nameRe, matRe) => d.getRoot().listNodes().filter(n => n.getMesh() && nameRe.test(n.getName())).flatMap(n => { const sk = n.getSkin(), J = sk.listJoints(), ib = sk.getInverseBindMatrices().getArray(), M = J.map((j, i) => mul(w(j), ib.subarray(i * 16, i * 16 + 16))), BN = J.map(boneOf);
    return n.getMesh().listPrimitives().filter(p => !matRe || matRe.test(p.getMaterial().getName())).map(p => { const I = p.getIndices().getArray(), P = p.getAttribute('POSITION').getArray(), N = p.getAttribute('NORMAL'), UV = p.getAttribute('TEXCOORD_0'), sets = ['0', '1'].filter(s => p.getAttribute('JOINTS_' + s)).map(s => [p.getAttribute('JOINTS_' + s).getArray(), p.getAttribute('WEIGHTS_' + s)]), at = new Map(), V = [], idx = [];
      for (const i of I) { let j = at.get(i); if (j === undefined) { const m = new Float64Array(16), bw = new Map(), w4 = [], q = [], uv = []; for (const [js, ws] of sets) { ws.getElement(i, w4); for (let k = 0; k < 4; k++) if (w4[k]) { const B = M[js[i * 4 + k]], name = BN[js[i * 4 + k]]; bw.set(name, (bw.get(name) || 0) + w4[k]); for (let e = 0; e < 16; e++) m[e] += w4[k] * B[e] } }
          N.getElement(i, q); UV.getElement(i, uv); const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], p3 = [0, 1, 2].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]), n3 = [0, 1, 2].map(r => m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2]), l = Math.hypot(...n3) || 1;
          j = V.push({ p: p3, n: n3.map(v => v / l), uv, b: bw }) - 1; at.set(i, j) } idx.push(j) }
      return { V, idx } }) });
}
// closest point of a mesh: how far, and the texture coordinate there
function nearest(mesh) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], T = [];
  for (let t = 0; t < mesh.idx.length; t += 3) { const v = [0, 1, 2].map(k => mesh.V[mesh.idx[t + k]]), c = [0, 1, 2].map(i => (v[0].p[i] + v[1].p[i] + v[2].p[i]) / 3); T.push({ v, c, r: Math.max(...v.map(x => Math.hypot(...sub(x.p, c)))) }) }
  return p => { let best = 1e9, uv = null;
    for (const { v, c, r } of T) { if (Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r >= best) continue;
      const [a, b, cc] = v.map(x => x.p), ab = sub(b, a), ac = sub(cc, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap), bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp), cp = sub(p, cc), d5 = dot(ab, cp), d6 = dot(ac, cp), va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2; let s, q;
      if (d1 <= 0 && d2 <= 0) [s, q] = [0, 0]; else if (d3 >= 0 && d4 <= d3) [s, q] = [1, 0]; else if (vc <= 0 && d1 >= 0 && d3 <= 0) [s, q] = [d1 / (d1 - d3), 0]; else if (d6 >= 0 && d5 <= d6) [s, q] = [0, 1]; else if (vb <= 0 && d2 >= 0 && d6 <= 0) [s, q] = [0, d2 / (d2 - d6)]; else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { q = (d4 - d3) / (d4 - d3 + d5 - d6); s = 1 - q } else { const den = 1 / (va + vb + vc); s = vb * den; q = vc * den }
      const dist = Math.hypot(ap[0] - ab[0] * s - ac[0] * q, ap[1] - ab[1] * s - ac[1] * q, ap[2] - ab[2] * s - ac[2] * q); if (dist < best) { best = dist; uv = [0, 1].map(i => v[0].uv[i] * (1 - s - q) + v[1].uv[i] * s + v[2].uv[i] * q) } }
    return { dist: best, uv } };
}
const top4 = m => { const e = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4).filter((x, i, a) => x[1] > .06 * a[0][1]), t = e.reduce((s, x) => s + x[1], 0) || 1; return e.map(([b, w]) => [b, w / t]) };
const colourOf = (colors) => c => { const q = c.map(x => Math.min(255, Math.round(x / 12) * 12)).map(x => x.toString(16).padStart(2, '0')).join(''); let i = colors.indexOf(q); if (i < 0) i = colors.push(q) - 1; return i };

/**
 * d: the model of the base undersuit on the default wearer (glTF document). tex(name) -> (u, v) => [r, g, b, a].
 * Returns the file and its triangle count.
 */
export function realHead(d, body, { skeletons, tex, poses }) {
  const c = BODY[body], get = meshes(d, body, skeletons), colors = [], colour = colourOf(colors);
  const [head] = get(/_head$/), eyes = get(/_eyes$/), scalp = nearest(get(/universal_scalp$/)[0]), brow = nearest(get(/brows/, /brows_scalp/)[0]);
  const diff = tex(c.head), hairA = tex('f_hair_03_scalp'), browT = tex(c.brows), eyeT = tex('human_eye_brown_diff');
  // the scalp picture has a parting cut into it: filled where hair is on both sides of it
  const filled = (u, v) => { const at = d => hairA(u + d, v)[3], side = s => Math.max(...[1, 2, 3, 4, 5].map(k => at(s * k * .012))); return Math.max(at(0), Math.min(side(-1), side(1))) };
  // the middle of the skin tone: what counts as "unshaded"
  const L = head.V.filter(v => v.p[2] > c.jaw).map(v => lum(diff(...v.uv))).sort((a, b) => a - b), mid = L[L.length >> 1];
  // the middle colour of the skin; lips and flushed places are drawn most of the way towards it (no made-up look)
  const RGB = head.V.filter(v => v.p[2] > c.jaw).map(v => diff(...v.uv)), medRGB = [0, 1, 2].map(i => RGB.map(x => x[i]).sort((a, b) => a - b)[RGB.length >> 1]);
  for (const v of head.V) { const skin = diff(...v.uv).slice(0, 3); const s = scalp(v.p), b = brow(v.p);
    const hair = s.dist < .02 ? clamp((filled(...s.uv) / 255 - .15) / .7) * clamp((.016 - s.dist) / .008) : 0;
    let bw = 0; if (b.dist < .008) { let n = 0; for (let du = -3; du <= 3; du++) for (let dv = -3; dv <= 3; dv++) n += browT(b.uv[0] + du * .003, b.uv[1] + dv * .003)[0]; bw = clamp(n / 49 / 45) * clamp((.008 - b.dist) / .003) }
    const red = clamp((skin[0] - skin[1] - (medRGB[0] - medRGB[1]) - 8) / 25), plain = mix(skin, medRGB.map(x => x * .9), .7 * red);
    v.rgb = mix(mix(plain, BROW, bw), HAIR, hair);
    v.shade = clamp(Math.min(1, lum(skin) / mid) ** 1.6 * (1 - .8 * bw) * (1 - .62 * hair));
    // a little body for the cropped hair
    if (hair > 0) v.p = v.p.map((x, i) => x + v.n[i] * .0045 * hair);
    v.hair = hair;
  }
  for (const e of eyes) for (const v of e.V) { const r = Math.hypot(v.uv[0] - .5, v.uv[1] - .5); v.rgb = eyeT(...v.uv).slice(0, 3); v.shade = r < .13 ? 0 : r < .27 ? .12 : .72; if (r >= .27) v.rgb = [158, 150, 146] }
  // the export reaches down to the chest: keep what the neck sock can cover, and pull the hidden rim in
  const keep = []; for (let t = 0; t < head.idx.length; t += 3) { const tri = head.idx.slice(t, t + 3); if (tri.every(i => head.V[i].p[2] > c.cut)) keep.push(...tri) }
  const ring = head.V.filter(v => Math.abs(v.p[2] - c.sock) < .008), ax = [0, 1].map(i => (Math.min(...ring.map(v => v.p[i])) + Math.max(...ring.map(v => v.p[i]))) / 2);
  for (const v of head.V) if (v.p[2] < c.sock) { const k = 1 - .14 * clamp((c.sock - v.p[2]) / .04); v.p = [ax[0] + (v.p[0] - ax[0]) * k, ax[1] + (v.p[1] - ax[1]) * k, v.p[2]] }
  // under a helmet the neck stays: higher at the back, where helmets sit higher than the chin
  const nape = p => .085 * clamp((ax[1] + .025 - p[1]) / .05);
  const neck = [], upper = []; for (let t = 0; t < keep.length; t += 3) { const tri = keep.slice(t, t + 3); (tri.every(i => head.V[i].p[2] < c.jaw + nape(head.V[i].p)) ? neck : upper).push(...tri) }
  // eyes go with the head, so that a helmet hides them too
  const solid = { V: [...head.V], idx: [...upper] }; let base = solid.V.length; const eyeIdx = []; for (const e of eyes) { solid.V.push(...e.V); eyeIdx.push(...e.idx.map(i => i + base)); base += e.V.length }
  const groups = [['solid', solid.V, [[solid.idx, 6200], [eyeIdx, 700]]], ['neck', head.V, [[neck, 1600]]]];
  const bones = [], bone = n => { let i = bones.indexOf(n); if (i < 0) i = bones.push(n) - 1; return i };
  const all = groups.flatMap(([, V, l]) => l.flatMap(([idx]) => idx.map(i => V[i].p))), lo = [0, 1, 2].map(k => Math.min(...all.map(p => p[k]))), size = Math.max(...[0, 1, 2].map(k => Math.max(...all.map(p => p[k])) - lo[k]));
  const parts = [], bufs = [], cols = []; let off = 0, tris = 0;
  for (const [kind, V, list] of groups) {
    const pos = Float32Array.from(V.flatMap(v => v.p)), at = Float32Array.from(V.flatMap(v => [...v.n, v.shade, v.rgb[0] / 255, v.rgb[1] / 255, v.rgb[2] / 255])), out = [];
    for (let [idx, want] of list) { idx = Uint32Array.from(idx); if (idx.length > want * 3) [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, at, 7, [.2, .2, .2, .5, .25, .25, .25], null, want * 3, .02, ['Permissive']); out.push(...idx) }
    const idx = Uint32Array.from(out), [remap, n] = MeshoptEncoder.reorderMesh(idx, true, true), S = 20, B = new Uint8Array(n * S), dv = new DataView(B.buffer), col = new Uint8Array(n);
    for (let i = 0; i < remap.length; i++) { const j = remap[i]; if (j === 0xffffffff) continue; const v = V[i]; for (let k = 0; k < 3; k++) { dv.setUint16(j * S + k * 2, Math.round((v.p[k] - lo[k]) / size * 65535), true); dv.setInt8(j * S + 8 + k, Math.round(v.n[k] * 127)) }
      B[j * S + 6] = 0; B[j * S + 7] = 1; B[j * S + 11] = Math.round(v.shade * 255); col[j] = colour(v.rgb); let left = 255; top4(v.b).forEach(([b, w], k, a) => { const q = k === a.length - 1 ? left : Math.min(left, Math.round(w * 255)); left -= q; B[j * S + 12 + k] = bone(b); B[j * S + 16 + k] = q }) }
    const vb = MeshoptEncoder.encodeVertexBuffer(B, n, S), ib = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idx.buffer, idx.byteOffset, idx.byteLength), idx.length, 4);
    parts.push({ kind, n, i: idx.length, vb: [off, vb.length], ib: [off + vb.length, ib.length] }); off += vb.length + ib.length; bufs.push(vb, ib); cols.push(col); tris += idx.length / 3 }
  parts.forEach((p, i) => { p.col = [off, cols[i].length]; off += cols[i].length; bufs.push(cols[i]) });
  const h = Buffer.from(JSON.stringify({ v: 2, stride: 20, bones, lo: lo.map(x => +x.toFixed(5)), size: +size.toFixed(5), parts, colors, poses })), pad = Buffer.alloc((4 - h.length % 4) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(h.length + pad.length); const data = Buffer.concat([len, h, pad, ...bufs]);
  return { data, tris };
}
