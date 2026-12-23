/**
 * The Flight and Fuel panels on the Pilot page show every reading of 0.3.33 in all four states, and the small drawings
 * beside the names never cost one: each name is whole, and a row of cells has them everywhere or nowhere.
 * Draws them with the telemetry preview; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FUEL = ['h2 Hydrogen fuel', 'qt Quantum fuel'];
const FLYING = ['speed Speed', 'g G-force', 'g Boost', 'climb Climb', 'hdg Heading', 'gear Gear'];
/** Key and name of each reading 0.3.33 shows, by the preview's scene. */
const STATES = {
  'sheet-scm': ['on', 'lit', ...FLYING, 'alt Altitude', 'vtol VTOL', ...FUEL],
  'sheet-nav': ['on', 'lit', 'sub', ...FLYING, 'alt Altitude', 'g Spool', 'g Calibration', ...FUEL],
  'sheet-gear': ['on', ...FLYING, 'ground Above ground', 'vtol VTOL', ...FUEL],
  'sheet-jump': ['eta Arriving in', 'far Distance left', 'ends', 'speed Speed', 'at At', ...FUEL],
};
const SIZES = [[1280, 842], [1915, 588], [1366, 768], [1078, 645]];

const LOOK = `[...document.querySelectorAll('.tl-panel')].filter((p) => /^(Flight|Fuel)$/.test(p.getAttribute('aria-label'))).map((p) => {
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  return {
    name: p.getAttribute('aria-label'),
    items: [...p.querySelectorAll('[data-cell], [data-tank], .g, .modes > *, .dest, .ends, .sub')].filter(shown).map((e) => ({
      key: e.dataset.cell || e.dataset.tank || e.className.split(' ')[0],
      name: (e.querySelector('.tl-k, span')?.textContent || '').trim(),
      cut: [...e.querySelectorAll('dt, .tl-k, .g > span')].some((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0),
    })),
    rows: [...p.querySelectorAll('.cells')].filter(shown).map((c) => [...c.children].map((d) => ({ top: Math.round(d.getBoundingClientRect().top), icon: [...d.querySelectorAll('.ri')].some(shown) }))),
  };
})`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  let failures = 0;
  for (const [scene, want] of Object.entries(STATES)) {
    const win = new BrowserWindow({ show: false, width: 1280, height: 842, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
    await win.loadFile(PAGE, { query: { scene, view: 'pilot' } });
    await sleep(1500);
    for (const [w, h] of SIZES) {
      win.setContentSize(w, h);
      await sleep(300);
      const panels = await win.webContents.executeJavaScript(LOOK);
      const items = panels.flatMap((p) => p.items);
      // where the page has no room for the Fuel panel, both tanks stand in the header
      if (!panels.some((p) => p.name === 'Fuel')) {
        const header = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.bar .cell')].filter((c) => c.getBoundingClientRect().top < document.querySelector('.bar').getBoundingClientRect().bottom - 4).map((c) => c.firstElementChild.textContent.trim())`);
        if (header.includes('Hydrogen')) items.push({ key: 'h2', name: 'Hydrogen fuel' });
        if (header.includes('Quantum')) items.push({ key: 'qt', name: 'Quantum fuel' });
      }
      const missing = want.filter((r) => {
        const [key, ...name] = r.split(' ');
        return !items.some((i) => i.key === key && (!name.length || i.name === name.join(' ')));
      });
      const cut = items.filter((i) => i.cut).map((i) => i.key);
      const uneven = panels.flatMap((p) => p.rows).filter((cells) => cells.some((c) => cells.some((o) => o.top === c.top && o.icon !== c.icon)));
      const ok = !missing.length && !cut.length && !uneven.length;
      console.log(`${ok ? 'ok' : 'not ok'} - ${scene} ${w}x${h}: every reading of 0.3.33 is there${ok ? '' : ` ${JSON.stringify({ panels: panels.length, missing, cut, uneven })}`}`);
      if (!ok) failures++;
    }
    win.destroy();
  }
  app.exit(failures ? 1 : 0);
});
