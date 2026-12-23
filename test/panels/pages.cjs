/**
 * Every Telemetry page in a real (hidden) Electron window: no scrollbar where the page fits, and the lowest panel
 * ends inside it. A grid may only be taller than its box when it is short by more than a pixel a row (the window is
 * then really too small). Draws them with the telemetry preview; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIEWS = ['auto', 'pilot', 'crew', 'foot', 'minimal', 'log', 'org', 'party', 'cams'];
const SCENES = [{ scene: 'flight' }, { scene: 'nogame', kit: 'real', lastworn: '1' }];
const SIZES = [[420, 600], [1078, 645], [1078, 1225], [1078, 1871], [1280, 842], [1366, 768], [1737, 1013], [1930, 1080], [2117, 1332], [2117, 1387], [2560, 1440]];
/** Where the fault was found: the page is zoomed here, and every height rounds differently. */
const EVERY = [...Array(111)].map((_, i) => [2117, 1290 + i]);
const DENSE = new Set(['flight:pilot', 'flight:foot', 'nogame:foot']);

/** Waits until the page has the new size and measures the same in two frames in a row (2 s at most), then answers. */
const LOOK = (w, h) => `new Promise((done) => {
  const measure = () => {
    // a list (the Org and Party cards) scrolls when it is long, never by a pixel or three
    const sliver = Math.max(0, ...[...document.querySelectorAll('.tl-panel .scroll')].map((e) => e.scrollHeight - e.clientHeight).filter((d) => d <= 3));
    const host = document.querySelector('.wg-host');
    if (!host) return null;
    const grid = host.firstElementChild;
    const box = host.getBoundingClientRect();
    const over = Math.max(0, ...[...grid.children].map((c) => c.getBoundingClientRect().bottom - box.bottom));
    return { over, sliver, scroll: host.scrollHeight - host.clientHeight, fitted: 'fitted' in grid.dataset, rows: getComputedStyle(grid).gridTemplateRows.split(' ').length };
  };
  const until = performance.now() + 2000;
  let before;
  const look = () => requestAnimationFrame(() => setTimeout(() => {
    const now = measure();
    const sized = innerWidth === ${w} && innerHeight === ${h};
    if ((sized && JSON.stringify(now) === before) || performance.now() > until) return done(now);
    before = sized ? JSON.stringify(now) : undefined;
    look();
  }, 30));
  look();
})`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  let failures = 0;
  for (const query of SCENES)
    for (const view of VIEWS) {
      const win = new BrowserWindow({ show: false, width: 1280, height: 842, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
      await win.loadFile(PAGE, { query: { ...query, view } });
      await sleep(1500);
      const bad = [];
      let grids = 0;
      for (const [w, h] of [...SIZES, ...(DENSE.has(`${query.scene}:${view}`) ? EVERY : [])]) {
        win.setContentSize(w, h);
        const m = await win.webContents.executeJavaScript(LOOK(w, h));
        if (!m) continue; // the standby panel: no grid
        grids++;
        // really too small: short by more than the pixel a row that the rows give up
        // a page fitted in pixels is never too small
        const tooSmall = !m.fitted && m.over > m.rows - 1;
        if (m.sliver > 0 || (!tooSmall && (m.over > 0.01 || m.scroll > 0))) bad.push({ size: `${w}x${h}`, ...m });
      }
      console.log(`${bad.length ? 'not ok' : 'ok'} - ${query.scene} ${view}: ${grids} sizes${bad.length ? ` ${JSON.stringify(bad.slice(0, 5))} (${bad.length} in all)` : ''}`);
      if (bad.length || (DENSE.has(`${query.scene}:${view}`) && grids < 100)) failures++;
      win.destroy();
    }
  app.exit(failures ? 1 : 0);
});
