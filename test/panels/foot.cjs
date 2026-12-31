/**
 * The On foot and Pilot pages in low windows, in a real (hidden) Electron window: Surroundings has every value
 * whole, a tracked contract shows its title and its next step where there is room for it, and On foot in a wide
 * window has no scrollbar and the figure whole. Draws with the preview test/panels/run.cjs runs after.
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
  const hidden = !contract ? [] : ['.main .tl-v', '.step'].filter((s) => { const e = contract.querySelector(s); return !e || !inside(e, contract) || e.clientWidth < 60; });
  return { cut, rows, hidden };
})()`;

/** Pilot, with a long contract title, a long step and a long law name: every word of them in its panel, the lines whole. */
const PILOT = `(() => {
  const panel = (title) => [...document.querySelectorAll('.tl-panel')].find((p) => p.getAttribute('aria-label') === title);
  const contract = panel('Contract'), where = panel('Location');
  contract.querySelector('.main .tl-v').textContent = 'Deliver the rescued survey crew and their cargo to the outpost';
  contract.querySelector('.step').textContent = 'Deliver the recovered cargo to the loading dock';
  where.querySelector('.facts .tl-v').textContent = 'Hurston Dynamics';
  // whole: inside the panel and inside every box that clips it, and as high as its own lines
  const whole = (e, p) => {
    const a = e.getBoundingClientRect();
    for (let box = e; box && box !== p.parentElement; box = box.parentElement) {
      if (box !== e && box !== p && getComputedStyle(box).overflow === 'visible') continue;
      const b = box.getBoundingClientRect();
      if (a.top < b.top - 0.5 || a.bottom > b.bottom + 0.5) return false;
    }
    return a.height > 0 && e.scrollHeight <= e.clientHeight + 1;
  };
  const cut = [];
  for (const e of contract.querySelectorAll('.main .tl-v, .step, .steps')) if (e.getClientRects().length && !whole(e, contract)) cut.push(e.className);
  for (const e of where.querySelectorAll('.here .tl-v, .facts .tl-k, .facts .tl-v')) if (e.getClientRects().length && (!whole(e, where) || (e.closest('.facts') && e.scrollWidth > e.clientWidth + 1))) cut.push(e.textContent);
  const t = contract.querySelector(".main .tl-v").getBoundingClientRect(), st = contract.querySelector(".step").getBoundingClientRect();
  const sizes = [contract, where].map((p) => { const w = p.querySelector('.w'); return w.clientWidth + "x" + w.clientHeight; }).concat("title " + Math.round(t.width) + "x" + Math.round(t.height), "step " + Math.round(st.width) + "x" + Math.round(st.height));
  return { cut, sizes };
})()`;

/** What has to be scrolled to be seen: the page, or anything inside a panel that is not the timeline. */
const SCROLLS = `(() => {
  const out = [];
  const host = document.querySelector('.wg-host');
  if (host.scrollHeight > host.clientHeight + 1) out.push('page ' + host.scrollHeight + '>' + host.clientHeight);
  for (const p of document.querySelectorAll('.tl-panel')) {
    const name = p.getAttribute('aria-label');
    if (name === 'Timeline') continue;
    for (const e of p.querySelectorAll('*')) {
      // text cut with dots and what a popover holds are not scrolling
      if (e.closest('[popover]') || getComputedStyle(e).overflowY === 'visible') continue;
      if (e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 20) out.push(name + ' .' + e.getAttribute('class') + ' ' + e.scrollHeight + '>' + e.clientHeight);
    }
  }
  const figure = document.querySelector('.tl-panel canvas')?.closest('.wg-i');
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Vitals] .tl-k, .tl-panel[aria-label=Surroundings] .tl-v, .tl-panel[aria-label=Location] .facts .tl-v')) if (e.scrollWidth > e.clientWidth + 1) out.push('cut ' + e.textContent.trim());
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Location] .facts > div')) { const b = e.closest('.tl-panel').getBoundingClientRect(); if (e.getClientRects().length && e.getBoundingClientRect().bottom > b.bottom + 0.5) out.push('cut location cell'); }
  const trace = document.querySelector('.tl-panel[aria-label=Vitals] .line');
  const line = trace?.getBoundingClientRect();
  if (document.querySelector('.wg[data-fitted]') && line && (line.width < 74 || line.height < 24 || line.right > document.querySelector('.tl-panel[aria-label=Vitals] .temp').getBoundingClientRect().left)) out.push('heartbeat line ' + Math.round(line.width) + 'x' + Math.round(line.height));
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Vitals] .vm-ring b')) { const ring = e.closest('.dial').getBoundingClientRect().width; if (e.getBoundingClientRect().width > ring * 0.72) out.push('value on the ring: ' + Math.round(e.getBoundingClientRect().width) + ' in ' + Math.round(ring)); }
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Gear] .arms dd span')) { const r = e.closest('dd'); if (r.getBoundingClientRect().height > 40) out.push('name on three lines: ' + e.textContent.trim()); if (getComputedStyle(r).whiteSpace === 'nowrap' && e.closest('.f1, .f2')) out.push('weapon name may not wrap: ' + e.textContent.trim()); }
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Gear] dd span, .tl-panel[aria-label$=haracter] header h3')) { const box = e.closest('dd, h3'); if (box.scrollWidth > box.clientWidth + 1) out.push('cut ' + e.textContent.trim()); }
  // the weight tags: in every armour row of the list, inside their word's column, never over a name, one size
  for (const e of document.querySelectorAll('.tl-panel[aria-label=Gear] .worn > div')) {
    const tag = e.querySelector('dd .wt'), name = e.querySelector('dd .nm'), word = e.querySelector('dt');
    if (!tag) continue;
    const text = document.createRange();
    text.selectNodeContents(word);
    const t = tag.getBoundingClientRect(), n = name.getBoundingClientRect(), k = text.getBoundingClientRect();
    // beside the name, clear of it, and 6 px after the slot's word where that stands on the same line
    if (t.width !== 14 || t.right > n.left - 3 || Math.abs((t.top + t.bottom) - (n.top + n.bottom)) > 10) out.push('weight tag not before its name: ' + word.textContent);
    if (k.bottom > t.top + 2 && k.top < t.bottom - 2 && t.left - k.right < 5.9) out.push('weight tag too close to its word: ' + word.textContent + ' ' + (t.left - k.right).toFixed(1));
  }
  const rows = document.querySelectorAll('.tl-panel[aria-label=Gear] .worn > div.worn').length;
  if (rows && document.querySelector('.tl-panel[aria-label=Gear] .worn .wt') === null) out.push('armour without weight tags');
  if (figure && figure.getBoundingClientRect().bottom > host.getBoundingClientRect().bottom + 0.5) out.push('figure below the page');
  return out;
})()`;

app.whenReady().then(async () => {
  for (const size of ['1905x644', '1913x714', '1930x1080', '2117x1387', '1366x768', '1280x842', '1078x1225', '1915x500', '1078x645', '1600x900']) {
    for (const [what, query] of [['your own', { kit: 'real', full: '1', long: '1', lastship: '1' }], ['your own, hurt', { kit: 'real', full: '1', hurt: '1', lastship: '1' }], ['your own without gear', {}]]) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene: 'contract', view: 'foot', ...query } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.wg-i .tl-panel')`)); i++) await sleep(50);
      await sleep(700);
      const out = await win.webContents.executeJavaScript(SCROLLS);
      console.log(`${out.length ? 'not ok' : 'ok'} - On foot, ${what}, at ${size}: nothing scrolls, the figure whole${out.length ? ` (${JSON.stringify(out)})` : ''}`);
      if (out.length) failures++;
      win.destroy();
    }
  }
  for (const size of ['1366x712', '1078x589', '1600x944', '1930x1080']) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query: { scene: 'contract', view: 'pilot' } });
    for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.cw .step') && !!document.querySelector('.facts')`)); i++) await sleep(50);
    await sleep(600);
    const { cut, sizes } = await win.webContents.executeJavaScript(PILOT);
    console.log(`${cut.length ? 'not ok' : 'ok'} - Pilot at ${size}: contract and location whole (${sizes.join(', ')})${cut.length ? ` (${JSON.stringify(cut)})` : ''}`);
    if (cut.length) failures++;
    win.destroy();
  }
  for (const kit of ['', 'real']) {
    // 1080x712: two halves, where Surroundings is between low and high
    for (const size of ['1366x712', '1280x664', '1080x712']) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene: 'contract', view: 'foot', ...(kit && { kit }) } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.env')`)); i++) await sleep(50);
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
