/**
 * Side pictures of the ships for the landing display, drawn on the processor from the reduced models the website has.
 *   PW=<node_modules with playwright-core> node make-sides.mjs --manifest live.json --models dirA,dirB --three <three> --out DIR [--only a,b]
 * Writes <class>.png and sides.json. Nothing of it goes into git. Ship pictures: Star Citizen © Cloud Imperium Games.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { chromium } = createRequire(`${process.env.PW}/`)('playwright-core');
const arg = (n, d = '') => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const here = import.meta.dirname, dirs = arg('--models').split(','), out = arg('--out'), only = arg('--only').split(',').filter(Boolean);
const LONG = 320;
const poses = JSON.parse(fs.readFileSync(arg('--poses'), 'utf8'));
const { ships } = JSON.parse(fs.readFileSync(arg('--manifest'), 'utf8'));
fs.mkdirSync(out, { recursive: true });
const TYPE = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = createServer((q, r) => {
  const p = decodeURIComponent(q.url);
  const f = p.startsWith('/three/') ? path.join(arg('--three'), p.slice(7)) : p.startsWith('/m/') ? dirs.map((d) => path.join(d, p.slice(3))).find(fs.existsSync) : path.join(here, p);
  if (!f || p.includes('..') || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPE[path.extname(f)] ?? 'application/octet-stream' }).end(fs.readFileSync(f));
}).listen(0, '127.0.0.1');
await new Promise((ok) => srv.once('listening', ok));
const list = Object.keys(ships).filter((c) => !only.length || only.includes(c)), file = path.join(out, 'sides.json');
const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
let b, page, n = 0;
for (const cls of list) {
  if (n++ % 40 === 0) {
    await b?.close();
    b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    page = await b.newPage();
    await page.goto(`http://127.0.0.1:${srv.address().port}/page.html`);
    await page.waitForFunction('window.ready');
  }
  const lod = ships[cls].lods.view ?? ships[cls].lods.map;
  try {
    const { png, ...facts } = await page.evaluate((j) => window.side(j), { model: `/m/${lod.url.split('/').pop()}`, roll: poses.roll[cls] ?? 0, hullBox: poses.hullBox.includes(cls), long: LONG });
    fs.writeFileSync(path.join(out, `${cls}.png`), Buffer.from(png.split(',')[1], 'base64'));
    all[cls] = { ...facts, name: ships[cls].name };
    const listed = ships[cls].length;
    console.log(cls, facts.w, facts.h, facts.dim.join('x'), facts.dropped ? `specks ${facts.dropped}` : '', facts.cutBelow ? `mast ${facts.cutBelow}` : '', listed && Math.abs(facts.dim[0] / listed - 1) > 0.06 ? `LOOK listed ${listed}` : '');
  } catch (e) { console.log('FAILED', cls, e.message.split('\n')[0]); }
}
fs.writeFileSync(file, JSON.stringify(all));
await b?.close(); srv.close();
