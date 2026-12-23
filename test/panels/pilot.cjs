/**
 * The Pilot page in low, wide windows: no scrollbar, and no panel but the timeline is higher or wider inside than its
 * box, with much and with little to show. Draws it with the telemetry preview; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCENES = ['sheet-scm', 'sheet-nav', 'sheet-jump', 'sheet-gear', 'wanted', 'wpnlit', 'full', 'full12'];
const SIZES = [[1078, 589], [1078, 645], [1280, 700], [1280, 760], [1280, 842], [1366, 768], [1440, 900], [1915, 500], [1915, 588], [1915, 680], [1915, 760], [1915, 860], [1915, 900], [1930, 1080]];

/** What each panel shows whenever it is on the page: [panel, what, how many at least]. */
const READINGS = [
  ['Ship systems', '.lamp b', 10],
  ['Warning lights', '.lamp b', 10],
  ['Flight assists', 'li.tl-st span', 8],
  ['Location', '.facts > div', 3],
  ['Fuel', '[data-tank] .tl-v', 2],
  ['Weapons', '[data-cm] dd', 2],
  ['Vitals', '.line b, .temp b', 6],
  ['Vitals', '.line .w, .scope-box .w', 5],
  ['Vitals', '.graph', 1],
];
const LOOK = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
  const host = document.querySelector('.wg-host');
  const bad = [];
  if (host.scrollHeight > host.clientHeight) bad.push('the page scrolls by ' + (host.scrollHeight - host.clientHeight));
  for (const panel of document.querySelectorAll('.tl-panel')) {
    const name = panel.getAttribute('aria-label');
    if (name === 'Timeline') continue;
    const body = panel.querySelector('.body').getBoundingClientRect();
    const seen = new Set();
    for (const e of panel.querySelectorAll('.body *')) {
      // the ship's compass turns, so its box reaches past what it draws
      if (e.closest('svg')) { if (e.closest('.dial') || e.tagName !== 'svg') continue; }
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0' || s.clipPath === 'inset(50%)') continue;
      const out = r.bottom > body.bottom + 1.5 || r.right > body.right + 1.5 || r.top < body.top - 1.5 || r.left < body.left - 1.5;
      // a box that scrolls, or one that clips with words of its own past its edge (a large number's line height alone is no cut)
      const past = () => [...e.querySelectorAll('dt, dd, b, span, em')].some((t) => { const q = t.getBoundingClientRect(); return q.height && (q.bottom > r.bottom + 1.5 || q.top < r.top - 1.5); });
      const tall = e.scrollHeight > e.clientHeight + 1 && (/auto|scroll/.test(s.overflowY) || (s.overflowY === 'hidden' && past()));
      const wide = /^(DT|DD|B|EM|SPAN)$/.test(e.tagName) && !e.title && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && s.overflowX !== 'visible';
      if (out || tall || wide) seen.add((out ? 'outside' : tall ? 'higher by ' + (e.scrollHeight - e.clientHeight) : 'wider') + ' ' + e.tagName + '.' + e.getAttribute('class') + ' "' + e.textContent.trim().slice(0, 30) + '"');
    }
    if (seen.size) bad.push(name + ' ' + Math.round(panel.getBoundingClientRect().height) + ': ' + [...seen].slice(0, 2).join(', '));
  }
  // a panel that is there says everything it has to say
  for (const [name, what, count] of ${JSON.stringify(READINGS)}) {
    const panel = [...document.querySelectorAll('.tl-panel')].find((p) => (name === 'Ship' ? p.querySelector('.dial') : p.getAttribute('aria-label') === name));
    // without a ship (or on foot) a panel says so instead
    if (!panel || panel.querySelector('.tl-empty')) continue;
    const shown = [...panel.querySelectorAll(what)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').length;
    if (shown < count) bad.push(name + ': ' + shown + ' of ' + count + ' ' + what);
  }
  // every assist the ship reports is shown (the overflow check above keeps them inside the panel)
  const rows = [...document.querySelectorAll('.tl-panel[aria-label="Flight assists"] li.tl-st')];
  const hidden = rows.filter((e) => !e.getClientRects().length || e.getBoundingClientRect().bottom > e.closest('.body').getBoundingClientRect().bottom + 0.5).length;
  if (hidden) bad.push('Flight assists: ' + hidden + ' of ' + rows.length + ' rows cut');
  done(bad);
}, 60))))`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  let failures = 0;
  for (const scene of SCENES) {
    const win = new BrowserWindow({ show: false, width: 1280, height: 842, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
    await win.loadFile(PAGE, { query: { scene, view: 'pilot' } });
    await sleep(1500);
    for (const [w, h] of SIZES) {
      win.setContentSize(w, h);
      await sleep(250);
      const bad = await win.webContents.executeJavaScript(LOOK);
      console.log(`${bad.length ? 'not ok' : 'ok'} - ${scene} ${w}x${h}${bad.length ? ` ${JSON.stringify(bad)}` : ''}`);
      if (bad.length) failures++;
    }
    win.destroy();
  }
  app.exit(failures ? 1 : 0);
});
