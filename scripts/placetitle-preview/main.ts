/** Preview of the place titles over drawn scenes. `at(ms)` sets everything to one moment, so films come out even. */
import './inter.css';
import '../../shared/themes/fonts.css';
import { THEME_LIST } from '../../shared/themes/list';
import { themeById } from '../../shared/themes';
import type { PlaceTitle } from '../../shared/place-title';
import { showPlaceTitle } from '../../src/place-title/place-title';
import { LOOKS } from '../../src/place-title/looks';

type LookId = 'title' | 'caption' | 'jump' | 'movie';
type Scene = 'snow' | 'sky' | 'space' | 'cockpit';
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const canvas = (id: string) => { const c = document.getElementById(id) as HTMLCanvasElement; c.width = innerWidth; c.height = innerHeight; return c.getContext('2d')!; };
const START = 700; // the scene alone before the title
const EXIT = 900; // end of the jump

function ridge(g: CanvasRenderingContext2D, y: number, tall: number, step: number, fill: string) {
  const { width: w, height: h } = g.canvas;
  g.beginPath(); g.moveTo(-20, h);
  let v = 0;
  for (let x = -20; x <= w + step; x += step) { v += (rnd() - 0.5) * 0.7; v *= 0.9; g.lineTo(x, y - tall * (0.5 + v)); }
  g.lineTo(w + 40, h); g.fillStyle = fill; g.fill();
}
function snow(g: CanvasRenderingContext2D) {
  const { width: w, height: h } = g.canvas; seed = 77;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#9fb9d2'); sky.addColorStop(0.6, '#dfe8ef'); sky.addColorStop(1, '#f7f3ec');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const sun = g.createRadialGradient(w * 0.72, h * 0.42, 0, w * 0.72, h * 0.42, h * 0.6);
  sun.addColorStop(0, 'rgba(255,252,240,.95)'); sun.addColorStop(1, 'rgba(255,252,240,0)'); g.fillStyle = sun; g.fillRect(0, 0, w, h);
  ridge(g, h * 0.56, h * 0.22, w / 60, '#c3d2df'); ridge(g, h * 0.62, h * 0.16, w / 80, '#aabccc');
  g.fillStyle = '#8296a8';
  for (let i = 0; i < 26; i++) { const x = w * (0.28 + 0.4 * rnd()); const t = h * (0.05 + 0.13 * rnd()); g.fillRect(x, h * 0.66 - t, h * (0.008 + 0.018 * rnd()), t); }
  const ground = g.createLinearGradient(0, h * 0.62, 0, h); ground.addColorStop(0, '#dfe7ee'); ground.addColorStop(1, '#f8fafb');
  ridge(g, h * 0.68, h * 0.04, w / 14, '#e4ebf1'); g.fillStyle = ground; g.fillRect(0, h * 0.72, w, h);
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(150,172,192,${0.05 + 0.1 * rnd()})`; const y = h * (0.72 + 0.28 * rnd()); g.beginPath(); g.ellipse(w * rnd(), y, h * 0.2 * rnd() + 10, 2 + (y / h - 0.7) * 24, 0, 0, 7); g.fill(); }
}
function sky(g: CanvasRenderingContext2D) {
  const { width: w, height: h } = g.canvas; seed = 21;
  const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, '#5fa3e6'); s.addColorStop(1, '#d9ecfb'); g.fillStyle = s; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { const x = w * rnd(); const y = h * (0.15 + 0.8 * rnd()); const r = h * (0.05 + 0.13 * rnd()); const c = g.createRadialGradient(x, y, 0, x, y, r); c.addColorStop(0, 'rgba(255,255,255,.34)'); c.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = c; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
}
function space(g: CanvasRenderingContext2D, k = 1, streak = 0) {
  const { width: w, height: h } = g.canvas; seed = 5;
  g.fillStyle = '#04060b'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const x = (rnd() - 0.5) * w; const y = (rnd() - 0.5) * h; const s = rnd() ** 4;
    if (Math.abs(x) < w * 0.16 && Math.abs(y / h + 0.1) < 0.04) continue; // a star beside the small line reads as a full stop
    g.strokeStyle = g.fillStyle = `rgba(${200 + 55 * rnd()},${215 + 30 * rnd()},255,${0.25 + 0.75 * s})`;
    if (streak > 0.01) { g.lineWidth = 0.6 + s * 1.6; g.beginPath(); g.moveTo(w / 2 + x, h / 2 + y); g.lineTo(w / 2 + x * (1 + streak), h / 2 + y * (1 + streak)); g.stroke(); }
    else { g.beginPath(); g.arc(w / 2 + x, h / 2 + y, 0.5 + s * 1.3, 0, 7); g.fill(); }
  }
  const r = h * 0.95 * k; const cx = w * 0.5; const cy = h * (0.52 + 0.98 * k);
  const air = g.createRadialGradient(cx, cy, r * 0.97, cx, cy, r * 1.09); air.addColorStop(0, 'rgba(255,190,140,.75)'); air.addColorStop(0.3, 'rgba(230,140,110,.25)'); air.addColorStop(1, 'rgba(200,120,100,0)');
  g.fillStyle = air; g.beginPath(); g.arc(cx, cy, r * 1.09, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
  for (let i = 0; i < 60; i++) { const y = cy - r + (i / 60) * r * 1.2; g.fillStyle = `hsl(${18 + 14 * rnd()},${38 + 20 * rnd()}%,${46 + 22 * rnd()}%)`; g.beginPath(); g.ellipse(cx, y + r, r * 1.5, r, 0, 0, 7); g.fill(); }
  const night = g.createLinearGradient(cx - r, 0, cx + r, 0); night.addColorStop(0.2, 'rgba(4,6,11,.94)'); night.addColorStop(0.62, 'rgba(4,6,11,.1)'); g.fillStyle = night; g.fillRect(cx - r, cy - r, 2 * r, 2 * r); g.restore();
}
function cockpit(g: CanvasRenderingContext2D) {
  const { width: w, height: h } = g.canvas; const m = w / 2; const poly = (p: number[][], fill: string) => { g.beginPath(); for (const s of [1, -1]) { p.forEach(([x, y], i) => (i ? g.lineTo(m + s * x * h, y * h) : g.moveTo(m + s * x * h, y * h))); g.closePath(); } g.fillStyle = fill; g.fill(); };
  const side = m / h + 0.1;
  poly([[side, -0.1], [0.62, -0.1], [0.78, 0.72], [side, 0.9]].map(([x, y], i) => (i === 1 ? [0.7, y] : i === 2 ? [0.62, 0.74] : [x, y])).slice(1, 3).concat([[0.655, 0.74], [0.735, -0.1]]), '#11151b');
  g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.86); g.lineTo(m - 0.62 * h, h * 0.74); g.lineTo(m + 0.62 * h, h * 0.74); g.lineTo(w, h * 0.86); g.lineTo(w, h); g.fillStyle = '#0c0f14'; g.fill();
  g.strokeStyle = '#2a323d'; g.lineWidth = 2; g.stroke();
  for (const x of [-0.5, -0.17, 0.17, 0.5]) { const X = m + x * h; g.fillStyle = '#08171c'; g.strokeStyle = '#24505a'; g.beginPath(); g.rect(X - 0.13 * h, h * 0.79, 0.26 * h, 0.17 * h); g.fill(); g.stroke(); g.fillStyle = '#3d8a94'; for (let i = 0; i < 5; i++) g.fillRect(X - 0.11 * h, h * (0.812 + i * 0.026), h * (0.05 + 0.14 * rnd()), h * 0.006); }
}
/** Stand-ins for what the title has to keep clear of: compass with route box, party overlay, the game's own middle. */
function hud(g: CanvasRenderingContext2D, party: number) {
  const { width: w, height: h } = g.canvas; const z = Math.min(1.5, Math.max(1, 1 + (h / 1080 - 1) * 0.6)) * (h < 1000 ? h / 1080 : 1);
  const font = (px: number, b = 600) => (g.font = `${b} ${px * z}px Inter, sans-serif`); const m = w / 2;
  g.fillStyle = 'rgba(11,11,14,.88)'; g.fillRect(m - 260 * z, 6, 520 * z, 122 * z); g.fillStyle = '#8484fc'; g.fillRect(m - 260 * z, 6, 520 * z, 2);
  g.textAlign = 'center'; g.fillStyle = '#ececf1'; font(12, 700); ['300', 'NW', '330', 'N', '30', 'NE', '60'].forEach((t, i) => g.fillText(t, m + (i - 3) * 78 * z, 6 + 22 * z));
  g.textAlign = 'left'; font(16); g.fillText('Compass and route box', m - 194 * z, 6 + 88 * z); g.fillStyle = '#b4b4c0'; font(11.5, 400); g.fillText('stand-in, keeps its place', m - 194 * z, 6 + 106 * z);
  g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; g.beginPath(); g.arc(m, h / 2, 3 * z, 0, 7); g.stroke();
  for (let i = 0; i < party; i++) { const y = h * 0.18 + i * 92 * z; const x = w - 316 * z; g.fillStyle = 'rgba(11,11,14,.82)'; g.fillRect(x, y, 300 * z, 84 * z); g.fillStyle = '#ececf1'; font(13); g.fillText(['Wren', 'Osric', 'Tamsin', 'Marlow', 'Kestrel', 'Isolde', 'Bram', 'Petra'][i % 8], x + 12 * z, y + 24 * z); g.fillStyle = '#8484fc'; g.fillRect(x + 12 * z, y + 40 * z, 200 * z, 5 * z); g.fillStyle = '#d8d8e2'; g.fillRect(x + 12 * z, y + 54 * z, 240 * z, 5 * z); }
}

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
declare global { interface Window { setup(o: { p: PlaceTitle; theme: string; scene: Scene; party?: number; bare?: boolean; calm?: boolean }): Promise<void>; at(ms: number): void; total: number } }
window.total = START + 3800 + 300;
window.setup = async (o) => {
  const host = document.getElementById('host')!; host.replaceChildren();
  const g = canvas('bg'); const jump = o.p.look === 'jump';
  const draw = (ms: number) => {
    const inJump = jump ? 1 - smooth((ms - EXIT + 500) / 500) : 0;
    if (o.scene === 'snow') snow(g); else if (o.scene === 'sky') sky(g); else space(g, jump ? 0.15 + 0.85 * smooth((ms - EXIT + 450) / 900) : 1, inJump * 1.6);
    if (inJump > 0.01) { const { width: w, height: h } = g.canvas; const l = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h * 0.7); l.addColorStop(0, `rgba(150,200,255,${0.75 * inJump})`); l.addColorStop(0.25, `rgba(70,120,255,${0.3 * inJump})`); l.addColorStop(1, 'rgba(40,60,200,0)'); g.fillStyle = l; g.fillRect(0, 0, w, h); }
    if (o.scene === 'cockpit') { seed = 9; cockpit(g); }
  };
  const party = o.party ?? 3; if (!o.bare) hud(canvas('hud'), party); else canvas('hud');
  const face = themeById(o.theme).face; void face;
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => null)));
  const z = Math.min(1.5, Math.max(1, 1 + (innerHeight / 1080 - 1) * 0.6)) * (innerHeight < 1000 ? innerHeight / 1080 : 1);
  const low = innerHeight * 0.18 + party * 92 * z;
// frames take longer to photograph than the title lasts: its own end must not come by the real clock
  const real = window.setTimeout;
  window.setTimeout = (() => 0) as unknown as typeof setTimeout;
  showPlaceTitle(host, o.p, o.p.look as LookId, themeById(o.theme), { calm: o.calm, keepRight: !o.bare && low > innerHeight * 0.6 ? 316 * z : 0 });
  window.setTimeout = real;
  const moves = document.getAnimations(); moves.forEach((a) => a.pause());
  const from = jump ? EXIT - 250 : START; let drawn = -1;
  window.at = (ms) => { if (drawn < 0 || (jump && ms < 1900)) draw((drawn = ms)); moves.forEach((a) => (a.currentTime = Math.max(0, ms - from))); host.style.visibility = ms < from ? 'hidden' : ''; };
};

/** Real time, for check.cjs. */
Object.assign(window, { LOOKS, themeById, THEME_IDS: THEME_LIST.map((t) => t.id) });
