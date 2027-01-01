/**
 * Does the scale agree with the number? In a real browser: the label or tick standing under the middle mark must be the
 * number shown, for the strip alone and with the route box, on a planet and in space, at every scaling, at rest and
 * after turning. Build as for space-shots.mjs, then: node scripts/compass-preview/space-check.mjs <dir> <playwright-core> <chromium>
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
const browser = await chromium.launch({ executablePath, args: ['--disable-gpu'] });
const box = SCENES[0].route;
/** Where every number of the scale stands, in degrees right of the middle mark, against where it should. */
const measure = () => {
  const root = document.querySelector('.compass') ?? document.querySelector('.rt');
  const needle = root.querySelector('.needle').getBoundingClientRect();
  const mid = needle.left + needle.width / 2;
  const width = root.querySelector('.tape').getBoundingClientRect().width;
  const shown = (root.querySelector('.heading, .chip').textContent.match(/\d{3}/) ?? [])[0];
  const labels = [...root.querySelectorAll('.tick')].flatMap((t) => {
    const r = t.getBoundingClientRect(), text = t.textContent.trim();
    const at = ((r.left + r.width / 2 - mid) / width) * 120;
    const value = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 }[text] ?? Number(text);
    return text && Math.abs(at) < 55 ? [[value, at]] : [];
  });
  return { shown: Number(shown), labels };
};
let worst = 0, checked = 0;
try {
  for (const zoom of [1, 1.2, 1.5]) {
    for (const routed of [false, true]) {
      for (const [strip, scale] of [['nose', 1], ['space', 1], ['space', -1], ['course', 1]]) {
        const page = await browser.newPage({ viewport: { width: 900, height: 450 } });
        await page.addInitScript(() => (window.compassApi = { onState: (cb) => ((window.say = cb), () => {}) }));
        await page.goto(`http://127.0.0.1:${server.address().port}/compass.html`);
        const say = (heading) => page.evaluate((m) => window.say(m), { compass: { strip, heading, scale: strip === 'nose' ? undefined : scale, markers: [], more: 0 }, route: routed ? box : null, less: false, zoom });
        // at rest, then turned on in steps, through 0
        for (const heading of [148, 25, 352, 3, 211.4]) {
          await say(heading);
          await page.waitForTimeout(checked ? 450 : 2000);
          const { shown, labels } = await page.evaluate(measure);
          if (shown !== Math.round(heading) % 360 || labels.length < 5) throw new Error(`${strip} ${heading}: number ${shown}, ${labels.length} labels`);
          for (const [value, at] of labels) {
            const want = ((((value - heading) % 360) + 540) % 360 - 180) * scale;
            const off = Math.abs(at - want);
            worst = Math.max(worst, off);
            if (off > 0.6) throw new Error(`${strip} x${zoom}${routed ? ' route' : ''} at ${heading}: ${value} stands ${at.toFixed(1)} from the middle, belongs at ${want.toFixed(1)}`);
          }
          checked++;
        }
        await page.close();
      }
    }
  }
  console.log(`${checked} looks, every number where it belongs; worst ${worst.toFixed(2)} degrees`);
} finally {
  await browser.close();
  server.close();
}
