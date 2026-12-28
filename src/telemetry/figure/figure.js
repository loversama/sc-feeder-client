/**
 * Draws the dressed figure from the gear models (shared/telemetry/gear-set.ts). Renders only when something
 * changes: no loop while idle. Plain JavaScript for the typed arrays and shaders; types in figure.d.ts.
 */
import * as THREE from 'three';
// not three's own copy of the decoder: that one is too old for these files (vertex format 1)
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { STAND_IN } from '../../../shared/telemetry/gear-set';
import { figureColours } from '../../../shared/themes/figure';
const mat = (m) => new THREE.Matrix4().fromArray(m),
  inv = (m) => mat(m).invert(),
  SLOT = ['attach_offset_SIDE_01'];
// log port -> [key on the page, skeleton port, item locators]. Worn pieces need no port.
export const PORT = {
  Armor_Helmet: ['helmet'],
  Armor_Undersuit: ['undersuit'],
  Armor_Torso: ['core'],
  Armor_Arms: ['arms'],
  Armor_Legs: ['legs'],
  backpack: ['backpack', 'backpack_attach_1_override', ['backpack_attach_1_loc']],
  wep_stocked_2: ['gun2', 'wep_stocked_attach_2_override', SLOT],
  wep_stocked_3: ['gun3', 'wep_stocked_attach_3_override', SLOT],
  wep_sidearm: ['sidearm', 'wep_sidearm_attach_override', SLOT],
  utility_attach_1: ['tool', 'utility_attach_1_override', SLOT],
  medPen_attach_1: ['pen1', 'medPen_attach_1_override', SLOT],
  medPen_attach_2: ['pen2', 'medPen_attach_2_override', SLOT],
  oxyPen_attach_1: ['pen3', 'oxyPen_attach_1_override', SLOT],
  oxyPen_attach_2: ['pen4', 'oxyPen_attach_2_override', SLOT],
  helmethook_attach: ['hook', 'helmethook_attach_override', []],
  hand: ['gun4', 'RightWeaponBone', []],
};
export const ZONES = { head: 1, torso: 2, leftArm: 3, rightArm: 4, leftLeg: 5, rightLeg: 6 },
  // the shield colours (gear-format.ts TIER_COLOURS); 2 is its mix written out, the shader takes no color-mix()
  TIER = { 3: '#fbbf24', 2: '#fb965c', 1: '#f87171' };
const VS = `attribute vec3 paint; attribute float tone; attribute float zone; attribute float shade; varying vec3 vP; varying float vT; varying float vA; varying vec4 vZ; varying vec3 n; varying vec3 v; uniform vec4 zones[7];
void main(){ vP=paint; vT=tone; vA=shade; vZ=zones[int(zone+.5)]; n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); v=-p.xyz; gl_Position=projectionMatrix*p; }`;
const FS = `uniform vec3 tint; uniform int kind; uniform float real; uniform float lit; uniform float glow; uniform vec3 spc; uniform vec3 glass; uniform vec3 hand; uniform float clean; varying vec3 vP; varying float vT; varying float vA; varying vec4 vZ; varying vec3 n; varying vec3 v;
void main(){ vec3 N=normalize(n); if(!gl_FrontFacing) N=-N; vec3 V=normalize(v); vec3 K=normalize(vec3(-.5,.7,.62));
 float d=dot(N,K), key=smoothstep(-.35,1.,d), sky=.5+.5*N.y, rim=pow(1.-max(dot(N,V),0.),2.6), spec=pow(max(dot(reflect(-V,N),K),0.),18.), ao=mix(.42,1.,vA);
 vec3 h=tint*vT*ao*(.2+.72*key+.16*sky)+tint*rim*.24+spc*spec*.14*vT;
 vec3 B=max(vP,vec3(.085,.088,.1)); B*=min(1.,(.42+.28*dot(B,vec3(.3,.59,.11)))/max(dot(B,vec3(.3,.59,.11)),.001)); vec3 r=(B*ao*(.36+.95*key+.22*sky))+(B+.06)*spec*.4+vec3(.5,.5,.62)*rim*.2;
 if(kind==1){ h=glass+tint*(rim*.42+spec*.55+.07*key); r=vec3(.03,.032,.04)+vec3(.6,.65,.75)*(rim*.3+spec*.6); }
 if(kind==2){ h=mix(tint,vec3(1.),.35)*(.72+.28*key); r=mix(vP,vec3(1.),.25)*(.8+.3*key); }
 vec3 c=mix(h,r,real); float l=dot(c,vec3(.3,.59,.11)); vec3 H=mix(hand,vec3(.52,.52,.99),real); c=mix(c,H*(.35+1.5*l)+(H+vec3(0.,0.,.01))*rim*.5,lit*.78);

 // in a theme the figure's own colour is taken out under an injury first, so that red stays red on green as on any
 c=mix(c,vec3(l),step(.01,vZ.a)*clean*(1.-real));
 c=mix(c,vZ.rgb*(.2+1.1*l),vZ.a*mix(.6,.82,real))+vZ.rgb*rim*vZ.a*.45;
 // a gun by itself: its dark parts lifted, with a light round its edge, so that a black one still reads on the dark
 // panel. The lift dies away towards a full colour, so that white keeps its shape and gold and blue stay themselves
 float m=max(1.-max(c.r,max(c.g,c.b)),0.); c=c*(1.+.9*glow*m*m)+glow*(vec3(.07,.07,.1)+vec3(.55,.55,.85)*rim*.6); gl_FragColor=vec4(c,1.); }`;
// what is worn (log port -> { cls, hand }) -> what to draw. model(cls) gives the class with a shape, or nothing
export function outfit(state, man, model, grip = true) {
  const list = [];
  let pose = 'stand';
  for (const [port, { cls, hand }] of state) {
    const id = model(cls);
    if (!id || !PORT[port]) continue;
    const [key, p, loc] = PORT[port],
      hold = hand && grip && { gun: 'rifle', sidearm: 'pistol' }[man.items[id].slot];
    if (hold) pose = hold;
    list.push(hold ? { key, id, port: 'RightWeaponBone', loc: [], lit: true } : { key, id, port: p, loc, lit: hand });
  }
  if (!list.some((e) => e.key === 'undersuit')) list.push({ key: 'undersuit', id: 'cds_undersuit_01_02_02', tint: '#4b4970' });
  return { list, pose };
}
// the app's own kit reader (shared/telemetry/kit.ts) -> state for outfit(). Left behind at death = not drawn
const AT = {
  core: 'Armor_Torso',
  arms: 'Armor_Arms',
  legs: 'Armor_Legs',
  undersuit: 'Armor_Undersuit',
  backpack: 'backpack',
  primary1: 'wep_stocked_2',
  primary2: 'wep_stocked_3',
  sidearm: 'wep_sidearm',
  gadget: 'utility_attach_1',
};
export function fromKit(kit) {
  const st = new Map(),
    g = kit.slots,
    ok = (i) => i && !i.lost;
  for (const [k, p] of Object.entries(AT)) if (ok(g[k])) st.set(p, { cls: g[k].cls });
  if (ok(g.helmet) && kit.helmetAt !== 'hand') st.set(kit.helmetAt === 'belt' ? 'helmethook_attach' : 'Armor_Helmet', { cls: g.helmet.cls });
  if (ok(g.hand)) {
    const p = AT[kit.handFrom] || (/pistol|medgun/.test(g.hand.cls) ? 'wep_sidearm' : 'wep_stocked_2');
    st.set(['wep_stocked_2', 'wep_stocked_3', 'wep_sidearm'].find((x) => x === p && !st.has(x)) || 'hand', { cls: g.hand.cls, hand: true });
  }
  return st;
}
// three-quarter view of the right front: chest, both legs, and the pistol on the right thigh
export const YAW = Math.PI + 0.68;
// standing, the right arm is held a little further out, so that the hand does not hide the pistol
const SPREAD = 0.28;
const ARM = /^Right(Arm|ForeArm|Hand|Finger|InHand|Thumb|Delt)/;
/** The right arm turned up and out about its shoulder, which is the point its own bone turns about. */
export function spread(bones, ports, angle = SPREAD) {
  const [c0x, , c0z, , , , c2x, , c2z, tx, , tz] = bones.RightArm;
  // the fixed point: (1 - R) J = t, in the x/z plane
  const a = 1 - c0x,
    b = -c2x,
    c = -c0z,
    d = 1 - c2z,
    det = a * d - b * c;
  if (Math.abs(det) < 1e-6) return { bones, ports };
  const jx = (tx * d - b * tz) / det,
    jz = (a * tz - c * tx) / det,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  // one column of a matrix; a place turns about the shoulder, a direction just turns
  const turn = (m, at, ox, oz) => {
    const x = m[at] - ox,
      z = m[at + 2] - oz;
    m[at] = ox + x * cos - z * sin;
    m[at + 2] = oz + x * sin + z * cos;
  };
  const out = { ...bones };
  for (const name of Object.keys(bones)) {
    if (!ARM.test(name)) continue;
    const m = [...bones[name]];
    for (const at of [0, 3, 6]) turn(m, at, 0, 0);
    turn(m, 9, jx, jz);
    out[name] = m;
  }
  const hand = ports.RightWeaponBone && [...ports.RightWeaponBone];
  if (hand) {
    for (const at of [0, 4, 8]) turn(hand, at, 0, 0);
    turn(hand, 12, jx, jz);
  }
  return { bones: out, ports: hand ? { ...ports, RightWeaponBone: hand } : ports };
}
// how long a warm theme's figure takes to go grey when a part is hurt, and to get its colour back
const FADE_MS = 400;
// each part's colour in the theme on the page, set into the objects given (or new ones)
function dyed(into = {}, hurt = false, id = globalThis.document?.documentElement?.dataset.theme ?? '') {
  const colours = figureColours(id, hurt);
  // Default is left as it has always been
  (into.clean ||= { value: 0 }).value = colours === figureColours('') ? 0 : 1;
  for (const [part, c] of Object.entries(colours))
    (into[part] ||= { value: new THREE.Color() }).value.setRGB(...c, THREE.LinearSRGBColorSpace);
  return into;
}
export class Figure {
  constructor(canvas, man, { ratio = Math.min(devicePixelRatio, 2), read, live = true } = {}) {
    this.live = live;
    this.man = man;
    this.read = read;
    this.files = new Map();
    this.geo = new Map();
    this.shown = new Map();
    this.canvas = canvas;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.setPixelRatio(ratio);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(18, 1, 0.5, 20);
    this.turn = new THREE.Group();
    this.up = new THREE.Group();
    this.up.rotation.x = -Math.PI / 2;
    this.turn.add(this.up);
    this.scene.add(this.turn);
    this.yaw = YAW;
    this.frames = 0;
    this.size = [1, 1];
    this.real = { value: 0 };
    // the theme's colours, one object for each part, which every drawn piece of that part looks at
    this.recolour();
    this.zones = { value: Array.from({ length: 7 }, () => new THREE.Vector4(0, 0, 0, 0)) };
    this.none = { value: Array.from({ length: 7 }, () => new THREE.Vector4(0, 0, 0, 0)) };
  }
  injuries(list) {
    this.zones.value.forEach((v) => v.set(0, 0, 0, 0));
    for (const { zone, tier } of list) {
      const c = new THREE.Color().setStyle(TIER[tier], THREE.LinearSRGBColorSpace);
      this.zones.value[ZONES[zone]].set(c.r, c.g, c.b, 1);
    }
    if (list.length > 0 !== !!this.hurt) {
      this.hurt = list.length > 0;
      this.fade();
    }
    this.draw();
  }
  // the theme on the page has changed (or is read for the first time): only colours, nothing is built again
  // `theme`: for a still picture, the one it was asked for, which the page may have left by the time it is drawn
  recolour(theme = this.theme) {
    this.theme = theme;
    cancelAnimationFrame(this.fading);
    this.col = dyed(this.col, this.hurt, theme);
    if (this.ready) this.draw();
  }
  // injured or healed: the same colours, reached over a short while (at once for a still picture, a figure not shown
  // yet, or somebody who asked for less movement)
  fade() {
    cancelAnimationFrame(this.fading);
    if (!this.col) return;
    if (!this.live || !this.ready || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return this.recolour();
    const to = dyed({}, this.hurt, this.theme),
      from = Object.fromEntries(Object.entries(this.col).map(([part, u]) => [part, u.value.isColor ? u.value.clone() : u.value]));
    let start;
    const step = (now) => {
      const k = Math.min(1, (now - (start ??= now)) / FADE_MS);
      for (const [part, u] of Object.entries(this.col)) if (u.value.isColor) u.value.copy(from[part]).lerp(to[part].value, k);
      this.draw();
      if (k < 1) this.fading = requestAnimationFrame(step);
    };
    this.fading = requestAnimationFrame(step);
  }
  look(real) {
    this.real.value = real ? 1 : 0;
    this.draw();
  }
  file(name) {
    if (!this.files.has(name))
      this.files.set(
        name,
        // a kept copy that cannot be decoded is fetched once more
        this.decode(name)
          .catch(() => this.decode(name, true))
          .catch((e) => {
            this.files.delete(name);
            throw e;
          }),
      );
    return this.files.get(name);
  }
  async decode(name, again) {
    await MeshoptDecoder.ready;
    const got = await this.read(name, again);
    if (!got) throw new Error(`no model file ${name}`);
    const b = new Uint8Array(got),
      hl = new DataView(b.buffer, b.byteOffset).getUint32(0, true),
      h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + hl))),
      d = b.subarray(4 + hl);
    h.geo = h.parts.map((p) => {
      const S = h.stride,
        V = new Uint8Array(p.n * S),
        I = new Uint32Array(p.i);
      MeshoptDecoder.decodeVertexBuffer(V, p.n, S, d.subarray(p.vb[0], p.vb[0] + p.vb[1]));
      MeshoptDecoder.decodeIndexBuffer(new Uint8Array(I.buffer), p.i, 4, d.subarray(p.ib[0], p.ib[0] + p.ib[1]));
      const u = new Uint16Array(V.buffer),
        s = new Int8Array(V.buffer),
        P = new Float32Array(p.n * 3),
        N = new Int8Array(p.n * 3),
        Z = new Uint8Array(p.n),
        A = new Uint8Array(p.n),
        C = new Uint8Array(p.n);
      for (let i = 0; i < p.n; i++) {
        for (let c = 0; c < 3; c++) {
          P[i * 3 + c] = h.lo[c] + (u[(i * S) / 2 + c] / 65535) * h.size;
          N[i * 3 + c] = s[i * S + 8 + c];
        }
        C[i] = V[i * S + 6];
        Z[i] = V[i * S + 7];
        A[i] = V[i * S + 11];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
      g.setAttribute('zone', new THREE.BufferAttribute(Z, 1));
      g.setAttribute('shade', new THREE.BufferAttribute(A, 1, true));
      g.setIndex(new THREE.BufferAttribute(p.n < 65536 ? Uint16Array.from(I) : I, 1));
      g.computeBoundingBox();
      return { kind: p.kind, g, C, V: S > 12 && V, K: p.col && h.colors && d.subarray(p.col[0], p.col[0] + p.col[1]) };
    });
    return h;
  }
  // rest pose -> pose: done once per piece and pose, so the card only ever draws plain triangles
  pose(h, part, name, bones) {
    const P = part.g.attributes.position.array,
      N = part.g.attributes.normal.array,
      n = P.length / 3,
      S = h.stride,
      V = part.V,
      p = new Float32Array(n * 3),
      q = new Int8Array(n * 3),
      B = h.bones.map((b) => bones[b] || bones.Hips),
      m = new Float64Array(12);
    for (let i = 0; i < n; i++) {
      m.fill(0);
      for (let k = 0; k < 4; k++) {
        const w = V[i * S + 16 + k] / 255;
        if (w) {
          const b = B[V[i * S + 12 + k]];
          for (let e = 0; e < 12; e++) m[e] += w * b[e];
        }
      }
      const x = P[i * 3],
        y = P[i * 3 + 1],
        z = P[i * 3 + 2],
        a = N[i * 3],
        b = N[i * 3 + 1],
        c = N[i * 3 + 2];
      let l = 0;
      const t = [0, 0, 0];
      for (let r = 0; r < 3; r++) {
        p[i * 3 + r] = m[r] * x + m[3 + r] * y + m[6 + r] * z + m[9 + r];
        t[r] = m[r] * a + m[3 + r] * b + m[6 + r] * c;
        l += t[r] ** 2;
      }
      l = Math.sqrt(l) || 1;
      for (let r = 0; r < 3; r++) q[i * 3 + r] = Math.round((t[r] / l) * 127);
    }
    return { position: new THREE.BufferAttribute(p, 3), normal: new THREE.BufferAttribute(q, 3, true) };
  }
  async load(entry, paint, key, pose, bones) {
    const h = await this.file(entry.file),
      k = key + entry.file + (h.stride > 12 ? pose : '');
    if (!this.geo.has(k)) {
      // the paint's own pattern is only hinted at: a colour is kept per vertex, so strong tones gave jagged light patches
      const rgb = paint.map((x) => [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16))),
        lum = rgb.map((c) => (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255),
        used = new Set(h.geo.filter((p) => p.kind === 'solid').flatMap((p) => [...new Set(p.C)])),
        L = [...used].map((i) => lum[i]),
        lo = Math.min(...L),
        hi = Math.max(...L),
        tone = lum.map((l) => (hi - lo < 0.04 ? 242 : Math.round(230 + 25 * Math.sqrt(Math.min(1, Math.max(0, (l - lo) / (hi - lo)))))));
      this.geo.set(
        k,
        h.geo.map((part) => {
          const { kind, g, C, K } = part,
            posed = part.V ? this.pose(h, part, pose, bones) : {};
          const q = new THREE.BufferGeometry();
          for (const n in g.attributes) q.setAttribute(n, posed[n] || g.attributes[n]);
          q.setIndex(g.index);
          q.computeBoundingBox();
          const P = new Uint8Array(C.length * 3),
            T = new Uint8Array(C.length);
          C.forEach((c, i) => {
            P.set(K ? [0, 2, 4].map((j) => parseInt(h.colors[K[i]].slice(j, j + 2), 16)) : rgb[c] || [90, 90, 90], i * 3);
            T[i] = tone[c] ?? 200;
          });
          q.setAttribute('paint', new THREE.BufferAttribute(P, 3, true));
          q.setAttribute('tone', new THREE.BufferAttribute(T, 1, true));
          return { kind, g: q };
        }),
      );
    }
    return { h, parts: this.geo.get(k) };
  }
  pick(id, body) {
    const f = this.man.items[id]?.files;
    return f && (f[body] || f.s || f[body === 'f' ? 'm' : 'f']);
  }
  // where a carried item sits: the port on the backpack or body, times the inverse of the item's own mount point on the side that touches
  place(port, locs, h, pack, ports) {
    let P = pack?.h.loc?.[port] ? pack.M.clone().multiply(mat(pack.h.loc[port])) : ports[port] && mat(ports[port]);
    if (!P) return null;
    if (port === 'helmethook_attach_override') {
      const o = new THREE.Vector3().setFromMatrixPosition(P),
        d = new THREE.Vector3(o.x, o.y, 0).normalize(),
        b = new THREE.Box3();
      h.geo.forEach((p) => b.union(p.g.boundingBox));
      const c = b.getCenter(new THREE.Vector3());
      return new THREE.Matrix4()
        .makeTranslation(o.x + d.x * 0.13, o.y + d.y * 0.13, o.z - 0.08)
        .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(d.y, d.x) - Math.PI / 2))
        .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    }
    const side = P.elements[12] > 0 ? 'left' : 'right',
      l = locs.map((n) => n.replace('SIDE', side)).find((n) => h.loc?.[n]);
    return l ? P.multiply(inv(h.loc[l])) : P;
  }
  // list: [{key, id, port?, loc?, lit?}]; body: m | f
  async show(list, body = 'm', pose = 'stand') {
    this.col ||= dyed({}, this.hurt, this.theme);
    const seq = (this.seq = (this.seq || 0) + 1),
      B = this.man.bodies[body],
      own = this.man.heads?.[body],
      // the real head where there is one and it can be read; else the body's own. One head either way
      H = own ? await this.file(own.file).then(() => own, () => B) : B,
      all = [
        { key: 'head', entry: H, paint: ['3a3843'], tint: '#5d5b80' },
        ...list.map((e) => ({ ...e, entry: this.pick(e.id, body), paint: this.man.items[e.id]?.paint })),
      ].filter((e) => e.entry),
      held = (await this.file(B.file)).poses[pose],
      // the two-handed poses hold a gun: left as they are
      { bones, ports } = pose === 'stand' ? spread(held.bones, held.ports) : held,
      // a piece whose file cannot be had is left out; the rest is still drawn
      got = await Promise.all(all.map((e) => this.load(e.entry, e.paint, e.id || 'head', pose, bones).catch(() => null)));
    if (seq !== this.seq) return;
    for (const g of this.shown.values()) {
      this.up.remove(g);
      g.traverse((o) => o.material?.dispose());
    }
    this.shown.clear();
    let pack = null;
    const order = all
      .map((e, i) => [e, got[i]])
      .filter(([, shape]) => shape)
      .sort((a, b) => (b[0].key === 'backpack') - (a[0].key === 'backpack'));
    for (const [e, { h, parts }] of order) {
      const g = new THREE.Group(),
        carried = e.port && e.key !== 'backpack',
        // a real head (it has colours of its own) is as light as the armour's mid tones, so it reads when small
        part = e.key === 'head' ? (h.colors ? 'face' : 'head') : e.tint ? 'standin' : e.key === 'undersuit' ? 'under' : carried && e.key !== 'hook' ? 'carried' : 'armour';
      for (const p of parts)
        if (!(e.key === 'head' && p.kind === 'solid' && list.some((e) => e.key === 'helmet')))
          g.add(
            new THREE.Mesh(
              p.g,
              new THREE.ShaderMaterial({
                vertexShader: VS,
                fragmentShader: FS,
                side: p.kind === 'glass' ? THREE.FrontSide : THREE.DoubleSide,
                uniforms: {
                  tint: this.col[part],
                  spc: this.col.spec,
                  glass: this.col.glass,
                  hand: this.col.lit,
                  clean: this.col.clean,
                  kind: { value: { glass: 1, light: 2 }[p.kind] || 0 },
                  // our own stand-ins have no colours of their own: violet either way
                  real: e.tint && !h.colors ? { value: 0 } : this.real,
                  lit: { value: e.lit ? 1 : 0 },
                  zones: e.port ? this.none : this.zones,
                },
              }),
            ),
          );
      if (e.port) {
        const M = this.place(e.port, e.loc || [], h, pack, ports);
        if (!M) continue;
        if (e.key === 'backpack') pack = { M, h };
        g.matrixAutoUpdate = false;
        g.matrix.copy(M);
      }
      this.up.add(g);
      this.shown.set(e.key, g);
    }
    this.ready = true;
    this.draw();
  }
  // forget shapes that are not on show, oldest first
  trim(n) {
    const on = new Set();
    this.up.traverse((o) => o.geometry && on.add(o.geometry));
    for (const [k, v] of this.geo) {
      if (this.geo.size <= n) break;
      if (v.some((o) => on.has(o.g))) continue;
      v.forEach((o) => o.g.dispose());
      this.geo.delete(k);
    }
    for (const k of this.files.keys()) {
      if (this.files.size <= n) break;
      this.files.delete(k);
    }
  }
  dispose() {
    cancelAnimationFrame(this.q);
    cancelAnimationFrame(this.fading);
    this.seq = -1;
    for (const g of this.shown.values()) g.traverse((o) => o.material?.dispose());
    for (const v of this.geo.values()) v.forEach((o) => o.g.dispose());
    this.geo.clear();
    this.files.clear();
    this.shown.clear();
    this.r.dispose();
    this.r.forceContextLoss();
  }
  // aside: how far right of the middle the view is taken, of the height; none for picture()
  resize(w, h, wide = 1.5, aside = 0) {
    this.size = [w, h];
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    const need = Math.max(2.02, wide / this.cam.aspect);
    this.cam.position.set(0, 0.97, need / 2 / Math.tan((this.cam.fov * Math.PI) / 360) + 0.3);
    this.cam.lookAt(0, 0.93, 0);
    if (aside) this.cam.setViewOffset(w, h, aside * h, 0, w, h);
    else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
    this.draw();
  }
  render() {
    this.turn.rotation.y = this.yaw;
    this.r.render(this.scene, this.cam);
    this.frames++;
  }
  draw() {
    if (this.live)
      this.q ||= requestAnimationFrame(() => {
        this.q = 0;
        this.render();
        this.onframe?.();
      });
  }
  // one still picture of the current figure (low resources mode, command room)
  async picture(w, h, wide = 1.5, type = 'image/webp', q = 0.85) {
    const s = this.r.getSize(new THREE.Vector2()),
      pr = this.r.getPixelRatio();
    this.r.setPixelRatio(1);
    this.resize(w, h, wide);
    this.render();
    const b = await new Promise((r) => this.canvas.toBlob(r, type, q));
    this.r.setPixelRatio(pr);
    this.resize(s.x, s.y);
    return b;
  }
  // one item by itself, seen from its right side in its own colours: up is up, the muzzle points right.
  // frame(angle) draws it turned about the upright and gives the canvas; done() lets its materials go.
  // worn: { body, yaw } for an armour piece: posed as it stands on that body, and first turned by yaw
  async turntable(entry, paint, w, h, worn) {
    const bones = worn ? (await this.file(worn.body.file)).poses.stand.bones : {},
      yaw = worn?.yaw ?? 0,
      { h: head, parts } = await this.load(entry, paint ?? [], 'side', 'stand', bones),
      g = new THREE.Group(),
      box = new THREE.Box3();
    if (!head) return null;
    for (const p of parts) {
      box.union(p.g.boundingBox);
      g.add(
        new THREE.Mesh(
          p.g,
          new THREE.ShaderMaterial({
            vertexShader: VS,
            fragmentShader: FS,
            side: p.kind === 'glass' ? THREE.FrontSide : THREE.DoubleSide,
            uniforms: {
              tint: { value: new THREE.Color().setStyle('#d5d3f2', THREE.LinearSRGBColorSpace) },
              kind: { value: { glass: 1, light: 2 }[p.kind] || 0 },
              // a picture in the item's own colours: the theme's play no part in it
              spc: this.col.spec,
              glass: this.col.glass,
              hand: this.col.lit,
              clean: this.col.clean,
              real: { value: 1 },
              lit: { value: 0 },
              glow: { value: 1 },
              zones: this.none,
            },
          }),
        ),
      );
    }
    const size = box.getSize(new THREE.Vector3()),
      mid = box.getCenter(new THREE.Vector3()),
      // metres across as it is turned at first
      across = Math.abs(Math.sin(yaw)) * size.x + Math.abs(Math.cos(yaw)) * size.y,
      // metres across and up: the item and a little air; the picture takes its shape, as large as fits w x h
      wide = 1.06 * across,
      high = 1.06 * size.z,
      scale = Math.min(w / wide, h / high),
      cam = new THREE.OrthographicCamera(-wide / 2, wide / 2, high / 2, -high / 2, 0.1, 10),
      about = new THREE.Group();
    w = Math.max(1, Math.round(wide * scale));
    h = Math.max(1, Math.round(high * scale));
    cam.up.set(0, 0, 1);
    cam.position.set(mid.x + 3, mid.y, mid.z);
    cam.lookAt(mid);
    g.position.copy(mid).negate();
    about.position.copy(mid);
    about.add(g);
    return {
      frame: (angle = 0) => {
        about.rotation.z = yaw + angle;
        this.r.setSize(w, h, false);
        this.r.render(about, cam);
        return this.canvas;
      },
      done: () => g.traverse((o) => o.material?.dispose()),
    };
  }
  at(p) {
    this.turn.rotation.y = this.yaw;
    this.scene.updateMatrixWorld(true);
    const v = new THREE.Vector3(...p).applyMatrix4(this.up.matrixWorld).project(this.cam);
    return [((v.x + 1) / 2) * this.size[0], ((1 - v.y) / 2) * this.size[1]];
  }
  // label point of a shown piece, on its own surface
  anchor(key, zone = 0) {
    const g = this.shown.get(key);
    if (!g) return null;
    const fix = { core: [-0.06, 0.16, 1.32] }[key];
    if (fix) return this.at(fix);
    this.turn.rotation.y = this.yaw;
    this.scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g),
      c = b.getCenter(new THREE.Vector3()),
      want = new THREE.Vector3(c.x, c.y, b.max.z);
    if (key === 'backpack' || /^gun/.test(key)) want.y = b.max.y - 0.07;
    if (key === 'backpack') want.x = b.max.x - 0.04;
    if (key === 'arms') want.x = b.max.x - 0.12;
    if (key === 'legs') want.set(b.min.x + 0.1, 0.45, b.max.z);
    if (key === 'undersuit') {
      zone = 3;
      want.set(b.max.x, 0.82, b.max.z);
    }
    if (zone) {
      const h = { 1: 1.72, 2: 1.2, 3: key === 'undersuit' ? 0.82 : 1.12, 4: 1.12, 5: 0.62, 6: 0.62 }[zone];
      want.set(c.x, h, b.max.z);
    }
    let best = null,
      bd = 1e9;
    const v = new THREE.Vector3();
    g.traverse((o) => {
      if (!o.isMesh) return;
      const P = o.geometry.attributes.position,
        st = Math.max(1, (P.count / 700) | 0);
      const Zn = o.geometry.attributes.zone;
      for (let i = 0; i < P.count; i += zone ? 1 : st) {
        if (zone && Zn.getX(i) !== zone) continue;
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        const d = (v.x - want.x) ** 2 + (v.y - want.y) ** 2 + ((v.z - want.z) * 0.35) ** 2;
        if (d < bd) {
          bd = d;
          best = v.clone();
        }
      }
    });
    if (!best) return null;
    best.project(this.cam);
    return [((best.x + 1) / 2) * this.size[0], ((1 - best.y) / 2) * this.size[1]];
  }
  injuryPoint(zone) {
    const z = ZONES[zone];
    for (const k of {
      head: ['helmet', 'head'],
      torso: ['core', 'undersuit'],
      leftArm: ['arms', 'undersuit'],
      rightArm: ['arms', 'undersuit'],
      leftLeg: ['legs', 'undersuit'],
      rightLeg: ['legs', 'undersuit'],
    }[zone]) {
      const a = this.anchor(k, z);
      if (a) return a;
    }
  }
}
// answer of GET /api/gear-models?classes=... (or a publish.json) -> the manifest Figure takes. Ask for 'body', the stand-in undersuit and the worn classes, all lower case
// the app's injuries { armL: { tier, at }, ... } -> what injuries() takes
const LIMB = { head: 'head', torso: 'torso', armL: 'leftArm', armR: 'rightArm', legL: 'leftLeg', legR: 'rightLeg' };
export const fromInjuries = (inj) =>
  Object.entries(inj || {})
    .filter(([k, v]) => LIMB[k] && v)
    .map(([k, v]) => ({ zone: LIMB[k], tier: v.tier }));
