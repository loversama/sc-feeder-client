/**
 * Makes the finished themes, `<id>.css` each: node scripts/themes/build.mjs <out dir> [--embed]
 * A theme's file is complete by itself: variables, base, kit, the maker's own drawing and only the faces it uses. `$acc` in a drawing
 * becomes the theme's colour. The font files go beside it in fonts/, written `url(fonts/<file>.woff2)`; with --embed they are part of the
 * CSS (previews and tests put a theme into a page as text).
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const home = path.resolve(import.meta.dirname, '../../shared/themes');
/** The degree scale round the ring, as lines: a picture inside a stylesheet can't use the page's letters. */
const DIGIT = ['M0 0H2V4H0Z', 'M0 0H1V4M0 4H2', 'M0 0H2V2H0V4H2', 'M0 0H2V4H0M0 2H2', 'M0 0V2H2M2 0V4', 'M2 0H0V2H2V4H0', 'M2 0H0V4H2V2H0', 'M0 0H2L1 4', 'M0 0H2V4H0ZM0 2H2', 'M2 2H0V0H2V4H0'];
const degrees = (c) => {
  let ticks = '', words = '';
  for (let d = 0; d < 360; d += 5) {
    if (d % 90 === 0) continue;
    ticks += `<path d='M100 ${d % 10 ? 0 : -1.2}V-2.6' transform='rotate(${d} 100 100)'/>`;
    if (d % 30 === 0) words += `<g transform='rotate(${d} 100 100) translate(${100 - 4.6} -9.4)'>${String(d).padStart(3, '0').split('').map((n, i) => `<path transform='translate(${i * 3.6})' d='${DIGIT[n]}'/>`).join('')}</g>`;
  }
  return `<svg viewBox='-17 -17 234 234' fill='none' stroke='${c}' stroke-width='.7'>${ticks}<circle cx='100' cy='100' r='102.6' stroke-width='.5'/>${words}</svg>`;
};
/** Kruger's drawing beside the dial, in the dial's own measure: louvres, and a long line that runs into the outer ring. */
const louvres = (c, quiet) => {
  let bars = '';
  for (let x = -26; x > -150; x -= 5) bars += `<path d='M${x} 66V134' />`;
  const half = `<g stroke='${quiet}' stroke-width='2.2'>${bars}</g><path d='M-400 46H-62C-30 46 -8 44 18 18M-400 154H-62C-30 154 -8 156 18 182' stroke='${c}' stroke-width='1.5'/>`;
  return `<svg viewBox='-400 -17 1000 234' width='1000' height='234' fill='none'>${half}<g transform='translate(200 0) scale(-1 1)'>${half}</g></svg>`;
};
/** Kruger's four cases round the shield sides. */
const cases = (c) => {
  const at = (deg, r) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  return `<svg viewBox='-17 -17 234 234' fill='none' stroke='${c}' stroke-width='.8'>${[0, 90, 180, 270].map((m) => `<path d='M${at(m - 34.8, 88)}A88 88 0 0 1 ${at(m + 34.8, 88)}L${at(m + 34.8, 80)}A80 80 0 0 0 ${at(m - 34.8, 80)}Z'/>`).join('')}</svg>`;
};
/** Four brackets on the corners of a box, as background layers: corners(colour, length, thickness). */
const corners = (_, c, len, w) => ['0 0', '100% 0', '0 100%', '100% 100%'].flatMap((at) => [`linear-gradient(${c}, ${c}) ${at} / ${len} ${w} no-repeat`, `linear-gradient(${c}, ${c}) ${at} / ${w} ${len} no-repeat`]).join(', ');
/** Aegis' bracket round one shield side, in the dial's own measure. In alarm the empty side is washed red. */
const side = (mid, c, alarm) => {
  const at = (deg, r) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  const [a, b] = [mid - 41.5, mid + 41.5];
  return `<svg viewBox='-17 -17 234 234' fill='none' stroke='${c}' stroke-width='1.3'>${alarm ? `<path d='M${at(a, 90)}A90 90 0 0 1 ${at(b, 90)}L${at(b, 77)}A77 77 0 0 0 ${at(a, 77)}Z' fill='${c}' fill-opacity='.26' stroke='none'/>` : ''}<path d='M${at(a, 77)}L${at(a, 90)}A90 90 0 0 1 ${at(b, 90)}L${at(b, 77)}'/></svg>`;
};
/** RSI's tray: a closed outline round one shield side. */
const tray = (mid, c, alarm) => {
  const at = (deg, r) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  const [a, b] = [mid - 41.5, mid + 41.5];
  return `<svg viewBox='-17 -17 234 234' fill='${alarm ? c : 'none'}' fill-opacity='.28' stroke='${c}' stroke-width='1.2'><path d='M${at(a, 89)}A89 89 0 0 1 ${at(b, 89)}L${at(b, 79)}A79 79 0 0 0 ${at(a, 79)}Z'/></svg>`;
};
const arcOf = (a, b, r) => {
  const at = (deg) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
  return `M${at(a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${at(b)}`;
};
/** Crusader's rail inside a shield side; where the side is down, a red band takes its place. */
const rim = (mid, c, alarm) => `<svg viewBox='-17 -17 234 234' fill='none' stroke='${c}' stroke-linecap='round'><path d='${arcOf(mid - 36, mid + 36, 77.5)}' stroke-width='1.1' stroke-opacity='.75'/>${alarm ? `<path d='${arcOf(mid - 38, mid + 38, 84)}' stroke-width='6.5' stroke-opacity='.32'/>` : ''}</svg>`;
/** An eight-sided ring in the dial's measure: oct(r) is the outline at distance r, band() a piece of it from angle a to b. */
const onOct = (deg, r) => { const off = ((((deg + 22.5) % 45) + 45) % 45) - 22.5; const q = r / Math.cos((off * Math.PI) / 180); const t = (deg * Math.PI) / 180; return `${(100 + q * Math.sin(t)).toFixed(2)} ${(100 - q * Math.cos(t)).toFixed(2)}`; };
const octStops = (a, b) => [a, ...Array.from({ length: 40 }, (_, i) => -337.5 + i * 45).filter((x) => x > a && x < b), b];
const oct = (r) => `M${octStops(-22.5, 337.5).slice(0, -1).map((x) => onOct(x, r)).join('L')}Z`;
const band = (a, b, inner, outer) => `M${octStops(a, b).map((x) => onOct(x, outer)).join('L')}L${octStops(a, b).reverse().map((x) => onOct(x, inner)).join('L')}Z`;
const wings = (c) => `<svg viewBox='-17 -17 234 234' fill='none' stroke='${c}'><path d='${arcOf(70, 110, 104)}${arcOf(250, 290, 104)}' stroke-width='3.4'/></svg>`;
/** MISC's four notched brackets, one in each gap between two shield sides, with a pointer in the notch. */
const notches = (line, point) => {
  const one = `<path d='${arcOf(-21, -6, 68)}L100 24L${arcOf(6, 21, 68).slice(1)}' stroke='${line}' stroke-width='1.6'/><path d='M100 27.500L104 36L100 33.800L96 36Z' fill='${point}'/>`;
  return `<svg viewBox='-17 -17 234 234' fill='none'>${[45, 135, 225, 315].map((d) => `<g transform='rotate(${d} 100 100)'>${one}</g>`).join('')}</svg>`;
};
/** Mirai's version of them: brighter, with two arrows shooting out of the notch. */
const rush = (line, point) => {
  const one = `<path d='${arcOf(-24, -6, 68)}L100 24L${arcOf(6, 24, 68).slice(1)}' stroke='${line}' stroke-width='2.2'/><path d='M95.500 33L100 28.500L104.500 33' stroke='${point}' stroke-width='1.9'/><path d='M95.500 38.500L100 34L104.500 38.500' stroke='${point}' stroke-width='1.9' stroke-opacity='.55'/>`;
  return `<svg viewBox='-17 -17 234 234' fill='none'>${[45, 135, 225, 315].map((d) => `<g transform='rotate(${d} 100 100)'>${one}</g>`).join('')}</svg>`;
};
/**
 * A shield side at zero has no arc of its own in the page, which would leave a hole in the ring. Every theme draws one there:
 * red when shot down, in the line's grey when switched off. Themes that draw DOWN themselves (`:has(.at0.down)`) get the grey one
 * from their own drawing; Kruger's four cases always stand, and a dial of its own (dials.ts) draws its empty sides itself. The others follow their own ring: its width, its dashes, or empty boxes.
 */
const LOST = { drake: { dash: '10.6 1.97' }, origin: { dash: '2.7 1.8', w: 7.5 }, anvil: { boxes: 5 }, co: { dash: '39.4 2.4', w: 7 }, greycat: { w: 5 } };
const lostSide = (mid, c, { dash, w = 6, boxes = 1 }) => {
  if (dash) return `<svg viewBox='-17 -17 234 234' fill='none'><path d='${arcOf(mid - 42.5, mid + 42.5, 84)}' stroke='${c}' stroke-opacity='.5' stroke-width='${w}' stroke-dasharray='${dash}'/></svg>`;
  const step = 85 / boxes, box = (a, b) => `${arcOf(a, b, 84 + w / 2 - 0.6)}L${arcOf(b, a, 84 - w / 2 + 0.6).slice(1).replace(/ 1 (?=[\d.-]+ [\d.-]+$)/, ' 0 ')}Z`;
  return `<svg viewBox='-17 -17 234 234'><path d='${Array.from({ length: boxes }, (_, i) => box(mid - 42.5 + i * step, mid - 42.5 + (i + 1) * step - (boxes > 1 ? 1.8 : 0))).join('')}' fill='${c}' fill-opacity='.3' stroke='${c}' stroke-width='1.2'/></svg>`;
};
const sides = (rule) => [0, 1, 2, 3].map(rule).join('\n');
const lost = (id, theme, css) => {
  if (id === 'kruger') return css;
  if (css.includes(':has(.at0.down)')) return css.replace(/([^\n{}]*):has\(\.at(\d)\.down\) \{ (--s\d: [^\n]*?;) \}/g, (m, sel, i, body) => `${m}${sel}:has(.at${i}.zero:not(.down)) { ${body.replaceAll('$alarm', '$line').replace(', alarm)', ', line)')} }`);
  const one = (state, c) => sides((i) => `  & .tl .scope:has(.labels.four .at${i}${state}) { --l${i}: svg(\`${lostSide(i * 90, c, LOST[id] ?? {})}\`); }`);
  return `${css}\n:root[data-theme='${id}'] {
  & .tl .scope:has(.labels.four) { isolation: isolate; & > svg:last-of-type { z-index: 1; } &::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: center / 100% 100% no-repeat; background-image: var(--l0, none), var(--l1, none), var(--l2, none), var(--l3, none); } }
${one('.zero', theme.color.line)}
${one('.down', theme.color.alarm)}
}`;
};
/** Aopoa's facets: triangles 36 wide and 31 high, six tones to a set, one tile of 6 x 4 that repeats without a seam. */
export const FACETS = {

  lit: ['#0f3a55', '#154c6a', '#1b5d7f', '#27749b', '#124259', '#3f97bf'],
  // behind words: the lightest stays dark enough for every text colour, alarm red included
  calm: ['#091a23', '#0a202b', '#0b2632', '#0c2b39', '#0a232e', '#0d303f'],
};
/** Which blue: no two that touch are the same, and none comes more often. */
const FACET_MAP = ['423504102032', '154123534040', '104521201352', '451305354213'];
const facets = (set) => {
  let body = '';
  for (let row = 0; row < 4; row++) for (let i = -1; i < 13; i++) {
    const x = i * 18, up = (i + row) % 2 === 0, n = (((i % 12) + 12) % 12);
    const [top, low] = [row * 31, row * 31 + 31];
    body += `<path d='${up ? `M${x} ${low}H${x + 36}L${x + 18} ${top}Z` : `M${x} ${top}H${x + 36}L${x + 18} ${low}Z`}' fill='${FACETS[set][FACET_MAP[row][n]]}'/>`;
  }
  return `<svg viewBox='0 0 216 124' width='216' height='124' stroke='${set === 'lit' ? '#0a2233' : '#06121a'}' stroke-width='.8'>${body}</svg>`;
};
/** Gatac's fitted stone: angular slabs in close violets with dark joints. The joints run on over the edge of the tile, so no seam shows. */
const STONE = { w: 264, h: 176, cols: 4, rows: 4, tones: ['#1d1231', '#191028', '#211539', '#170e25', '#1f1435', '#1a102b', '#20143a', '#180f27'] };
/** how far each corner is pushed off the plain grid, row by row */
const PUSH = [[-9, 7, 14, -8, -4, 11, 10, -6], [12, -9, -13, 6, 9, 10, -7, -11], [-6, 12, 11, -7, -14, -5, 13, 8], [10, 5, -8, -12, 12, 9, -11, 6]];
const stone = () => {
  const { w, h, cols, rows, tones } = STONE;
  const wrap = (n, of) => ((n % of) + of) % of;
  const at = (c, r) => { const p = PUSH[wrap(r, rows)], k = wrap(c, cols) * 2; return `${(c * w) / cols + (wrap(r, 2) ? w / cols / 2 : 0) + p[k]} ${(r * h) / rows + p[k + 1]}`; };
  let body = '';
  for (let r = -1; r <= rows; r++) for (let c = -2; c <= cols; c++) {
    // rows stand half a slab apart, so each slab meets two below it
    const under = wrap(r, 2) ? 1 : 0;
    body += `<path d='M${at(c, r)}L${at(c + 1, r)}L${at(c + under, r + 1)}L${at(c + under - 1, r + 1)}Z' fill='${tones[(wrap(c, cols) * 3 + wrap(r, rows) * 5) % tones.length]}'/>`;
  }
  return `<svg viewBox='0 0 ${w} ${h}' width='${w}' height='${h}' stroke='#0a0612' stroke-width='1.6' stroke-linejoin='round'>${body}</svg>`;
};
/** Drake, Origin and Kruger draw everything themselves. */
const WITHOUT_KIT = ['drake', 'origin', 'kruger'];

/** The descriptions as they are now, also when a dev server asks twice. */
const load = async () => {
  const entry = "export { MAKER_THEMES } from './list'; export { themeVars } from './build'; export { dialOf } from './dials';";
  const js = await build({ stdin: { contents: entry, resolveDir: home, loader: 'ts' }, bundle: true, write: false, format: 'esm', logLevel: 'silent' });
  return import(`data:text/javascript;base64,${Buffer.from(js.outputFiles[0].text).toString('base64')}`);
};

/** Turns the drawings in a stylesheet into pictures in the theme's colours. */
const draw = (css, { id, color }) => css
  .replace(/\boct\(([\d.]+)\)/g, (_, r) => oct(Number(r)))
  .replace(/\bband\((-?[\d.]+), ([\d.]+), ([\d.]+), ([\d.]+)\)/g, (_, ...n) => band(...n.slice(0, 4).map(Number)))
  .replace(/corners\((var\([^)]+\)|[^,()]+), ([^,]+), ([^)]+)\)/g, corners)
  .replace(/rim\((\d+), (\w+)\)/g, (_, mid, k) => `svg(\`${rim(Number(mid), color[k], k === 'alarm')}\`)`)
  .replace(/notches\(\)/g, () => `svg(\`${notches(color.line, color.acc2)}\`)`)
  .replace(/rush\(\)/g, () => `svg(\`${rush(color.acc, color.acc2)}\`)`)
  .replace(/wings\(\)/g, () => `svg(\`${wings(color.line)}\`)`)
  .replace(/tray\((\d+), (\w+)\)/g, (_, mid, k) => `svg(\`${tray(Number(mid), color[k], k === 'alarm')}\`)`)
  .replace(/side\((\d+), (\w+)\)/g, (_, mid, k) => `svg(\`${side(Number(mid), color[k], k === 'alarm')}\`)`)
  .replace(/stone\(\)/g, () => `svg(\`${stone()}\`)`)
  .replace(/facets\((lit|calm)\)/g, (_, set) => `svg(\`${facets(set)}\`)`)
  .replace(/degrees\(\)/g, () => `svg(\`${degrees(color.acc2)}\`)`)
  .replace(/cases\(\)/g, () => `svg(\`${cases(color.acc2)}\`)`)
  .replace(/louvres\(\)/g, () => `svg(\`${louvres(color.acc2, color.line)}\`)`)
  .replace(/svg\(`([\s\S]*?)`\)/g, (_, s) => {
    const body = s.replace(/\$(\w+)/g, (m, k) => { if (!color[k]) throw new Error(`${id}: no colour ${k}`); return color[k]; }).replace(/\s*\n\s*/g, '');
    return `url("data:image/svg+xml,${encodeURIComponent(body.replace('<svg ', "<svg xmlns='http://www.w3.org/2000/svg' ")).replace(/'/g, '%27')}")`;
  });

/** Charts, bars and columns of a maker, in a file of their own. */
const gauges = (id) => (fs.existsSync(path.join(home, 'gauges', `${id}.css`)) ? read(`gauges/${id}.css`) : '');
const read = (f) => fs.readFileSync(path.join(home, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

export async function buildThemes(out, { embed = false } = {}) {
  fs.mkdirSync(path.join(out, embed ? '' : 'fonts'), { recursive: true });
  const { MAKER_THEMES, themeVars, dialOf } = await load();
  const faces = read('fonts.css').match(/@font-face \{[^}]*\}/g);
  const fonts = new Set();
  for (const [theme] of MAKER_THEMES) {
    const { id } = theme;
    const own = read(`makers/${id}.css`);
    const vars = Object.entries(themeVars(theme)).map(([k, v]) => `${k}: ${v};`).join(' ');
    const css = [`:root[data-theme='${id}'] { ${vars} }`, read('base.css').replaceAll('@id', id), WITHOUT_KIT.includes(id) ? '' : read('kit.css').replaceAll('@id', id), draw(dialOf(id) ? own : lost(id, theme, own), theme), draw(gauges(id), theme)].join('\n');
    const used = faces.filter((f) => css.includes(/font-family: ('[^']+')/.exec(f)[1])).map((f) => f.replace(/url\('\.\/fonts\/([^']+)'\)/, (_, file) => {
      if (embed) return `url(data:font/woff2;base64,${fs.readFileSync(path.join(home, 'fonts', file)).toString('base64')})`;
      fonts.add(file);
      return `url(fonts/${file})`;
    }));
    fs.writeFileSync(path.join(out, `${id}.css`), `${used.join('\n')}\n${css}`.replace(/\n\s*\n+/g, '\n'));
  }
  for (const file of fonts) fs.copyFileSync(path.join(home, 'fonts', file), path.join(out, 'fonts', file));
}

if (process.argv[1] === import.meta.filename) await buildThemes(path.resolve(process.argv[2]), { embed: process.argv.includes('--embed') });
