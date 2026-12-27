/** node landing-shots.mjs <build> <out> <classes> <moments> [theme css] : the Flight panel alone (2x) at both window sizes, and one whole page. */
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(process.env.PW + '/')('playwright-core');
const [, , dir, out, classes, moments, css] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = createServer((q, r) => { const p = path.join(dir, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')); if (!fs.existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p)); }).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--disable-gpu', '--no-sandbox'] });
fs.mkdirSync(out, { recursive: true });
const theme = css ? path.basename(css, '.css') : 'default';
for (const [w, h] of (process.env.SIZES ?? '1280x842,1930x1080').split(',').map((s) => s.split('x').map(Number))) {
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => console.log('ERROR', e.message));
  await page.route('**/images/ships/side/*', (q) => { const f = path.join(process.env.SIDES, path.basename(new URL(q.request().url()).pathname)); return fs.existsSync(f) ? q.fulfill({ path: f, contentType: 'image/webp' }) : q.abort(); });
  for (const idea of classes.split(',')) for (const m of moments.split(',')) {
    await page.goto(`http://127.0.0.1:${srv.address().port}/?scene=land-${m === 'quiet' ? 60 : m === 'new' ? 60 : m}&view=pilot&class=${idea}${m === 'new' ? '&new=1' : m === 'quiet' ? '&quiet=1' : ''}`);
    if (css) await page.evaluate(([t, name]) => { const s = document.createElement('style'); s.textContent = t; document.head.append(s); document.documentElement.dataset.theme = name; }, [fs.readFileSync(css, 'utf8'), theme]);
    await page.waitForSelector('.landing', { state: 'attached' });
    await page.waitForTimeout(m === 'quiet' ? 4500 : m === 'nosink' ? 3500 : 1000);
    const el = page.locator('.tl-panel[aria-label="Flight"]');
    const r = await el.boundingBox();
    if (m === '60') console.log(theme, idea, w, JSON.stringify(r), 'drawing', JSON.stringify(await page.locator('.landing').boundingBox()));
    await el.screenshot({ path: path.join(out, `${theme}-${idea}-${w}-${m}.png`) });
    if ((w === 1280 || process.env.SIZES) && m === '60') await page.screenshot({ path: path.join(out, `${theme}-${idea}-${w}-page.png`) });
  }
}
await b.close(); srv.close();
