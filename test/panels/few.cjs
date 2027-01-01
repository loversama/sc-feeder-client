/**
 * Org and Party with one to three made-up people in a real (hidden) Electron window: what is the same kind lines up
 * across them, panels don't overlap or leave their column, and nothing inside one scrolls but the timeline.
 *
 *   npm run test:panels        SHOTS=<folder>: a picture of every case
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const PAGE = path.join(process.env.PAGES || path.join(__dirname, '.out'), 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SIZES = process.env.SIZES?.split(',') ?? ['1806x1241', '1280x842', '1366x768', '1078x645', '1078x1225', '1913x714', '420x600'];
const SETS = process.env.SETS?.split(',') ?? ['f1s', 'f1f', 'f1n', 'f1c', 'f1j', 'f2', 'f2n', 'f2s', 'f2l', 'f2c', 'f2h', 'o2n', 'f3', 'f3n', 'f3l', 'f3c', 'f4', 'f1i'];
let failures = 0, windows = 0;
// real figures need WebGL: drawn by the processor, the graphics card stays untouched
if (process.env.MODELS) for (const [k, v] of [['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader']]) app.commandLine.appendSwitch(k, v);

const MEASURE = `(() => {
  const r = (e) => e.getBoundingClientRect();
  const bad = [];
  const blocks = [...document.querySelectorAll('.ov [data-test=wall-few] > .blk')];
  const what = (b) => b.dataset.unit + ':' + b.dataset.kind;
  const scroll = document.querySelector('.ov .scroll');
  for (const b of blocks) {
    for (const e of b.querySelectorAll('*')) {
      const s = getComputedStyle(e);
      if (e.closest('svg') || e.closest('.list')) continue;
      const by = ['auto', 'scroll'];
      if (s.textOverflow === 'ellipsis' && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.matches('header *, h3')) bad.push('cut ' + what(b) + ' ' + e.textContent.trim().slice(0, 30) + ' ' + e.scrollWidth + '>' + e.clientWidth + ' in ' + Math.round(r(b).width));
      if ((by.includes(s.overflowY) && e.scrollHeight > e.clientHeight) || (by.includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1)) bad.push('scrolls ' + what(b) + ' .' + e.className);
    }
  }
  for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
    const a = r(blocks[i]), b = r(blocks[j]);
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push('overlap ' + what(blocks[i]) + ' ' + what(blocks[j]));
  }
  // a window too low for the panels: one packed card each, the page stands still and nothing in a card is cut off
  const cards = [...document.querySelectorAll('.ov [data-test=wall-few] > .card')];
  for (const c of cards) {
    const box = r(c);
    for (const e of c.querySelectorAll('*')) {
      if (e.closest('svg') || e.closest('.lines') || !e.getClientRects().length || getComputedStyle(e).position === 'absolute') continue;
      const s = getComputedStyle(e), b = r(e), name = c.dataset.unit + ' ' + (e.className || e.tagName) + ' "' + e.textContent.trim().slice(0, 24) + '"';
      if (b.height && (b.bottom > box.bottom + 1 || b.right > box.right + 1)) bad.push('outside ' + name);
      if (e.scrollHeight > e.clientHeight + 1 && e.clientHeight && s.overflowY !== 'visible' && !e.matches('header *, h3')) bad.push('clipped ' + name + ' ' + e.scrollHeight + '>' + e.clientHeight);
      if (s.textOverflow === 'ellipsis' && e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !e.matches('header *, h3')) bad.push('cut ' + name);
    }
  }
  if (cards.length && scroll.scrollHeight > scroll.clientHeight + 1) bad.push('page scrolls ' + (scroll.scrollHeight - scroll.clientHeight));
  if (scroll.scrollWidth > scroll.clientWidth + 1) bad.push('page scrolls sideways');
  // without a picture the name is a low strip, never a grey box (28 px of header, at most 90 under it)
  const dark = new Set(blocks.filter((b) => b.dataset.kind === 'cam' && b.querySelector('[aria-label="No signal"]')).map((b) => b.dataset.unit));
  for (const b of blocks) if (b.dataset.kind === 'cam' && b.querySelector('[aria-label="No signal"]') && r(b).height > 119) bad.push('grey box ' + what(b) + ' ' + Math.round(r(b).height));
  // a ring's number stands inside it, and its name is whole
  for (const ring of document.querySelectorAll('.ov [data-test=wall-few] .vm-ring')) {
    if (!ring.getClientRects().length) continue;
    const dial = r(ring.querySelector('.dial')), n = r(ring.querySelector('.mid b')), word = ring.querySelector('.w');
    if (n.width > dial.width * 0.8) bad.push('number over ring ' + Math.round(n.width) + ' in ' + Math.round(dial.width));
    if (word && word.scrollWidth > word.clientWidth + 1) bad.push('cut ring name ' + word.textContent);
  }
  // no line of the body's readings lies on another
  for (const b of blocks) {
    const lines = [...b.querySelectorAll('.vm-row')].filter((e) => e.getClientRects().length).map(r);
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], c = lines[j];
      if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 1 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 1) bad.push('readings overprint ' + what(b));
    }
  }
  // one foot for all
  const feet = [...new Set(blocks.map((b) => b.dataset.unit))].map((u) => Math.round(Math.max(...blocks.filter((b) => b.dataset.unit === u).map((b) => r(b).bottom))));
  const sideBySide = new Set(blocks.map((b) => b.dataset.unit + ':' + Math.round(r(blocks.find((x) => x.dataset.unit === b.dataset.unit)).top))).size === feet.length && new Set(blocks.map((b) => Math.round(r(blocks.find((x) => x.dataset.unit === b.dataset.unit)).top))).size === 1;
  if (sideBySide && Math.max(...feet) - Math.min(...feet) > 1) bad.push('feet differ ' + feet.join(' '));
  // side by side: the same kind starts on one line and is as high
  const units = [...new Set(blocks.map((b) => b.dataset.unit))];
  const lefts = units.map((u) => Math.min(...blocks.filter((b) => b.dataset.unit === u).map((b) => r(b).left)));
  if (new Set(lefts.map(Math.round)).size === units.length && units.length > 1) {
    for (const kind of ['cam', 'vitals', 'ship', 'flight', 'weapons', 'fuel', 'systems', 'foot']) {
      const first = units.filter((u) => !(dark.size && dark.size < units.length && (kind === 'cam' || kind === 'vitals'))).map((u) => blocks.find((b) => b.dataset.unit === u && b.dataset.kind === kind)).filter(Boolean).map(r);
      const last = units.map((u) => Math.max(...blocks.filter((b) => b.dataset.unit === u && b.dataset.kind !== 'foot').map((b) => r(b).bottom)));
      if (first.some((a, i) => Math.abs(a.top - first[0].top) > 1 || (Math.abs(a.height - first[0].height) > 1 && !last.some((y) => Math.abs(a.bottom - y) < 2 || Math.abs(first[0].bottom - y) < 2)))) bad.push('not in line: ' + kind + ' ' + first.map((a) => Math.round(a.top) + '/' + Math.round(a.height)).join(' '));
    }
    const gear = blocks.filter((b) => b.dataset.kind === 'gear'), ship = blocks.filter((b) => b.dataset.kind === 'ship');
    if (gear.length && ship.length && gear.some((g) => Math.abs(r(g).top - r(ship[0]).top) > 1)) bad.push('not in line: figure and ship');
  }
  // everybody listed has their name and their vitals (all of these share them), in every size
  const top = scroll.getBoundingClientRect().top;
  for (const unit of new Set(blocks.map((b) => b.dataset.unit))) {
    const own = blocks.filter((b) => b.dataset.unit === unit);
    for (const kind of ['cam', 'vitals']) {
      const found = own.filter((b) => b.dataset.kind === kind);
      if (!found.length) bad.push('no ' + kind + ' for ' + unit);
      for (const b of found) if (r(b).height < (kind === 'cam' ? 50 : 110) || r(b).width < 150) bad.push('too small: ' + kind + ' ' + Math.round(r(b).width) + 'x' + Math.round(r(b).height));
    }
  }
  // the first ones stand in the first view, where the window has any height
  if (scroll.clientHeight >= 400) for (const b of blocks) if ((b.dataset.kind === 'cam' || b.dataset.kind === 'vitals') && b.dataset.unit === '0' && r(b).bottom > top + scroll.clientHeight + 1) bad.push('below the first view: ' + what(b));
  // nothing ends below its own panel
  for (const b of blocks) if (b.dataset.kind !== 'log') for (const e of b.querySelectorAll('*')) {
    if (e.childElementCount || e.closest('svg, .list') || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue;
    const box = r(e);
    if (box.height && box.bottom > r(b).bottom + 0.5) { bad.push('cut below: ' + what(b) + ' .' + e.className); break; }
  }
  return { bad, blocks: blocks.length || cards.length, over: scroll.scrollHeight - scroll.clientHeight, kinds: blocks.map(what) };
})()`;

// real models answer only a page that came over http
let port;
function served() {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
  port ??= new Promise((done) => {
    const root = path.dirname(PAGE);
    const server = require('node:http').createServer((q, r) => {
      const file = path.join(root, path.normalize(q.url.split('?')[0]));
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return r.writeHead(404).end();
      r.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
    }).listen(0, '127.0.0.1', () => done(server.address().port));
  });
  return port;
}

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  for (const size of SIZES) for (const set of (process.env.SETS ? process.env.SETS.split(',') : SETS)) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: false, width, height: height - 55, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true, partition: `few${windows++}` } });
    win.setContentSize(width, height - 55);
    const query = { scene: 'flight', rich: '1', still: '1', view: set.startsWith('o') ? 'org' : 'party', set };
    if (process.env.MODELS) query.models = process.env.MODELS;
    if (process.env.MODELS) await win.loadURL(`http://127.0.0.1:${await served()}/index.html?${new URLSearchParams(query)}`);
    else await win.loadFile(PAGE, { query });
    const run = (js) => win.webContents.executeJavaScript(js);
    if (process.env.LOG) win.webContents.on('console-message', (e, level, message) => console.log('  console:', String(message ?? e.message).slice(0, 300)));
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector('.ov [data-test=wall-few] > .blk, .ov [data-test=wall-few] > .card, .ov .cell > *, .ov [data-test=wall-foot] .open')`)); i++) await sleep(100);
    // the speed graph needs ten seconds of speed
    await sleep(Number(process.env.WAIT) || 2500);
    if (process.env.EVAL) console.log(await run(process.env.EVAL));
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${set}-${size}.png`), (await win.webContents.capturePage()).toPNG());
    const got = await run(MEASURE);
    // four keep the long panels, unless the window is too low for those: then a card each
    const wanted = set === 'f4' ? got.blocks === 0 || got.blocks === 4 : got.blocks > 0;
    const ok = wanted && !got.bad.length;
    if (!ok) failures++;
    console.log(`${ok ? 'ok' : 'not ok'} - ${set} at ${size}: ${got.blocks} panels${got.over > 1 ? `, page scrolls ${got.over}px` : ''}${ok ? '' : ` ${JSON.stringify(got.bad.slice(0, 6))}`}`);
    if (process.env.KINDS) console.log('  ', got.kinds.join(' '));
    win.destroy();
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
