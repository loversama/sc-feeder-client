/**
 * The On foot page in low windows, in a real (hidden) Electron window: Surroundings has every value whole, and a
 * tracked contract shows its title and its next step. Draws with the preview test/panels/run.cjs runs after.
 *
 *   npm run test:panels
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
// one window after the other: the app stays while there is none
app.on('window-all-closed', () => {});

const LOOK = `(() => {
  const panel = (title) => [...document.querySelectorAll('.tl-panel')].find((p) => p.getAttribute('aria-label') === title);
  // the longest words these can say
  const env = panel('Surroundings');
  const worst = { Outside: '-123.4', Air: 'Not breathable', Gravity: '1.00', Pressure: '1.00' };
  for (const c of env.querySelectorAll('.env > div')) {
    const v = c.querySelector('.tl-v'), k = c.querySelector('.tl-k').textContent;
    if (worst[k]) v.firstChild.textContent = worst[k];
  }
  const inside = (e, box) => { const a = e.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.height > 0 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5 && a.left >= b.left - 0.5 && a.right <= b.right + 0.5; };
  const cut = [...env.querySelectorAll('.tl-k, .tl-v')].filter((e) => !inside(e, env.querySelector('.env')) || !inside(e, env) || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
  const rows = new Set([...env.querySelectorAll('.env > div')].map((e) => Math.round(e.getBoundingClientRect().top))).size;
  const contract = panel('Contract');
  const hidden = ['.main .tl-v', '.step'].filter((s) => { const e = contract.querySelector(s); return !e || !inside(e, contract) || e.clientWidth < 60; });
  return { cut, rows, hidden };
})()`;

app.whenReady().then(async () => {
  for (const kit of ['', 'real']) {
    for (const size of ['1366x712', '1280x664']) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene: 'contract', view: 'foot', ...(kit && { kit }) } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.cw .step') && !!document.querySelector('.env')`)); i++) await sleep(50);
      await sleep(600);
      const { cut, rows, hidden } = await win.webContents.executeJavaScript(LOOK);
      const ok = !cut.length && rows === 1 && !hidden.length;
      console.log(`${ok ? 'ok' : 'not ok'} - On foot ${kit ? 'with' : 'without'} gear at ${size}: surroundings in one whole row, contract readable${ok ? '' : ` (${JSON.stringify({ cut, rows, hidden })})`}`);
      if (!ok) failures++;
      win.destroy();
    }
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
