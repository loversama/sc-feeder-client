/**
 * A theme only dresses the pages. Each page is drawn once in Default, then the test themes are put on it without
 * loading it again:
 *  - nothing moved: every panel, value, bar, key and picture keeps its place and size (half a pixel);
 *    a panel title may start and end elsewhere in its title row, never outside it;
 *  - nothing missing: the same words and values are on the page;
 *  - nothing violet left in the kill feed in the garish theme: what stays violet is written into the code.
 *  - a maker's theme has letters of its own, wider or narrower. Allowed there: a row of a scrolling list may need fewer
 *    lines (never more), a bar beside a word may differ by 12 px, a header key by 4 px, the small boxes beside the place
 *    may start elsewhere, a word may sit a little higher or lower in its line. Never: a panel, ring, key, lamp or
 *    picture that moves, a word newly cut, a new scrollbar, two texts that now overlap.
 *  - where a maker stands hull and shields, or the four sides, upright (shared/themes/charts.ts), that group is looked at
 *    by itself: the same column and the same foot, inside its panel, nothing cut, no two texts on each other.
 *  - approved for these makers by name (OWN below), nothing else: their own compass circle, wide letters beside a bar,
 *    lines drawn behind a panel, the words at the fields around the ship.
 * Draws with the telemetry and feed previews; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const makers = path.join(__dirname, '.out-themes/makers');
execFileSync('node', [path.join(__dirname, '../../scripts/themes/build.mjs'), makers, '--embed']);
const THEMES = [
  ...require('./.out-themes/themes-css.cjs').THEMES,
  ...fs.readdirSync(makers).filter((f) => f.endsWith('.css')).map((f) => ({ id: f.slice(0, -4), css: fs.readFileSync(path.join(makers, f), 'utf8'), letters: true })),
];

/** What Nathan has approved for single makers. Everything not named here is held to the same rule as all others. */
const OWN = {
  // the four letters of the compass run on a circle of their own, further in: up to 9 % of the dial
  letters: ['misc', 'mirai', 'banu'],
  // letters much narrower or wider than Default's: the bar beside a word fills what they leave
  bars: { anvil: 30, drake: 30, origin: 34, rsi: 30 },
};
/** A short look while drawing: ONLY=drake,aopoa AT=1280x842,420x600 PAGE=log. */
const asked = (name) => (process.env[name] ? process.env[name].split(',') : null);
const wanted = (name, value) => !asked(name) || asked(name).includes(value);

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
// a small party in a low window: one card each instead of the long panels
const FEW = [['f3', 1280, 842], ['f4', 1078, 645]].map(([set, w, h]) => ({ name: `party ${set}`, dir: '.out', query: { scene: 'flight', rich: '1', still: '1', view: 'party', set }, size: [w, h] }));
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
  /** The part of a text that can be seen; none when it is scrolled away or runs over several lines. */
  const seenPart = (e) => {
    if (e.getClientRects().length !== 1) return null;
    let { left, top, right, bottom } = e.getBoundingClientRect();
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const c = getComputedStyle(p); if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
      const q = p.getBoundingClientRect(); left = Math.max(left, q.left); top = Math.max(top, q.top); right = Math.min(right, q.right); bottom = Math.min(bottom, q.bottom);
    }
    return right - left > 2 && bottom - top > 2 ? [left, top, right - left, bottom - top] : null;
  };
  const rolls = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY);
  const rowOf = (e) => { const r = e.closest('.story, .activity-item, li'); if (!r || !r.querySelector('.tx, .sentence, .title, .line-text')) return null; for (let p = r.parentElement; p; p = p.parentElement) if (rolls(p)) return r; return r.matches('li') ? null : r; };
  for (const e of document.querySelectorAll('body *')) {
    if (!seen(e)) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    // a theme's own ornament is not a value: its mark and pattern may change shape
    if (e.closest('svg') && e.tagName !== 'svg') { if (own && !e.matches('.scope .word')) words.push(own); continue; }
    if (e.matches('.th-mark, .th-pattern')) continue;
    // drawn by a maker behind the dial or the panel: nothing Default has
    if (e.matches('svg[data-own]')) continue;
    if (own && !e.matches('.total .full')) words.push(own);
    const r = e.getBoundingClientRect();
    const head = e.closest('.th-title')?.closest('.th-head')?.getBoundingClientRect();
    boxes.push({ up: e.closest('.sw .totals') ? 'columns' : e.closest('.sw .sides') ? 'uprights' : '', group: e.matches('.sw > .info > .totals, .sw > .info > .sides'), what: e.tagName + '.' + (e.getAttribute('class') || ''), own: !!own, cut: !!own && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible', hard: e.matches('.tl-panel, .void-panel, .story, .rail, .rail button, .tick:not(label), .ticker, .scope, .hero, .lamp, .tl-rows, .tl-cells, .bar, img'), text: e.children.length === 0 && own ? own : '', part: e.children.length === 0 && own ? seenPart(e) : null, over: rolls(e) ? e.scrollHeight - e.clientHeight : 0, bare: !own && !e.children.length && e.matches('i, span'), scrolls: rolls(e) && e.scrollHeight > e.clientHeight + 1, bar: e.matches('.tl-bar'), arm: e.matches('.arm b') ? e.closest('.scope').getBoundingClientRect().width : 0, small: !!e.closest('.brief'), shows: e.matches('.tl-bar') ? seenPart(e) : null, listed: !!e.closest('.brief .body'), rest: e.matches('.brief .lines, .brief .hold, .brief .hold > .tl-panel, .brief .hold > .tl-panel > .in'), ring: e.matches('.scope') && !e.closest('.sw'), line: e.closest('.ticker') && e !== e.closest('.ticker') ? e.closest('.ticker').getBoundingClientRect().bottom : 0, spill: e.matches('.brief, .brief .side, .brief .top, .guns b') ? e.scrollHeight - e.clientHeight : 0, key: e.matches('.rail button'), side: e.matches('.tl-cells.facts'), row: rowOf(e) === e ? 'row' : rowOf(e) ? 'in' : e.querySelector('.story, .activity-item, li .tx') ? 'around' : '', title: !!head, out: !!head && (r.x < head.x - 0.5 || r.right > head.right + 0.5), box: [r.x, r.y, r.width, r.height] });
  }
  const tall = (q) => { const b = document.querySelector(q); return !!b && b.getBoundingClientRect().height > 12; };
  const upright = [tall('.columns .total .tl-bar') && 'columns', tall('.uprights .sides .tl-bar') && 'uprights'].filter(Boolean);
  const panel = document.querySelector('.sw')?.getBoundingClientRect();
  return { boxes, words, upright, panel: panel && [panel.left, panel.top, panel.right, panel.bottom] };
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

/** Pairs of texts that lie on each other by more than a letter's rim. */
function overlaps(boxes) {
  const t = boxes.map((b, i) => ({ i, box: b.part })).filter((b) => b.box);
  const found = new Set();
  t.forEach((p, n) => { for (const q of t.slice(n + 1)) {
    const w = Math.min(p.box[0] + p.box[2], q.box[0] + q.box[2]) - Math.max(p.box[0], q.box[0]);
    const h = Math.min(p.box[1] + p.box[3], q.box[1] + q.box[3]) - Math.max(p.box[1], q.box[1]);
    if (w > 3 && h > 5) found.add(`${p.i}/${q.i}`);
  } });
  return found;
}

/** What is wrong with one element under a maker's letters, or ''. */
function wrong(was, now, theme) {
  const [dx, dy, dw, dh] = was.box.map((v, k) => now.box[k] - v);
  const right = Math.abs(dx + dw), side = Math.max(Math.abs(dx), Math.abs(dw)); let up = Math.max(Math.abs(dy), Math.abs(dh));
  if (now.cut && !was.cut && !was.title) return 'cut';
  if (now.scrolls && !was.scrolls) return `a new scrollbar (${now.over} px, before ${was.over})`;
  if (now.spill > was.spill + 1) return `runs out of its box by ${now.spill} px`;
  // the line of latest events holds as many as fit: one more may come into sight, none may go
  if (was.line && was.box[1] > was.line - 14) return '';
  if (was.line && now.box[1] > now.line - 14) return 'out of sight';
  if (was.arm && OWN.letters.includes(theme)) return Math.hypot(dx + dw / 2, dy + dh / 2) > was.arm * 0.09 ? 'off its circle' : '';
  // a small party's card: gear and guns stand in the middle of their box, so they move with the number of lines
  if (was.listed && !was.hard) return side > 24 ? 'moved sideways' : '';
  // its timeline takes what the lines above leave
  if (was.rest) return up > 6 || side > 0.5 ? 'moved' : '';
  if (was.small || was.ring) up = up <= 1.5 ? 0 : up;
  if (was.row === 'row') return was.small && dy <= 1.5 && dh <= 0.5 ? '' : dh > 0.5 ? 'taller' : dy > 0.5 ? 'pushed down' : side > 0.5 ? 'moved sideways' : '';
  if (was.row === 'in') return '';
  if (was.row === 'around' && !was.hard) return dh > 0.5 ? 'taller' : '';
  if (was.bar) return up > 0.5 || side > (OWN.bars[theme] ?? 12) ? 'moved' : '';
  // 4 px, and the fractions two neighbours share
  if (was.key) return up > 0.5 || side > 4.9 ? 'moved' : '';
  if (was.side) return up > 0.5 || right > 0.5 ? 'moved' : '';
  if (was.hard) return up > 0.5 || side > 0.5 ? 'moved' : '';
  // ornament without a word changes its shape, a word its height: the middle of the line stays
  return Math.abs(dy + dh / 2) > (was.bare ? 6 : 3) ? 'off its line' : '';
}

/** A group a maker stands upright: what is wrong with it. */
function standing(a, b, kind) {
  const was = a.boxes.find((x) => x.group && x.up === kind), now = b.boxes.find((x) => x.group && x.up === kind), mine = b.boxes.filter((x) => x.up === kind);
  const [l, t, r, bottom] = b.panel, foot = (x) => x.box[1] + x.box[3], found = [];
  if (Math.abs(was.box[0] - now.box[0]) > 0.5 || Math.abs(was.box[2] - now.box[2]) > 0.5 || Math.abs(foot(was) - foot(now)) > 4) found.push(`${kind} not in their place: ${was.box.map(Math.round)} -> ${now.box.map(Math.round)}`);
  for (const x of mine) if (x.cut || x.box[0] < l - 4 || x.box[1] < t - 0.5 || x.box[0] + x.box[2] > r + 4 || foot(x) > bottom + 0.5) found.push(`${kind}: ${x.what} "${x.text ?? ''}" cut or outside: ${x.box.map(Math.round)}`);
  if (overlaps(mine).size) found.push(`${kind}: two texts lie on each other`);
  return found;
}

function moved(a, b, letters, theme) {
  if (letters && b.upright.length) {
    const rest = (look) => ({ ...look, upright: [], boxes: look.boxes.filter((x) => !b.upright.includes(x.up)) });
    return [...b.upright.flatMap((kind) => standing(a, b, kind)), ...moved(rest(a), rest(b), letters, theme)];
  }
  if (a.boxes.length !== b.boxes.length) return [`${a.boxes.length} elements, then ${b.boxes.length}`];
  const found = a.boxes.flatMap((was, i) => {
    const now = b.boxes[i];
    const say = (why) => [`${was.what}${was.text ? ` "${was.text.slice(0, 24)}"` : ''} ${why}: ${was.box.map(Math.round)} -> ${now.box.map(Math.round)}`];
    if (now.out && !was.out) return say('outside its title row');
    if (letters) { const why = wrong(was, now, theme); return why ? say(why) : []; }
    const off = was.box.map((v, k) => Math.abs(v - now.box[k]));
    // where a title starts and ends follows its mark; its line and height do not
    if (was.title) off[0] = off[2] = 0;
    return Math.max(...off) > 0.5 ? say('moved') : [];
  });
  const barsOver = (look) => new Set(look.boxes.flatMap((bar, i) => (bar.shows ? look.boxes.flatMap((t, k) => (t.part && Math.min(bar.shows[0] + bar.shows[2], t.part[0] + t.part[2]) - Math.max(bar.shows[0], t.part[0]) > 1 && Math.min(bar.shows[1] + bar.shows[3], t.part[1] + t.part[3]) - Math.max(bar.shows[1], t.part[1]) > 2 ? [`${i}/${k}`] : [])) : [])));
  const lay = barsOver(a);
  for (const p of barsOver(b)) if (!lay.has(p)) { const [x, y] = p.split('/').map((n) => b.boxes[n]); found.push(`bar lies on "${y.text.slice(0, 24)}": ${x.box.map(Math.round)} and ${y.box.map(Math.round)}`); }
  const before = overlaps(a.boxes);
  for (const p of overlaps(b.boxes)) if (!before.has(p)) { const [x, y] = p.split('/').map((n) => b.boxes[n]); found.push(`"${x.text.slice(0, 24)}" lies on "${y.text.slice(0, 24)}": ${x.box.map(Math.round)} and ${y.box.map(Math.round)}`); }
  return found;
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
  for (const theme of THEMES.filter((t) => wanted('ONLY', t.id))) {
    const key = await win.webContents.insertCSS(theme.css);
    await run(`document.documentElement.dataset.theme = ${JSON.stringify(theme.id)}; window.dispatchEvent(new Event('voidlog:theme')); document.fonts.ready.then(() => 1)`);
    await sleep(250);
    const dressed = await run(LOOK);
    const off = moved(plain, dressed, theme.letters, theme.id);
    check(!off.length, `${label}, ${theme.id}: nothing moved`, off);
    const gone = plain.words.filter((w, i) => dressed.words[i] !== w);
    check(dressed.words.length === plain.words.length && !gone.length, `${label}, ${theme.id}: nothing missing`, gone.slice(0, 5));
    if (theme.id === 'test-garish' && page.dir === '.out-feed') {
      const violet = await run(VIOLET);
      check(!violet.length, `${label}, ${theme.id}: nothing violet left`, violet.slice(0, 8));
    }
    await win.webContents.removeInsertedCSS(key);
    await run("delete document.documentElement.dataset.theme; window.dispatchEvent(new Event('voidlog:theme'))");
  }
  win.destroy();
}

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  for (const page of PAGES.filter((p) => wanted('PAGE', p.name))) for (const size of SIZES.filter((s) => wanted('AT', s.join('x')))) await dress(page, size);
  for (const page of [...FEW, ...FEED].filter((p) => wanted('PAGE', p.name) && wanted('AT', p.size.join('x')))) await dress(page, page.size);
  console.log(failures ? `${failures} checks failed` : 'themes: all checks passed');
  app.exit(failures ? 1 : 0);
});
