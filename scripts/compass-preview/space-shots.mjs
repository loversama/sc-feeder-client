/**
 * Pictures and a film of the compass in open space, without the game. Build first:
 *   npx vite build -c scripts/compass-preview/vite.config.ts --outDir <dir>/page --emptyOutDir
 *   npx esbuild scripts/compass-preview/space-scenes.ts --bundle --platform=node --format=esm --outfile=<dir>/scenes.mjs
 *   node scripts/compass-preview/space-shots.mjs <dir> <path to playwright-core> <chromium>
 * The film's frames go to <dir>/frames, ten a second.
 */
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, playwright, executablePath] = process.argv.slice(2);
/** `SCENES=SKY`: the pictures of what is in the sky, without the film. */
const SET = process.env.SCENES ?? 'SCENES';
const { chromium } = await import(pathToFileURL(path.join(playwright, 'index.mjs')).href);
const { [SET]: SCENES, film } = await import(pathToFileURL(path.join(dir, 'scenes.mjs')).href);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const file = path.join(dir, 'page', path.normalize(new URL(req.url, 'http://x').pathname));
  readFile(file).then((b) => res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(b), () => res.writeHead(404).end());
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/compass.html`;
const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] });
// dark space with a few stars
const STARS = [[12, 30], [27, 140], [44, 66], [58, 190], [71, 24], [86, 120], [93, 44], [36, 210], [5, 160], [66, 96]]
  .map(([x, y]) => `radial-gradient(1.4px 1.4px at ${x}% ${y}px, #cfd6ff, transparent)`).join(',');
const SPACE = `${STARS}, linear-gradient(90deg, #04050a, #10121c 50%, #04050a)`;

async function open(width, height, zoom) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.addInitScript(() => (window.compassApi = { onState: (cb) => ((window.say = cb), () => {}) }));
  await page.goto(url);
  await page.addStyleTag({ content: `html { background: ${SPACE}; } body { margin: 6px 0 0 ${(width - 520 * zoom) / 2}px; }` });
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const clip = (width, zoom) => {
  const w = Math.round(520 * zoom) + 60;
  return { x: (width - w) / 2, y: 0, width: w, height: Math.round(200 * zoom) };
};

try {
  for (const [name, width, height, zoom] of [['1080p', 1920, 1080, 1], ['1440p', 2560, 1440, 1.2], ['4k', 3840, 2160, 1.5]]) {
    const shots = [];
    for (const [i, scene] of SCENES.entries()) {
      const page = await open(width, height, zoom);
      await page.evaluate((m) => window.say(m), { compass: scene.compass, route: scene.route, less: false, zoom });
      await page.waitForTimeout(2200);
      const png = await page.screenshot({ clip: clip(width, zoom), animations: 'disabled' });
      shots.push({ title: `${i + 1}. ${scene.title}`, png: png.toString('base64') });
      await page.close();
    }
    const w = clip(width, zoom).width;
    const page = await browser.newPage({ viewport: { width: w * 2 + 30, height: 300 } });
    await page.setContent(`<body style="margin:10px;background:#333;color:#fff;font:13px sans-serif;display:grid;grid-template-columns:repeat(2,${w}px);gap:10px">${shots.map((s) => `<div><div>${s.title} - ${name}</div><img src="data:image/png;base64,${s.png}"></div>`).join('')}</body>`);
    await page.screenshot({ path: path.join(dir, `${SET === 'SCENES' ? 'space' : SET.toLowerCase()}-${name}.png`), fullPage: true });
    await page.close();
  }
  for (const [name, route] of SET === 'SCENES' ? [['strip', false], ['route', true]] : []) {
    const out = path.join(dir, 'frames', name);
    await mkdir(out, { recursive: true });
    const page = await open(1920, 1080, 1.5);
    for (const [i, m] of film(route).entries()) {
      await page.evaluate((s) => window.say(s), { ...m, less: false, zoom: 1.5 });
      await page.waitForTimeout(i ? 100 : 2200);
      await page.screenshot({ path: path.join(out, `${String(i).padStart(4, '0')}.png`), clip: clip(1920, 1.5) });
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
