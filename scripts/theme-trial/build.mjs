/** node scripts/theme-trial/build.mjs <out dir>: one css file per trial theme. `$acc` in a drawing becomes the theme's colour. */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '../../src/telemetry/theme-trial');
const out = path.resolve(process.argv[2]);
fs.mkdirSync(out, { recursive: true });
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
for (const id of ['drake', 'origin', 'kruger']) {
  if (!fs.existsSync(path.join(dir, `${id}.css`))) continue;
  const js = await build({ entryPoints: [path.join(dir, `${id}.ts`)], bundle: true, write: false, format: 'esm' });
  const theme = Object.values(await import(`data:text/javascript;base64,${Buffer.from(js.outputFiles[0].text).toString('base64')}`))[0];
  const vars = Object.entries(theme.color).map(([k, v]) => `--th-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${v};`).join(' ');
  const draw = (css) => css
    .replace(/degrees\(\)/g, () => `svg(\`${degrees(theme.color.acc2)}\`)`)
    .replace(/cases\(\)/g, () => `svg(\`${cases(theme.color.acc2)}\`)`)
    .replace(/louvres\(\)/g, () => `svg(\`${louvres(theme.color.acc2, theme.color.line)}\`)`)
    .replace(/svg\(`([\s\S]*?)`\)/g, (_, s) => {
      const body = s.replace(/\$(\w+)/g, (m, k) => { if (!theme.color[k]) throw new Error(`${id}: no colour ${k}`); return theme.color[k]; }).replace(/\s*\n\s*/g, '');
      return `url("data:image/svg+xml,${encodeURIComponent(body.replace('<svg ', "<svg xmlns='http://www.w3.org/2000/svg' ")).replace(/'/g, '%27')}")`;
    })
    .replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.resolve(import.meta.dirname, '../../shared/themes', f)).toString('base64')})`);
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  fs.writeFileSync(path.join(out, `${id}.css`), `:root[data-theme='${id}'] { ${vars} }\n${read('base.css')}\n${draw(read(`${id}.css`))}`);
}
