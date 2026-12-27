/**
 * Runs in headless Chrome (page.html): one ship from the side, nose to the right, cropped to what is solid.
 * Grey only (light from above, dark lines where one part stands in front of another); the app adds the colour.
 * The models are Y up with the nose toward -Z, so the camera stands at +X.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const OVER = 4;
const vertexShader = 'varying vec3 p; void main(){ vec4 w = modelMatrix*vec4(position,1.); p = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }';
const shade = `varying vec3 p; uniform vec3 half3;
void main(){
  vec3 n = normalize(cross(dFdx(p),dFdy(p))); if(n.x<0.) n=-n;
  float t = .50 + .34*smoothstep(-.5,.85,n.y) + .12*n.x;
  t *= mix(.72,1.05,smoothstep(-1.,.6,p.y/half3.y));
  gl_FragColor = vec4(vec3(min(t,1.)),1.);
}`;
// 16 bit of nearness in two channels
const near = 'varying vec3 p; uniform vec3 half3; void main(){ float d = clamp(p.x/half3.x*.5+.5,0.,.9999)*255.; gl_FragColor = vec4(floor(d)/255., fract(d), 0., 1.); }';

const gl = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
gl.outputColorSpace = THREE.LinearSRGBColorSpace;
gl.setPixelRatio(1);
gl.setClearColor(0, 0);
const boxOf = (o) => new THREE.Box3().setFromObject(o);
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };

window.side = async ({ model, roll, hullBox, long }) => {
  const root = (await loader.parseAsync(await (await fetch(model)).arrayBuffer(), '')).scene;
  root.updateMatrixWorld(true);
  if (roll) { root.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), (roll * Math.PI) / 180); root.updateMatrixWorld(true); }
  let hull = root;
  if (hullBox) root.traverse((o) => { if (/_body$/.test(o.name)) hull = o; });
  const box = boxOf(hull), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  root.position.sub(c);
  const uniforms = { half3: { value: size.clone().multiplyScalar(0.5) } };
  const mats = [shade, near].map((fragmentShader) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader, fragmentShader, uniforms }));
  const W = long * OVER, H = Math.ceil((W * size.y) / size.z);
  gl.setSize(W, H, false);
  const cam = new THREE.OrthographicCamera(-size.z / 2, size.z / 2, size.y / 2, -size.y / 2, 0.01, size.x * 6);
  cam.position.set(size.x * 3, 0, 0);
  cam.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  scene.add(root);
  const [img, dep] = mats.map((m) => { scene.overrideMaterial = m; gl.render(scene, cam); const [, g] = sheet(W, H); g.drawImage(gl.domElement, 0, 0); return g.getImageData(0, 0, W, H); });
  // dark lines where the nearness jumps (one part in front of another)
  const D = (i) => (dep.data[i * 4 + 3] < 128 ? -1 : dep.data[i * 4] + dep.data[i * 4 + 1] / 255);
  const out = new Uint8ClampedArray(img.data), R = 2, JUMP = 9;
  for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
    const i = y * W + x, d = D(i);
    if (d < 0) continue;
    let far = 0;
    for (const j of [i - R, i + R, i - R * W, i + R * W]) { const e = D(j); if (e >= 0) far = Math.max(far, e - d); }
    if (far > JUMP) { const k = 1 - 0.6 * Math.min(1, (far - JUMP) / 14); for (let q = 0; q < 3; q++) out[i * 4 + q] *= k; }
  }
  const [big, bg] = sheet(W, H);
  bg.putImageData(new ImageData(out, W, H), 0, 0);
  const w = long, h = Math.round(H / OVER);
  const [small, sg] = sheet(w, h);
  sg.imageSmoothingQuality = 'high';
  let from = big;
  for (let f = OVER / 2; f >= 1; f /= 2) { const [half, hg] = sheet(w * f, h * f); hg.imageSmoothingQuality = 'high'; hg.drawImage(from, 0, 0, w * f, h * f); from = half; }
  sg.drawImage(from, 0, 0);
  // crop to what is solid
  const pic = sg.getImageData(0, 0, w, h), a = pic.data, solid = (x, y) => a[(y * w + x) * 4 + 3] > 100;
  // loose specks go (parts of a model that hang in the air): whatever is not joined to a large piece
  const seen = new Int32Array(w * h), sizes = [0];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || a[s * 4 + 3] < 12) continue;
    const id = sizes.length, todo = [s];
    let m = 0;
    seen[s] = id;
    while (todo.length) {
      const i = todo.pop(), x = i % w, y = (i / w) | 0;
      m++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy, j = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[j] && a[j * 4 + 3] >= 12) { seen[j] = id; todo.push(j); } }
    }
    sizes.push(m);
  }
  const large = Math.max(...sizes) * 0.02;
  let dropped = 0;
  for (let i = 0; i < w * h; i++) if (seen[i] && sizes[seen[i]] < large) { a[i * 4 + 3] = 0; dropped++; }
  sg.putImageData(pic, 0, 0);
  let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  // masts and probes under the belly are no place to stand on: the ground is where a real piece of the hull begins
  const row = (y) => { let m = 0; for (let x = x0; x <= x1; x++) if (solid(x, y)) m++; return m; };
  const mast = y1;
  while (y1 > y0 && row(y1) < (x1 - x0) * 0.035) y1--;
  if (mast - y1 < (y1 - y0) * 0.08) y1 = mast;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, [cut, cg] = sheet(cw, ch);
  cg.drawImage(small, -x0, -y0);
  // the underside, 0 = lowest .. 1 = top, at every 5 % of the length: where feet can stand
  const under = Array.from({ length: 21 }, (_, i) => { const x = x0 + Math.min(cw - 1, Math.round((i / 20) * (cw - 1))); for (let y = y1; y >= y0; y--) if (solid(x, y)) return +((y1 - y) / ch).toFixed(2); return 1; });
  root.traverse((o) => o.geometry?.dispose());
  mats.forEach((m) => m.dispose());
  return { dropped, cutBelow: mast - y1, png: cut.toDataURL('image/png'), w: cw, h: ch, filled: +(n / (cw * ch)).toFixed(2), under, dim: [size.z, size.x, size.y].map((v) => +v.toFixed(1)) };
};
window.ready = true;
