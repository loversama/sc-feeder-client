/**
 * PersonPanel and ShipPanel at the sizes they have to hold, in a real (hidden) Electron window: nothing is cut,
 * covered or scrolls, the figure is whole and large enough, guns show in a flat box. Draws with scripts/people-preview.
 *
 *   npm run test:panels
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const BOXES = ['228x540', '291x593', '391x593', '391x637', '460x505', '471x566', '600x750', '587x312', '900x390', '388x256', '491x283', '957x250', '590x380', '783x587', '1250x320', '290x385', '292x383', '240x970', '790x620'];
const PAGE = path.join(__dirname, '.out-people', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MEASURE = `(() => {
  const bad = [];
  const r = (e) => e.getBoundingClientRect();
  const shown = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && r(e).width > 0 && r(e).height > 0;
  for (const fig of document.querySelectorAll('figure')) {
    const name = fig.dataset.box + ' ' + fig.dataset.case, panel = fig.querySelector('.cell > *'), cell = r(fig.querySelector('.cell'));
    const say = (what) => bad.push(name + ': ' + what);
    const label = (e) => (e.getAttribute('class') || e.tagName) + ' "' + (e.textContent || '').trim().slice(0, 24) + '"';
    const all = [...panel.querySelectorAll('*')].filter(shown);
    // what is read or looked at: text of its own, and whole drawings
    const parts = all.filter((e) => !e.closest('.layer') && (!e.closest('svg:not(:scope)') || e.tagName === 'svg')).filter((e) => ['svg', 'CANVAS', 'IMG'].includes(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    const whole = [];
    for (const e of parts) {
      const a = r(e);
      let area = cell, hidden = false, cut = false;
      for (let box = e.parentElement; box && box !== panel.parentElement; box = box.parentElement) {
        if (box.tagName === 'svg' || e.closest('.bg, .layer') || getComputedStyle(box).overflow === 'visible') continue;
        const b = r(box);
        // a line of text is as high as its font, a little more than the box of its line
        const by = getComputedStyle(e).display === 'inline' || e.tagName === 'svg' ? 4 : 1;
        if (a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1) hidden = true;
        else if (a.top < b.top - by || a.bottom > b.bottom + by || a.left < b.left - 1 || a.right > b.right + 1) cut = true;
      }
      // left out as a whole is allowed, a part of it is not
      if (hidden) continue;
      if (cut || a.top < cell.top - 1 || a.bottom > cell.bottom + 1 || a.left < cell.left - 1 || a.right > cell.right + 1) say('cut ' + label(e));
      else whole.push(e);
    }
    for (const e of all) {
      const s = getComputedStyle(e);
      if (e.closest('svg') || s.overflow === 'visible') continue;
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll' || s.overflowX === 'auto' || s.overflowX === 'scroll') && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)) say('scrolls ' + label(e));
      // names, contracts and event texts may end in dots; nothing else
      if (e.scrollWidth > e.clientWidth + 1 && e.textContent.trim() && !e.closest('.job, .events, .last, .ttl, .lsm b, .arms, .head b') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) say('text cut ' + label(e));
    }
    const free = whole.filter((e) => !e.closest('.pic, .corner, .trace, .compass .type, .bg') && !(e.tagName === 'svg' && e.closest('.sc, .scope')));
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      const [x, y] = [free[i], free[j]];
      if (x.contains(y) || y.contains(x)) continue;
      const a = r(x), b = r(y);
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) say('covered ' + label(x) + ' by ' + label(y));
    }
    const has = (sel) => [...panel.querySelectorAll(sel)].some((e) => shown(e) && r(e).bottom <= cell.bottom + 1 && r(e).top >= cell.top - 1);
    if (!has('header .ttl')) say('no name');
    if (/^crew/.test(fig.dataset.case)) { if (!has('.mate')) say('no crew row'); }
    else if (!['nothing', 'lost'].includes(fig.dataset.case) && !has('.pulse, .vm')) say('no vitals');
    if (/^foot/.test(fig.dataset.case)) level(panel, say);
    // one column of readings is evenly spaced, the heart like the rest
    const lines = panel.matches('.pp') ? [...panel.querySelectorAll('.body .vm')].filter(shown).map(r) : [];
    if (lines.length > 2 && lines.every((a) => Math.abs(a.left - lines[0].left) < 30)) {
      const mid = lines.map((a) => a.top + a.height / 2), gaps = mid.slice(1).map((v, i) => v - mid[i]);
      if (Math.max(...gaps) - Math.min(...gaps) > 6) say('uneven rows ' + gaps.map(Math.round).join('/'));
    }
    const trace = panel.querySelector('.pp .trace, .body .trace');
    if (trace && shown(trace) && r(trace).width < 58) say('heart line ' + Math.round(r(trace).width) + ' wide');
    // the ship is a ring one can read, level with the readings beside it, hull and shields under it
    const ring = panel.matches('.pp') && panel.querySelector('.in:not(.cam) > .art.compass > :last-child');
    if (ring && shown(ring) && ['228x540', '600x750'].includes(fig.dataset.box)) {
      if (r(ring).height < 90) say('ship ring ' + Math.round(r(ring).height) + ' high');
      const first = panel.querySelector('.body .vm'), hs = panel.querySelector('.hs');
      if (fig.dataset.box === '600x750' && first && Math.abs(r(ring).top - r(first).top) > 10) say('ship ring starts ' + Math.round(r(ring).top - r(first).top) + ' below the first row');
      if (fig.dataset.box === '600x750' && hs && r(hs).top - r(ring).bottom > 20) say('hole of ' + Math.round(r(hs).top - r(ring).bottom) + ' above hull');
    }
    // Flight's readings keep air above whatever comes under them
    for (const cells of [...panel.querySelectorAll('.fl .cells')].filter(shown)) {
      const c = r(cells);
      const under = [...panel.querySelectorAll('.end, .evs, .more, .ft, .pics, footer')].filter((e) => shown(e) && !e.contains(cells)).map(r)
        .filter((b) => b.top >= c.top + c.height / 2 && b.left < c.right - 2 && b.right > c.left + 2);
      const gap = under.length ? Math.min(...under.map((b) => b.top)) - c.bottom : 99;
      if (gap < 5) say('Flight ' + Math.round(gap) + ' above the line below');
    }
    // the ship's name stands above its ring, and the readings keep clear of the guns under them
    const tag = ring && panel.querySelector('.in:not(.cam) > .art.compass > .type'), hdg = ring && ring.querySelector('.hdg-k');
    if (tag && hdg && shown(tag) && shown(hdg) && r(tag).bottom > r(hdg).top + 1 && r(tag).right > r(hdg).left && r(tag).left < r(hdg).right) say('ship name over the heading');
    const arms = panel.querySelector('.pp .arms');
    for (const v of [...panel.querySelectorAll('.pp .body .vm')].filter(shown)) if (arms && shown(arms) && v.getBoundingClientRect().left < r(arms).right - 2 && r(v).right > r(arms).left + 2 && r(v).bottom > r(arms).top + 2 && r(v).top < r(arms).bottom) say('reading ' + Math.round(r(v).bottom - r(arms).top) + ' into the guns');
    // the foot stands at the bottom, and hull and shields clear of the heart under them
    const ft = panel.matches('.pp') && panel.querySelector('.in > .ft');
    if (ft && shown(ft) && panel.getBoundingClientRect().bottom - r(ft).bottom > 8) say('foot ' + Math.round(panel.getBoundingClientRect().bottom - r(ft).bottom) + ' above the bottom');
    const hulls = panel.querySelector('.pp .hs'), beat = panel.querySelector('.pp .pulse');
    if (hulls && beat && shown(hulls) && shown(beat) && r(beat).left < r(hulls).right - 2 && r(beat).right > r(hulls).left + 2) {
      const low = Math.max(...[...hulls.children].filter(shown).map((e) => r(e).bottom));
      if (r(beat).top >= r(hulls).top && low > r(beat).top + 2) say('hull ' + Math.round(low - r(beat).top) + ' into the heart');
    }
    // Flight does not stick to the panel's edge, and two aboard do not stand side by side
    const flight = panel.querySelector('.fl .sec');
    if (flight && shown(flight) && r(flight).left - panel.getBoundingClientRect().left < 8) say('Flight ' + Math.round(r(flight).left - panel.getBoundingClientRect().left) + ' from the edge');
    const two = [...panel.querySelectorAll('.crew .mate')].filter(shown).map(r);
    if (two.length === 2 && !panel.querySelector('.more-crew') && Math.abs(two[0].top - two[1].top) < 4 && r(panel.querySelector('.crew')).width < 800) say('two aboard side by side');
    // a camera is a picture, never a sliver
    const pic = panel.matches('.pp') && panel.querySelector('.in > .pic');
    if (pic && shown(pic) && r(pic).height < 60) say('camera ' + Math.round(r(pic).height) + ' high');
    if (/^foot/.test(fig.dataset.case)) {
      const figure = panel.querySelector('.art .fig');
      if (figure && shown(figure) && r(figure).height < 109) say('figure ' + Math.round(r(figure).height) + ' high');
      if (fig.dataset.box === '587x312' && !has('.arms')) say('no guns');
    }
  }
  return bad;

  // a figure beside rows starts where the first row starts, and what follows comes right under the taller of the two
  function level(panel, say) {
    const art = panel.querySelector('.art .fig'), img = art && art.querySelector('img');
    if (!img || !shown(art)) { if (art && shown(art)) say('no figure picture'); return; }
    const box = r(img), high = Math.min(box.height, box.width * img.naturalHeight / img.naturalWidth);
    const top = box.top + (box.height - high) * parseFloat(getComputedStyle(img).objectPosition.split(' ')[1]) / 100;
    const rows = [...panel.querySelectorAll('.body .vm')].filter(shown).map(r);
    const beside = rows.filter((a) => (a.left >= box.right - 4 || a.right <= box.left + 4) && a.bottom > box.top && a.top < box.bottom);
    if (!beside.length) return;
    const first = Math.min(...beside.map((a) => a.top));
    if (Math.abs(top - first) > 4) say('figure starts ' + Math.round(top - first) + ' below the first row');
    const block = Math.max(top + high, ...beside.map((a) => a.bottom));
    const under = [...panel.querySelectorAll('.arms, .left, .job, .events')].filter(shown).map(r).filter((a) => a.left < box.right && a.right > box.left && a.top > top);
    if (under.length && Math.min(...under.map((a) => a.top)) - block > 20) say('hole of ' + Math.round(Math.min(...under.map((a) => a.top)) - block) + ' under the figure');
  }
})()`;

/** SHOTS=<folder>: a picture of every size, to look at. */
async function shots(strip) {
  for (const box of BOXES) {
    const [w, h] = box.split('x').map(Number), cols = Math.max(1, Math.floor(2000 / (w + 10))), rows = Math.ceil(10 / cols);
    // MODELS=<site>: with real figures and guns, for a person to look at
    const win = await open({ boxes: box, ...(strip ? { strip: '1' } : {}), ...(process.env.MODELS ? { models: process.env.MODELS } : {}) }, cols * (w + 10) + 10, rows * (h + 25) + 10);
    require('fs').writeFileSync(path.join(process.env.SHOTS, `box-${box}${strip ? '-cams' : ''}.png`), (await win.webContents.capturePage()).toPNG());
    win.destroy();
  }
}

let port;
function served() {
  const fs = require('fs'), types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
  port ??= new Promise((done) => {
    const server = require('http').createServer((q, r) => {
      const file = path.join(path.dirname(PAGE), path.basename(path.dirname(q.url.split('?')[0])), path.basename(q.url.split('?')[0]));
      if (!fs.existsSync(file)) return r.writeHead(404).end();
      r.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
    }).listen(4640, '127.0.0.1', () => done(server.address().port));
  });
  return port;
}

async function open(query, width, height) {
  const win = new BrowserWindow({ show: false, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
  // the models answer only a page that came over http
  if (query.models) await win.loadURL(`http://127.0.0.1:${await served()}/index.html?${new URLSearchParams(query)}`);
  else await win.loadFile(PAGE, { query });
  for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript('document.body.dataset.ready === "1"')); i++) await sleep(100);
  await sleep(1200);
  return win;
}

app.whenReady().then(async () => {
  let failures = 0;
  for (const strip of [0, 1]) {
    const win = await open(strip ? { strip: '1' } : {}, 1400, 900);
    const bad = await win.webContents.executeJavaScript(MEASURE);
    failures += bad.length;
    console.log(`${bad.length ? 'not ok' : 'ok'} - people panels at their sizes, ${strip ? 'Body cams' : 'Party and Org'}${bad.length ? `\n  ${bad.join('\n  ')}` : ''}`);
    win.destroy();
    if (process.env.SHOTS) await shots(strip);
  }
  app.exit(failures ? 1 : 0);
});
app.on('window-all-closed', () => {});
