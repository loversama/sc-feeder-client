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
const ROW = ['.lamp b', '[data-cabin=lights] dd', '[data-cabin=doors] dd'];
const CASES = [
  ['systems', ['210x100', '210x150', '250x100', '260x150', '300x100'], ['.lamp b']],
  // lights and doors are there at every size, in the row or under the item power list
  ['systems', ['210x200', '420x180', '460x534', '494x200', '404x210', '380x420'], ROW],
  ['power', ['210x130', '210x200', '260x130', '330x230', '360x200'], ['[data-cabin=lights] dt', '[data-cabin=doors] dt', '.cabin dd']],
  ['weapons', ['210x130', '220x150', '260x170', '320x170', '330x200', '380x130', '688x208'], ['.cms dd']],
  ['fuel', ['160x100', '220x150', '320x170', '330x200', '404x130', '620x400', '684x100'], ['.rows .tl-v']],
  // four rings from about 200 high, lines under that; the strip only from 1200 wide, bars never dropped
  ['vitals', ['396x132', '404x130', '490x125', '494x130', '988x118', '1840x100'], ['.vw .line b', '.health .line .bar', '.food .line .bar', '.temp b']],
  ['vitals', ['330x200', '488x274', '916x211', '916x237'], ['.vw .scope-box b', '.heart .line b', '.temp b']],
  // gear and VTOL in words, whole
  ['flight', ['276x190', '330x250', '390x342', '452x352', '486x352', '490x390', '685x429', '916x730'], ['[data-cell=gear] dd']],
  ['ship', ['320x420', '404x270', '494x400', '688x534'], ['.total .tl-v']],
];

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
    // beside a tag, the title is the one that gives way
    if (e.tagName === 'H3' && e.parentElement.querySelector('.tag')) continue;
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
  for (const [panel, sizes, must] of CASES) {
    for (const size of sizes) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene: 'damaged', panel, tile: size } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel')`)); i++) await sleep(50);
      await sleep(500);
      const { cut, missing } = await win.webContents.executeJavaScript(look(must));
      check(!cut.length && !missing.length, `${panel} at ${size}: every word whole and in place`, { cut, missing });
      win.destroy();
    }
  }
  // Ship: the ring is as large as the box allows (beside the figures, or above them), and the panel is not half empty.
  for (const size of ['665x900', '606x757', '915x1021', '440x900', '400x700', '600x600', '760x600', '900x420', '1200x500', '405x332', '396x200']) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query: { scene: 'damaged', panel: 'ship', tile: size } });
    for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel .dial')`)); i++) await sleep(50);
    await sleep(700);
    const m = await win.webContents.executeJavaScript(`(() => {
      const box = document.querySelector('.tl-panel .sw').getBoundingClientRect(), dial = document.querySelector('.dial').getBoundingClientRect();
      const parts = [dial, ...[...document.querySelectorAll('.total, .sides > div, .counts li')].map((e) => e.getBoundingClientRect()).filter((r) => r.height)];
      const tall = Math.max(...parts.map((r) => r.bottom)) - Math.min(...parts.map((r) => r.top)), wide = Math.max(...parts.map((r) => r.right)) - Math.min(...parts.map((r) => r.left));
      const out = parts.some((r) => r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.left < box.left - 1);
      return { w: box.width, h: box.height, ring: dial.width, tall: tall / box.height, wide: wide / box.width, out };
    })()`);
    // stacked wins only where it gives a ring a tenth larger (and in a narrow box)
    const low = m.w >= 320 && m.w < 416 && m.h < 300;
    const beside = low ? Math.min(m.h, m.w - 110) : m.w >= 416 ? Math.min(m.h, 0.68 * m.w) : Math.min(m.w, m.h - 60);
    const stacked = Math.min(m.w, m.h - 240);
    const best = low || (m.w >= 416 && stacked < 1.1 * beside) ? beside : Math.max(beside, stacked);
    check(m.ring >= 0.92 * best && Math.max(m.tall, m.wide) >= 0.85 && !m.out, `ship at ${size}: ring ${Math.round(m.ring)} of ${Math.round(best)} possible, fills ${Math.round(m.tall * 100)} % of the height, ${Math.round(m.wide * 100)} % of the width`, m);
    win.destroy();
  }
  // A jump far out: the number gives way, its unit stays whole.
  for (const size of FLIGHT_SIZES.concat(['688x208', '900x560'])) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query: { scene: 'sheet-far', panel: 'flight', tile: size } });
    for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('[data-cell=far] .tl-v')`)); i++) await sleep(50);
    await sleep(500);
    const { cut, text } = await win.webContents.executeJavaScript(`(() => {
      const of = (c) => document.querySelector('[data-cell=' + c + '] .tl-v');
      const cut = ['far', 'eta'].filter((c) => { const r = document.createRange(); r.selectNodeContents(of(c)); return r.getBoundingClientRect().right > of(c).closest('.hero').getBoundingClientRect().right + 0.5; });
      return { cut, text: of('far').textContent + ' / ' + of('eta').textContent };
    })()`);
    check(!cut.length && /999,999km/.test(text) && /:\d\d:\d\d/.test(text), `flight jump at ${size}: 999,999 km and an arrival in hours whole`, { cut, text });
    win.destroy();
  }
  // Whole pages in small windows (the app's own bar takes 56 px of a 1078x645 window).
  const page = async (size, query, ready) => {
    const [width, height] = size.split('x').map(Number);
    // the test display is small: the window stays inside it and the page is zoomed out to the size asked
    const zoom = Math.min(1, 1000 / width, 700 / height);
    const win = new BrowserWindow({ show: false, width: Math.round(width * zoom), height: Math.round(height * zoom), useContentSize: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query });
    win.webContents.setZoomFactor(zoom);
    for (let i = 0; i < 300 && !(await win.webContents.executeJavaScript(`!!document.querySelector(${JSON.stringify(ready)})`)); i++) await sleep(50);
    await sleep(1200);
    const got = await win.webContents.executeJavaScript('[innerWidth, innerHeight]');
    check(Math.abs(got[0] - width) <= 2 && Math.abs(got[1] - height) <= 2, `a page of ${size} to measure in`, got);
    // the zoom is remembered for the file: put it back before the next window
    const destroy = () => (win.webContents.setZoomFactor(1), win.destroy());
    return { webContents: win.webContents, destroy };
  };
  for (const size of ['1078x589', '1078x645']) {
    const win = await page(size, { scene: 'flight', view: 'crew', aboard: '1', open: '2' }, '.crew .mate');
    const { names, dial } = await win.webContents.executeJavaScript(`(() => {
      const box = (e) => e.getBoundingClientRect();
      const names = [...document.querySelectorAll('.crew .mate')].flatMap((m) => {
        const b = m.querySelector('.who b'), n = box(b), pic = m.querySelector('.pic'), p = box(pic);
        const under = getComputedStyle(pic).visibility !== 'hidden' && p.width > 0 && p.right > n.left + 0.5 && p.left < n.right;
        return under || b.scrollWidth > b.clientWidth + 1 ? [b.textContent.trim() + (under ? ' under its picture' : ' cut')] : [];
      });
      const d = box(document.querySelector('.vessel .dial')), body = box(document.querySelector('.vessel .void-panel-b'));
      return { names, dial: [Math.round(d.top), Math.round(d.bottom), Math.round(body.top), Math.round(body.bottom)] };
    })()`);
    check(!names.length, `crew, a mate opened at ${size}: every name whole and clear of its picture`, names);
    check(dial[0] >= dial[2] && dial[1] <= dial[3], `crew, a mate opened at ${size}: the ship's ring inside its panel`, dial);
    win.destroy();
  }
  for (const size of ['1078x589', '1366x712']) {
    const win = await page(size, { scene: 'sheet-far', view: 'crew' }, '[data-cell=far] .tl-v');
    const over = await win.webContents.executeJavaScript(`(() => { const v = document.querySelector('[data-cell=far] .tl-v'), r = document.createRange(); r.selectNodeContents(v);
      const t = r.getBoundingClientRect(), speed = document.querySelector('[data-cell=speed]').getBoundingClientRect(), hero = v.closest('.hero').getBoundingClientRect();
      const beside = speed.top < t.bottom && speed.bottom > t.top && speed.left > t.left;
      return [Math.round(t.right - hero.right), beside ? Math.round(t.right - speed.left) : -1, Math.round(t.right), Math.round(hero.right), Math.round(speed.left), Math.round(speed.top), Math.round(t.bottom)]; })()`);
    check(over[0] <= 0 && over[1] <= 0, `crew in a jump at ${size}: 999,999 km whole and clear of the speed`, over);
    win.destroy();
  }
  for (const size of ['1930x1080', '1078x1225']) {
    const win = await page(size, { scene: 'flight', view: 'cams', room: 'org', rich: '1', tap: '.row.vessel button' }, '.open .col.d');
    const left = await win.webContents.executeJavaScript(`(() => { const d = document.querySelector('.open .col.d'); return Math.round(d.getBoundingClientRect().bottom - d.lastElementChild.getBoundingClientRect().bottom); })()`);
    check(Math.abs(left) <= 1, `a ship opened on cams at ${size}: the side column is filled to its foot`, left);
    win.destroy();
  }
  // Body cams, the same grid. Wall tiles: edges and columns meet, nothing lies on anything, no state is cut.
  const room = { scene: 'flight', view: 'cams', room: 'org', rich: '1', orgs: '2', n: '10' };
  for (const size of ['1078x645', '1078x1225', '1366x768', '1930x1080']) {
    const win = await page(size, room, '.ctile .in');
    const { bad, count } = await win.webContents.executeJavaScript(`(() => {
      const seen = (e) => e && getComputedStyle(e).display !== 'none' && e.getClientRects().length;
      const box = (e) => e.getBoundingClientRect(), bad = [], tiles = [...document.querySelectorAll('.ctile')];
      for (const t of tiles) {
        const name = t.querySelector('header h3').textContent.trim(), grid = t.querySelector('.in'), b = box(grid);
        const at = (e, side) => Math.round(box(e)[side] - b[side]);
        const foot = grid.querySelector('.foot'), side = grid.querySelector('.side'), read = grid.querySelector('.read');
        if (at(side, 'left') !== 14) bad.push(name + ': picture at ' + at(side, 'left'));
        if (seen(foot) && (at(foot, 'left') !== 14 || at(foot, 'right') !== -14)) bad.push(name + ': foot ' + at(foot, 'left') + '/' + at(foot, 'right'));
        if (seen(read) && at(read, 'right') !== -14) bad.push(name + ': readings end at ' + at(read, 'right'));
        const columns = seen(read) && seen(foot) && box(read).left > box(side).right;
        if (columns && Math.abs(at(foot.querySelector('.rest'), 'left') - at(read, 'left')) > 1) bad.push(name + ': foot off the readings column');
        const parts = [...grid.querySelectorAll('.pic, .art, .read .bar, .read .vm, .events p, .foot .kv')].filter(seen);
        for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
          const p = box(parts[i]), q = box(parts[j]);
          if (!parts[i].contains(parts[j]) && Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) bad.push(name + ': ' + parts[i].className + ' on ' + parts[j].className);
        }
        const tag = t.querySelector('header .tag'); if (tag && tag.scrollWidth > tag.clientWidth + 1) bad.push(name + ': state cut');
      }
      // never sideways
      for (const e of document.querySelectorAll('.wallpage .rows, .wallpage .low, .wallpage .wall')) if (e.scrollWidth > e.clientWidth + 1) bad.push(e.className + ' scrolls sideways by ' + (e.scrollWidth - e.clientWidth));
      return { bad, count: tiles.length };
    })()`);
    check(count > 0 && !bad.length, `cams wall at ${size}: ${count} tiles on one grid`, bad);
    win.destroy();
  }
  // One person opened: the columns end on one line, and the last panel of each reaches it.
  for (const size of ['1078x645', '1078x1225', '1366x768', '1930x1080']) {
    for (const who of ['Test_Bo', 'Me_Test', 'Test_Jo']) {
      const win = await page(size, { ...room, tap: `${who === 'Test_Jo' ? '.wallpage nav button:nth-of-type(2)|' : ''}.roll button[title*=${who}]` }, '.open.is-foot');
      const { bad } = await win.webContents.executeJavaScript(`(() => {
        const box = (e) => e.getBoundingClientRect(), open = document.querySelector('.open.is-foot'), bad = [];
        if (!open) return { bad: ['not opened'] };
        const end = box(open).bottom;
        for (const col of open.querySelectorAll(':scope > .col.b, :scope > .col.c')) {
          if (getComputedStyle(col).display === 'contents' || !col.lastElementChild) continue;
          // one above another: only the lower one has to reach the foot
          const me = box(col);
          if ([...open.querySelectorAll(':scope > .col.b, :scope > .col.c')].some((o) => o !== col && box(o).top >= me.bottom - 1 && box(o).left < me.right - 1 && box(o).right > me.left + 1)) continue;
          const last = Math.max(...[...col.children].map((e) => box(e).bottom));
          if (Math.abs(end - last) > 1 && col.scrollHeight <= col.clientHeight + 1) bad.push(col.className + ' ends ' + Math.round(end - last) + ' short');
        }
        // nothing cut by its panel's lower edge
        for (const e of open.querySelectorAll('.vitals .vm, .vitals .beat, .surr .pl')) if (e.getClientRects().length && box(e).bottom > box(e.closest('.void-panel')).bottom + 0.5) bad.push('cut ' + e.className);
        for (const li of open.querySelectorAll('.cb li, .cb .guns li')) if (li.scrollWidth > li.clientWidth + 1) bad.push('name cut: ' + li.textContent.trim());
        return { bad };
      })()`);
      check(!bad.length, `cams, ${who} opened at ${size}: no hole and no cut name`, bad);
      win.destroy();
    }
  }
  // Org cards in every state: one grid. Edges, columns and the lines of a row meet, and nothing lies on anything.
  for (const size of ['1078x645', '1078x1225', '1366x768', '1930x1080']) {
    const win = await page(size, { scene: 'flight', view: 'org', rich: '1', sheet: 'cards', orgs: '1' }, '.cards .card');
    const { edges, lines, over, cut, count } = await win.webContents.executeJavaScript(`(() => {
      const seen = (e) => e && getComputedStyle(e).display !== 'none' && e.getClientRects().length;
      const box = (e) => e.getBoundingClientRect();
      const cards = [...document.querySelectorAll('.cards .card')], rows = {};
      const edges = [], lines = [], over = [], cut = [];
      for (const c of cards) {
        const name = c.querySelector('header h3').textContent.trim(), b = box(c.querySelector('.in')), of = (q) => c.querySelector(q);
        const at = (e, side) => Math.round(box(e)[side] - b[side]);
        const lists = [...c.querySelectorAll('.in > .crew, .in > .job, .in > .left-ship')];
        for (const e of [of('.foot'), ...lists]) if (at(e, 'left') !== 14 || at(e, 'right') !== -14) edges.push(name + ' ' + e.className + ' ' + at(e, 'left') + '/' + at(e, 'right'));
        const left = of('.in > .art') || of('.in > .pic');
        if (!of('.in.tall') && !of('.in.bare') && at(left, 'left') !== 14) edges.push(name + ' picture ' + at(left, 'left'));
        const row = (rows[Math.round(box(c).top)] ||= { foot: new Set(), list: new Set(), read: new Set(), flight: new Set() });
        row.foot.add(Math.round(box(of('.foot')).top));
        const list = of('.in > .crew') || of('.in.cam > .guns-list');
        if (list) row.list.add(Math.round(box(list).top));
        if (seen(of('.read'))) row.read.add(at(of('.read'), 'left'));
        row.flight.add(at(of('.foot .rest'), 'left'));
        const parts = [...c.querySelectorAll('.in > .art img, .in > .art .dial, .in > .pic, .read .bar, .read .vm, .mate, .job, .guns li, .in > .left-ship, .foot .kv')].filter(seen);
        for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
          if (parts[i].contains(parts[j]) || parts[j].contains(parts[i])) continue;
          const p = box(parts[i]), q = box(parts[j]);
          if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) over.push(name + ': ' + parts[i].className + ' on ' + parts[j].className);
        }
        for (const p of parts) { const r = box(p); if (r.bottom > box(c).bottom + 0.5 || r.right > box(c).right + 0.5 || r.height < 2) cut.push(name + ': ' + p.className + ' out'); }
        const tag = of('header .tag'); if (tag && tag.scrollWidth > tag.clientWidth + 1) cut.push(name + ': state cut');
        const ship = of('.in > .left-ship'); if (ship && !(box(ship.querySelector('b')).width > 20)) cut.push(name + ': last ship without its name');
      }
      for (const [top, r] of Object.entries(rows)) for (const [k, v] of Object.entries(r)) if (v.size > 1) lines.push(top + ' ' + k + ' ' + [...v].join(','));
      const of = (n) => cards.find((c) => c.querySelector('header h3').textContent.trim() === n);
      // the fullest case: a camera, three guns and the last ship, all there
      const full = of('Test_Cam_Guns_Ship');
      if (full.querySelectorAll('.guns li').length !== 3) cut.push('camera, guns, last ship: ' + full.querySelectorAll('.guns li').length + ' of 3 guns');
      // the kind of a gun wraps out of sight when it does not fit: here both words do, beside "In hand"
      for (const b of full.querySelectorAll('.guns b')) if (b.querySelector('i') && b.querySelector('i').getBoundingClientRect().top > b.getBoundingClientRect().top + 8) cut.push('gun name shortened: ' + b.textContent.trim());
      // every gun stays inside its own line of the list, "In hand" included
      for (const li of full.querySelectorAll('.guns li')) for (const e of li.children) if (e.getBoundingClientRect().bottom > li.getBoundingClientRect().bottom + 1.5) cut.push('gun line spills: ' + e.textContent.trim());
      // a shared contract has its line, on a person and on a ship, and nobody else has one
      const jobs = cards.filter((c) => c.querySelector('.job')).map((c) => c.querySelector('header h3').textContent.trim()).sort();
      if (jobs.join() !== 'Cutlass Black,Test_Contract') cut.push('contract on: ' + jobs.join());
      for (const c of cards) {
        const job = c.querySelector('.job'), last = [...c.querySelectorAll('.mate, .guns li')].pop();
        if (job && last && Math.abs(box(job).top - box(last).bottom) > 2.5) cut.push(c.querySelector('header h3').textContent.trim() + ': ' + Math.round(box(job).top - box(last).bottom) + ' px above the contract');
      }
      return { edges, lines, over: over.slice(0, 6), cut: cut.slice(0, 6), count: cards.length };
    })()`);
    check(count > 10 && !edges.length, `org cards at ${size}: everything at one inset`, edges.slice(0, 6));
    check(!lines.length, `org cards at ${size}: the cards of a row share their lines and columns`, lines.slice(0, 6));
    check(!over.length && !cut.length, `org cards at ${size}: nothing lies on anything, nothing is cut away`, { over, cut });
    win.destroy();
  }
  // Tall cards: a picture with nothing beside it stands in the middle of its place, and three readings share a line.
  for (const [name, query] of [['eight aboard', { rich: '1', aboard: '1', mates: '8' }], ['two people', { rich: '1', orgs: '2', n: '2' }]]) {
    const win = await page('1930x1024', { scene: 'flight', view: 'org', ...query }, '.cards .card');
    const off = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.in.tall.bare')].map((i) => { const p = i.querySelector('.pic').getBoundingClientRect(), f = i.querySelector('.foot').getBoundingClientRect(), t = i.getBoundingClientRect(); return Math.round((p.top - t.top) - (f.top - p.bottom)); })`);
    check(off.every((d) => Math.abs(d) <= 3), `org, ${name}: a picture alone is in the middle of its place`, off);
    win.destroy();
  }
  {
    const win = await page('1078x1169', { scene: 'flight', view: 'party', rich: '1' }, '.cards .card');
    const tops = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.in.tall.three')].map((i) => new Set([...i.querySelectorAll('.read .vm')].map((v) => Math.round(v.getBoundingClientRect().top))).size)`);
    check(tops.length && tops.every((n) => n === 1), 'party, tall: three readings in one line', tops);
    win.destroy();
  }
  // The gear split with frames arriving ten times a second: it must come and go about a second after the gear.
  for (const start of ['up', 'down']) {
    const win = new BrowserWindow({ show: false, width: 704, height: 445, useContentSize: true, webPreferences: { backgroundThrottling: false } });
    await win.loadFile(PAGE, { query: { scene: 'flight', panel: 'flight', tile: '688x429', play: '10', gear: start } });
    const split = () => win.webContents.executeJavaScript(`!!document.querySelector('[data-cell=ground] .tl-v')`);
    for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel')`)); i++) await sleep(50);
    await sleep(2500);
    check((await split()) === (start === 'down'), `flight, frames running, gear ${start} from the start: ${start === 'down' ? 'split' : 'one reading'}`);
    for (const gear of start === 'up' ? ['down', 'up'] : ['up']) {
      await win.webContents.executeJavaScript(`window.__gear = '${gear}'`);
      await sleep(2500);
      check((await split()) === (gear === 'down'), `flight, frames running, then gear ${gear}: ${gear === 'down' ? 'split' : 'one reading'}`);
    }
    win.destroy();
  }
  for (const [scene, must] of Object.entries(FLIGHT)) {
    for (const size of FLIGHT_SIZES) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene, panel: 'flight', tile: size } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel')`)); i++) await sleep(50);
      await sleep(500);
      const { cut, missing } = await win.webContents.executeJavaScript(look(must));
      // nothing drawn may need scrolling to be seen, and no value may end in dots
      const short = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.tl-panel .fw, .tl-panel .cells dd')].filter((e) => e.scrollHeight > e.clientHeight + 1 && e.matches('.fw') || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 30))`);
      check(!cut.length && !missing.length && !short.length, `flight, ${scene} at ${size}: every reading whole and in place`, { cut, missing, short });
      win.destroy();
    }
  }
  // Ship with very many seats: the figures stay inside their box.
  for (const scene of ['seats-idris', 'seats-idrism', 'seats-mauler', 'seats-javelin', 'seats-carrack']) {
    for (const size of ['490x368', '490x300', '685x539', '486x352', '396x202']) {
      const [width, height] = size.split('x').map(Number);
      const win = new BrowserWindow({ show: false, width: width + 16, height: height + 16, useContentSize: true, webPreferences: { backgroundThrottling: false } });
      await win.loadFile(PAGE, { query: { scene, panel: 'ship', tile: size } });
      for (let i = 0; i < 100 && !(await win.webContents.executeJavaScript(`!!document.querySelector('.tl-panel .info')`)); i++) await sleep(50);
      await sleep(700);
      const out = await win.webContents.executeJavaScript(`(() => {
        const box = document.querySelector('.tl-panel .sw').getBoundingClientRect();
        const cut = [...document.querySelectorAll('.counts b')].filter((e) => e.getBoundingClientRect().height && e.scrollWidth > e.clientWidth).map((e) => e.textContent);
        return cut.concat([...document.querySelectorAll('.totals, .sides, .counts, .counts li')].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && (r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.right > box.right + 1); }).map((e) => e.className || e.textContent));
      })()`);
      check(!out.length, `${scene} at ${size}: the figures stay in their box`, out);
      win.destroy();
    }
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
