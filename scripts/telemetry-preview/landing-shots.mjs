/** node landing-shots.mjs <build> <out> <ideas> [theme css] : the Flight panel alone (2x) at both window sizes, and one whole page. */
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PW + '/')('playwright-core');
const [, , dir, out, ideas, css] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = createServer((q, r) => { const p = path.join(dir, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')); if (!fs.existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p)); }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu', '--no-sandbox'] });
fs.mkdirSync(out, { recursive: true });
const theme = css ? path.basename(css, '.css') : 'default';
for (const [w, h] of [[1280, 842], [1930, 1080]]) {
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  for (const idea of ideas.split(',')) for (const m of [600, 60, 25, 0]) {
    await page.goto(`http://127.0.0.1:${srv.address().port}/?scene=land-${m}&view=pilot&land=${idea}`);
    if (css) await page.evaluate((t) => { const s = document.createElement('style'); s.textContent = t; document.head.append(s); document.documentElement.dataset.theme = 'drake'; }, fs.readFileSync(css, 'utf8'));
    await page.waitForSelector('.landing');
    await page.waitForTimeout(1500);
    const el = page.locator('.tl-panel[aria-label="Flight"]');
    const r = await el.boundingBox();
    if (m === 60) console.log(theme, idea, w, JSON.stringify(r), 'drawing', JSON.stringify(await page.locator('.landing').boundingBox()));
    await el.screenshot({ path: path.join(out, `${theme}-${idea}-${w}-${m}.png`) });
    if (w === 1280 && m === 60) await page.screenshot({ path: path.join(out, `${theme}-${idea}-page.png`) });
  }
}
await b.close(); srv.close();
