/**
 * The small ship panels at small sizes, in a real (hidden) Electron window: no word cut off, and the words that
 * must be there are there. Draws them with the telemetry preview.
 *
 *   npm run test:panels        (Linux needs a display: xvfb-run -a …)
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg, extra) => {
  console.log(`${cond ? 'ok' : 'not ok'} - ${msg}${!cond && extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  if (!cond) failures++;
};

/** For each panel: its sizes, and the elements that must be shown. All text shown must be whole. */
const CASES = {
  systems: { sizes: ['210x100', '210x150', '210x200', '250x100', '260x150', '300x100', '420x180'], must: ['.lamp b'] },
  power: { sizes: ['210x130', '210x200', '260x130', '330x230', '360x200'], must: ['[data-cabin=gear] dt', '[data-cabin=lights] dt', '[data-cabin=doors] dt', '.cabin dd'] },
  weapons: { sizes: ['210x130', '220x150', '260x170', '320x170'], must: ['.cms dd'] },
  fuel: { sizes: ['160x100', '220x150', '320x170', '620x400'], must: ['.rows .tl-v'] },
};

/** The Flight sheet: five states at the three sizes drawn, with the readings each must show without scrolling. */
const FLIGHT_SIZES = ['688x429', '488x388', '384x300'];
const flying = ['.modes span.on', '.modes em', '[data-cell=speed] .tl-v', '.bars.flying .g b', '.cells [data-cell=climb] dd', '.cells [data-cell=hdg] dd', '.cells [data-cell=gear] dd'];
const FLIGHT = {
  'sheet-scm': [...flying, '.cells [data-cell=alt] dd', '.cells [data-cell=vtol] dd'],
  'sheet-nav': [...flying, '.cells [data-cell=alt] dd', '.bars.drive .g b'],
  'sheet-jump': ['[data-cell=eta] .tl-v', '[data-cell=far] .tl-v', '.way', '.ends b', '.cells [data-cell=speed] dd', '.cells [data-cell=at] dd'],
  'sheet-gear': [...flying, '[data-cell=ground] .tl-v', '.cells [data-cell=vtol] dd'],
  'sheet-landed': [...flying, '.cells [data-cell=alt] dd'],
};

/** Words that stick out of the box that clips or frames them, sideways. A word wrapped out of sight as a whole is left out on purpose. */
const look = (must) => `(() => {
  const range = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const cut = [];
  for (const e of document.querySelectorAll('.tl-panel *')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const t = range(e);
    if (!t.width || e.closest('.sr')) continue;
    for (let box = e; box && !box.classList.contains('tl-panel'); box = box.parentElement) {
      const b = box.getBoundingClientRect(), s = getComputedStyle(box);
      if (s.overflow === 'visible' && s.overflowX === 'visible' && box.tagName !== 'LI') continue;
      if (t.top >= b.bottom - 1) break;
      if (t.left < b.left - 0.5 || t.right > b.right + 0.5) { cut.push(e.textContent.trim()); break; }
    }
  }
  const panel = document.querySelector('.tl-panel').getBoundingClientRect();
  const missing = ${JSON.stringify(must)}.filter((sel) => { const all = [...document.querySelectorAll('.tl-panel ' + sel)]; return !all.length || all.some((e) => { const t = range(e); return !t.width || t.right > panel.right || t.bottom > panel.bottom; }); });
  return { cut, missing };
})()`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  const open = async (scene, panel, size) => {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query: { scene, panel, tile: size } });
    for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel')`)); i++) await sleep(50);
    await sleep(500);
    return win;
  };
  for (const [panel, { sizes, must }] of Object.entries(CASES)) {
    for (const size of sizes) {
      const win = await open('damaged', panel, size);
      const { cut, missing } = await win.webContents.executeJavaScript(look(must));
      check(!cut.length && !missing.length, `${panel} at ${size}: every word whole and in place`, { cut, missing });
      win.destroy();
    }
  }
  for (const [scene, must] of Object.entries(FLIGHT)) {
    for (const size of FLIGHT_SIZES) {
      const win = await open(scene, 'flight', size);
      const { cut, missing } = await win.webContents.executeJavaScript(look(must));
      // nothing drawn may need scrolling to be seen, and no value may end in dots
      const short = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.tl-panel .fw, .tl-panel .cells dd')].filter((e) => e.scrollHeight > e.clientHeight + 1 && e.matches('.fw') || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 30))`);
      check(!cut.length && !missing.length && !short.length, `flight, ${scene} at ${size}: every reading whole and in place`, { cut, missing, short });
      win.destroy();
    }
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
