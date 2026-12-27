/**
 * Pictures of the compass without the game. Build first:
 *   npx vite build -c scripts/compass-preview/vite.config.ts --outDir <dir>/page --emptyOutDir
 *   npx esbuild scripts/compass-preview/scenes.ts --bundle --platform=node --format=esm --outfile=<dir>/scenes.mjs
 *   node scripts/compass-preview/shots.mjs <dir> <path to playwright-core> <chromium>
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, playwright, executablePath] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(path.join(playwright, 'index.mjs')).href);
const { SCENES } = await import(pathToFileURL(path.join(dir, 'scenes.mjs')).href);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const file = path.join(dir, 'page', path.normalize(new URL(req.url, 'http://x').pathname));
  readFile(file).then((b) => res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(b), () => res.writeHead(404).end());
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/compass.html`;
const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] });
// a bright sky with clouds, and dark space
const GROUND = {
  sky: 'radial-gradient(400px 90px at 46% 30px, #ffffff, rgba(255,255,255,0) 70%), linear-gradient(90deg, #9fc4ec, #e9f2fb 45%, #bcd6f2)',
  space: 'linear-gradient(90deg, #05060a, #14161f 50%, #05060a)',
};
try {
  for (const [width, height, zoom] of [[1920, 1080, 1], [2560, 1440, 1.2]]) {
    const shots = [];
    for (const [ground, background] of Object.entries(GROUND)) {
      for (const [i, scene] of SCENES.entries()) {
        const page = await browser.newPage({ viewport: { width, height } });
        await page.addInitScript(() => (window.compassApi = { onState: (cb) => ((window.say = cb), () => {}) }));
        await page.goto(url);
        await page.addStyleTag({ content: `html { background: ${background}; } body { margin: 6px 0 0 ${(width - 520 * zoom) / 2}px; }` });
        await page.evaluate((m) => window.say(m), { compass: scene.compass, route: scene.route, less: false, zoom });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1200);
        const w = Math.round(520 * zoom) + 80;
        const png = await page.screenshot({ clip: { x: (width - w) / 2, y: 0, width: w, height: Math.round(235 * zoom) } });
        shots.push({ ground, title: `${i + 1}. ${scene.title} (${ground})`, png: png.toString('base64'), w });
        if (i === 0 && ground === 'sky') await page.screenshot({ path: path.join(dir, `full-${width}x${height}.png`) });
        await page.close();
      }
    }
    for (const ground of Object.keys(GROUND)) {
      const mine = shots.filter((s) => s.ground === ground);
      const page = await browser.newPage({ viewport: { width: mine[0].w * 2 + 30, height: 400 } });
      await page.setContent(`<body style="margin:10px;background:#333;color:#fff;font:13px sans-serif;display:grid;grid-template-columns:repeat(2,${mine[0].w}px);gap:10px">${mine.map((s) => `<div><div>${s.title} - ${width}x${height}</div><img src="data:image/png;base64,${s.png}"></div>`).join('')}</body>`);
      await page.screenshot({ path: path.join(dir, `sheet-${width}x${height}-${ground}.png`), fullPage: true });
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
