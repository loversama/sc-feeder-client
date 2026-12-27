/**
 * A theme only dresses the pages. Each page is drawn once in Default, then the test themes are put on it without
 * loading it again:
 *  - nothing moved: every panel, value, bar, key and picture keeps its place and size (half a pixel);
 *    a panel title may start and end elsewhere in its title row, never outside it;
 *  - nothing missing: the same words and values are on the page;
 *  - nothing violet left in the kill feed in the garish theme: what stays violet is written into the code.
 * Draws with the telemetry and feed previews; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { THEMES } = require('./.out-themes/themes-css.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg, extra) => {
  console.log(`${cond ? 'ok' : 'not ok'} - ${msg}${!cond && extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  if (!cond) failures++;
};

const SIZES = [[420, 600], [1078, 645], [1280, 842], [1905, 644], [1913, 714], [1915, 588], [1930, 1080], [2000, 1347], [2560, 720]];
const PAGES = [
  ...['pilot', 'crew', 'foot', 'minimal', 'log', 'org', 'party', 'cams'].map((view) => ({ name: view, dir: '.out', query: { scene: 'flight', view } })),
  { name: 'pilot, damaged', dir: '.out', query: { scene: 'damaged', view: 'pilot' } },
];
const FEED = [400, 470, 600].flatMap((width) => ['main', 'cases', 'expand'].map((set) => ({ name: `feed ${set}`, dir: '.out-feed', query: { view: 'stories', set }, size: [width, 900] })));

/** No motion and a standing clock, so that two looks at a page can be compared. */
const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; }';
const HOLD = `(() => { const t = Date.now(); Date.now = () => t; window.setInterval = () => 0; })()`;

const LOOK = `(() => {
  // beats and pulses run by script too: held at their start
  for (const a of document.getAnimations()) a.cancel();
  // icons that beat are measured at rest
  for (const e of document.querySelectorAll('svg')) e.style.transform = '';
  const seen = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const boxes = [], words = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!seen(e)) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    // a theme's own ornament is not a value: its mark and pattern may change shape
    if (e.closest('svg') && e.tagName !== 'svg') { if (own) words.push(own); continue; }
    if (e.matches('.th-mark, .th-pattern')) continue;
    if (own) words.push(own);
    const r = e.getBoundingClientRect();
    const head = e.closest('.th-title')?.closest('.th-head')?.getBoundingClientRect();
    boxes.push({ what: e.tagName + '.' + (e.getAttribute('class') || ''), title: !!head, out: !!head && (r.x < head.x - 0.5 || r.right > head.right + 0.5), box: [r.x, r.y, r.width, r.height] });
  }
  return { boxes, words };
})()`;

/** Colours near our violet, anywhere they can be seen. */
const VIOLET = `(() => {
  const near = (v) => [...v.matchAll(/rgba?\\((\\d+), (\\d+), (\\d+)(?:, ([\\d.]+))?\\)/g)].some(([, r, g, b, a]) => (a === undefined || +a > 0.04) && +b > 190 && +b - +r > 50 && +b - +g > 50 && Math.abs(+r - +g) < 45);
  const found = new Set();
  for (const e of document.querySelectorAll('body, body *')) {
    if (!e.getClientRects().length) continue;
    const s = getComputedStyle(e);
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const look = [s.backgroundColor, s.backgroundImage, s.boxShadow, ...(own ? [s.color] : []), ...['Top', 'Right', 'Bottom', 'Left'].filter((d) => parseFloat(s['border' + d + 'Width'])).map((d) => s['border' + d + 'Color'])];
    if (look.some(near)) found.add(e.tagName + '.' + (e.getAttribute('class') || ''));
  }
  return [...found];
})()`;

function moved(a, b) {
  if (a.boxes.length !== b.boxes.length) return [`${a.boxes.length} elements, then ${b.boxes.length}`];
  return a.boxes.flatMap((was, i) => {
    const now = b.boxes[i];
    const off = was.box.map((v, k) => Math.abs(v - now.box[k]));
    // where a title starts and ends follows its mark and letters; its line and height do not
    if (was.title) off[0] = off[2] = 0;
    if (now.out && !was.out) return [`${was.what}: outside its title row`];
    return Math.max(...off) > 0.5 ? [`${was.what}: ${was.box.map(Math.round)} -> ${now.box.map(Math.round)}`] : [];
  }).slice(0, 5);
}

async function open(page, [width, height]) {
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(path.join(__dirname, page.dir, 'index.html'), { query: page.query });
  const run = (code) => win.webContents.executeJavaScript(code);
  // the pages stop their own motion when asked to (tickers, beats, traces)
  win.webContents.debugger.attach();
  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await win.webContents.insertCSS(STILL);
  // wait until two looks a moment apart agree, then stop the clock
  let last = '';
  for (let i = 0; i < 15; i++) {
    await sleep(350);
    const now = JSON.stringify(await run(LOOK));
    if (now === last) break;
    last = now;
  }
  await run(HOLD);
  // ages and clocks settle on the held time
  await sleep(1200);
  return { win, run };
}

async function dress(page, size) {
  const { win, run } = await open(page, size);
  const plain = await run(LOOK);
  const label = `${page.name} at ${size.join('x')}`;
  check(plain.words.length > 3, `${label}: the page is drawn`);
  for (const theme of THEMES) {
    const key = await win.webContents.insertCSS(theme.css);
    await sleep(250);
    const dressed = await run(LOOK);
    check(!moved(plain, dressed).length, `${label}, ${theme.id}: nothing moved`, moved(plain, dressed));
    const gone = plain.words.filter((w, i) => dressed.words[i] !== w);
    check(dressed.words.length === plain.words.length && !gone.length, `${label}, ${theme.id}: nothing missing`, gone.slice(0, 5));
    if (theme.id === 'test-garish' && page.dir === '.out-feed') {
      const violet = await run(VIOLET);
      check(!violet.length, `${label}, ${theme.id}: nothing violet left`, violet.slice(0, 8));
    }
    await win.webContents.removeInsertedCSS(key);
  }
  win.destroy();
}

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  for (const page of PAGES) for (const size of SIZES) await dress(page, size);
  for (const page of FEED) await dress(page, page.size);
  console.log(failures ? `${failures} checks failed` : 'themes: all checks passed');
  app.exit(failures ? 1 : 0);
});
