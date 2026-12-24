/**
 * The Org and Party pages in a real (hidden) Electron window, with made-up people (&set=, scripts/telemetry-preview/people.ts):
 * which way a page scrolls at each size, that no panel moves because of an event, what a change of place or of sharing
 * does, what the small form asks for, and that nothing the page had before is gone.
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

let windows = 0;
/** A window of the app at `size` (the app's own bar takes 55 px of it), with nothing remembered. */
async function open(size, query) {
  const [width, height] = size.split('x').map(Number);
  const win = new BrowserWindow({ show: false, width, height: height - 55, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true, partition: `wall${windows++}` } });
  win.setContentSize(width, height - 55);
  await win.loadFile(PAGE, { query: { scene: 'flight', rich: '1', still: '1', ...query } });
  const run = (js) => win.webContents.executeJavaScript(js);
  for (let i = 0; i < 100 && !(await run(`!!document.querySelector('.ov .cell > *, .ov .small > *, .ov [data-test=wall-few] > .blk')`)); i++) await sleep(100);
  await sleep(1500);
  return { win, run };
}

/** Which ways the list scrolls, and the boxes of its panels in the order of the page. */
const LOOK = `(() => {
  const s = document.querySelector('.ov .scroll');
  const cells = [...document.querySelectorAll('.ov .cell, .ov .small > *')];
  const name = (c) => c.querySelector('header .ttl, header h3')?.textContent.trim() ?? '';
  return {
    down: s.scrollHeight > s.clientHeight + 1, side: s.scrollWidth > s.clientWidth + 1,
    boxes: cells.map((c) => { const r = c.getBoundingClientRect(); return [name(c), Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(' '); }),
    names: cells.map(name), filled: cells.filter((c) => c.childElementCount).length,
    area: [s.clientWidth, s.clientHeight],
  };
})()`;

/**
 * Where a figure or a ship stands beside rows: how far its visible top is from the top of the first row. A still
 * picture is cut to the figure, so its visible top is where the picture itself lies in its box. The test has no
 * models: there a figure is its box, which has to say that the picture goes to its top (--fig-at).
 */
const BESIDE = `[...document.querySelectorAll('.ov .sm, .ov .pp')].flatMap((p) => {
  const art = p.querySelector('.art img') ?? p.querySelector('.art .fig') ?? (p.classList.contains('sm') ? p.querySelector('.art svg') : null);
  const rows = p.classList.contains('sm') ? p.querySelector('.one, ul') : p.querySelector('.pulse') || p.querySelector('.vit');
  if (!art || !rows) return [];
  const a = art.getBoundingClientRect(), b = rows.getBoundingClientRect();
  if (!a.height || b.left < a.right - 2) return [];
  let top = a.top;
  if (art.matches('.fig') && getComputedStyle(art).getPropertyValue('--fig-at').trim() !== '50% 0') top = a.top + a.height / 2;
  if (art.naturalWidth) top += (a.height - art.naturalHeight * Math.min(a.width / art.naturalWidth, a.height / art.naturalHeight)) * (parseFloat(getComputedStyle(art).objectPosition.split(' ')[1]) / 100);
  return [[p.querySelector('header .ttl, header h3')?.textContent.trim() ?? '', Math.round(top - b.top)]];
})`;

/** Figures that don't say their picture goes to the top: heads in neighbouring panels would not be on one line. */
const LOW = `[...document.querySelectorAll('.ov .art .fig')].filter((f) => getComputedStyle(f).getPropertyValue('--fig-at').trim() !== '50% 0').map((f) => f.closest('.sm, .pp').querySelector('header .ttl, header h3')?.textContent.trim())`;

/** Panels with their size; size, set, panels, which way it scrolls. */
const SIZES = [
  // one to three people have their own layout: few.cjs
  ['1280x842', 'p5', 5, ''], ['1280x842', 'p8', 8, 'down'], ['1280x842', 'one', 1, ''], ['1280x842', 'two', 2, ''],
  ['1913x1000', 'p5', 5, ''], ['2000x1347', 'p8', 8, ''], ['1078x1225', 'p8', 8, 'down'], ['1078x1225', 'one', 1, ''],
  ['2560x720', 'p8', 8, 'side'], ['2560x720', 'two', 2, ''],
];

/** The made-up org changes, and says so again. */
const change = (js) => `(() => { const made = window.__wall.made, of = (n) => made.find((m) => m.name === n); ${js}; window.__wall.push(); })()`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  let beside = 0;
  const level = async (run, what) => {
    const got = await run(BESIDE);
    beside += got.length;
    const off = got.filter(([, d]) => Math.abs(d) > 4);
    check(!off.length, `${what}: a figure beside rows starts level with the first row`, off);
    const low = await run(LOW);
    check(!low.length, `${what}: every figure starts at the top of its place`, low);
  };
  for (const [size, set, panels, way] of SIZES) {
    const { win, run } = await open(size, { view: 'party', set });
    const got = await run(LOOK);
    check(got.boxes.length === panels && got.down === (way === 'down') && got.side === (way === 'side'), `party, ${set} at ${size}: ${panels} panels, ${way ? `scrolls ${way === 'down' ? 'down' : 'sideways'} only` : 'no scrolling'}`, got);
    await level(run, `party, ${set} at ${size}`);
    if (set === 'p8' && way === 'side') {
      const left = await run(`new Promise((done) => { const s = document.querySelector('.ov .scroll'); s.dispatchEvent(new WheelEvent('wheel', { deltaY: 400, bubbles: true, cancelable: true })); setTimeout(() => done(s.scrollLeft), 300); })`);
      check(left > 100, 'the wheel moves the low wide page sideways', left);
      const seen = await run(`new Promise((done) => {
        const s = document.querySelector('.ov .scroll'); s.scrollLeft = 0;
        const hits = () => [...document.querySelectorAll('.ov .cell .hit')];
        hits()[0].focus();
        let n = 0;
        const step = () => { if (n++ < 7) { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); return setTimeout(step, 150); }
          const r = document.activeElement.getBoundingClientRect(), b = s.getBoundingClientRect(); done({ left: s.scrollLeft, inside: r.left >= b.left - 1 && r.right <= b.right + 1 }); };
        setTimeout(step, 150);
      })`);
      check(seen.left > 100 && seen.inside, 'arrows walk along the row and bring the focused panel into view', seen);
    }
    win.destroy();
  }
  {
    const { win, run } = await open('1280x842', { view: 'party', set: 'p1' });
    check(await run(`!!document.querySelector('[data-test=wall-few] > .blk[data-kind=gear]') && !document.querySelector('.ov .cell') && !document.querySelector('[data-test=person-back]')`), 'one person on foot: their panels, without Back');
    win.destroy();
  }

  // Events move nothing: health, shields, hull, heart, a new event.
  for (const layout of ['large', 'small']) {
    const { win, run } = await open('1280x842', { view: 'org', set: 'o6', layout });
    const before = await run(LOOK);
    for (let i = 0; i < 3; i++) {
      await run(change(`const h = of('Halden'), q = of('Brack'); h.bpm = ${170 + i}; h.hp = 20; h.hull = 0.2; h.faces = [0, 0.1, 0, 0.5];
        for (const m of made.filter((m) => m.key === 'A')) { m.vehicle.state.health = 0.2; m.vehicle.state.shields.faces = [0, 0.1, 0, 0.5]; }
        q.bpm = ${180 + i}; q.hp = 9; q.events = ['Health 9%', ...q.events]`));
      await sleep(900);
    }
    await sleep(800);
    const after = await run(LOOK);
    const told = await run(`document.querySelector('.ov').textContent.includes('Health 9%') || /\\b9%/.test(document.querySelector('.ov').textContent)`);
    check(told && JSON.stringify(before.boxes) === JSON.stringify(after.boxes), `org, ${layout}: hits, shields, low health and heart move no panel and change no size`, { told, before: before.boxes, after: after.boxes });
    win.destroy();
  }

  // Boarding holds 3 seconds; who stops sharing is gone at once.
  for (const layout of ['large', 'small']) {
    const { win, run } = await open('1280x842', { view: 'org', set: 'o6', layout, nocam: '1' });
    const names = async () => (await run(LOOK)).names;
    await run(change(`const b = of('Brack'), h = of('Halden'); Object.assign(b, { ship: h.ship, key: h.key, role: 'TURRET', hull: h.hull, faces: h.faces, vehicle: h.vehicle })`));
    await sleep(1200);
    const early = await names();
    await run(change(''));
    // Small draws at most once a second, so it may be that much later; until it goes, a panel stands where it stood
    const moved = [];
    let late = early;
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      late = await names();
      if (late.includes('Brack') && late.indexOf('Brack') !== early.indexOf('Brack')) moved.push(late);
    }
    check(early.includes('Brack') && !late.includes('Brack'), `org, ${layout}: getting into a ship joins the panels only after 3 seconds`, { early, late });
    check(!moved.length, `org, ${layout}: and no panel moves before it changes`, moved[0]);
    await run(change(`made.splice(made.findIndex((m) => m.name === 'Quillon'), 1)`));
    await sleep(900);
    const gone = await run(`!document.querySelector('.ov .scroll').textContent.includes('Quillon')`);
    check(gone, `org, ${layout}: who stops sharing is off the page within a second`, await names());
    await run(change(`made.splice(made.findIndex((m) => m.name === 'Marrow'), 1)`));
    await sleep(900);
    check(await run(`!document.querySelector('.ov .scroll').textContent.includes('Marrow')`), `org, ${layout}: and off a ship's panel too`);
    win.destroy();
  }

  // Thirty in the small form: chosen by itself, no pictures asked for, one change a second at most.
  {
    const { win, run } = await open('1280x842', { view: 'org', set: 'o30', layout: 'auto' });
    const got = await run(LOOK);
    check(await run(`document.querySelector('[data-test=ov-small]').getAttribute('aria-pressed') === 'true'`), 'thirty people and nothing chosen: the small form');
    check(!got.down && !got.side && got.boxes.length > 12, `thirty people, small, 1280x842: ${got.boxes.length} panels without scrolling`, got);
    const made = await run(`new Promise((done) => {
      const page = document.querySelector('.ov .small'); let last = page.innerText, changes = 0, n = 0;
      const read = setInterval(() => { const now = page.innerText; if (now !== last) changes++, (last = now); }, 40);
      const send = setInterval(() => {
        for (const m of window.__wall.made) m.bpm = 60 + ((n * 7 + m.name.length) % 90);
        window.__wall.push();
        if (++n === 40) { clearInterval(send); clearInterval(read); done({ changes, sent: n }); }
      }, 100);
    })`);
    check(made.changes >= 2 && made.changes <= 5, `thirty people, small: ${made.sent} board messages in 4 seconds, the page changed ${made.changes} times`, made);
    const asked = await run(`window.__wall.calls.filter((c) => c.startsWith('bytes:') || c.startsWith('emit:bodycam_live'))`);
    check(!asked.length, 'thirty people, small: no camera picture and no live view asked for', asked.slice(0, 5));
    check(await run(`!document.querySelector('.ov .small').textContent.includes('Speed') && !document.querySelector('.ov .small .cells')`), 'thirty people, small: no Flight');
    await run(`document.querySelector('[data-test=ov-large]').click()`);
    await sleep(2000);
    const large = await run(LOOK);
    check(large.filled > 0 && large.filled < large.boxes.length, `thirty people, large: only panels in sight are filled (${large.filled} of ${large.boxes.length})`, large.filled);
    await run(`document.querySelector('.ov .scroll').scrollTop = 1e6`);
    await sleep(1000);
    const low = await run(`[...document.querySelectorAll('.ov .cell')].at(-1).childElementCount`);
    check(low > 0, 'and the last one when it is scrolled to');
    const kept = await run(`sessionStorage.getItem('telemetry.overview.scroll.org')`);
    await run(`[...document.querySelectorAll('.ov .cell .hit')].at(-1).click()`);
    await sleep(800);
    await run(`document.querySelector('[data-test=person-back]').click()`);
    await sleep(2000);
    const back = await run(`Math.round(document.querySelector('.ov .scroll').scrollTop)`);
    check(back > 100 && back === Math.round(Number(String(kept).split(' ')[0])), 'Back returns to the same place in the list', { kept, back });
    win.destroy();
  }

  // Nothing the page had before is gone.
  {
    const { win, run } = await open('1913x1000', { view: 'party', set: 'p8' });
    const has = (sel) => run(`!!document.querySelector(${JSON.stringify(sel)})`);
    for (const [what, sel] of [['the four filters', '[data-test=ov-filter-all]'], ['In ships', '[data-test=ov-filter-ships]'], ['On foot', '[data-test=ov-filter-foot]'], ['Needs help', '[data-test=ov-filter-help]'], ['Large', '[data-test=ov-large]'], ['Small', '[data-test=ov-small]'], ['Table', '[data-test=ov-table]'], ['Picture: Ship', '[data-test=ov-picture-ship]'], ['search from eight', '.ov input[type=search]'], ['Events', '[data-test=ov-events]'], ['Manage party', '[data-test=ov-manage]'], ['the ticker', '[data-test=ov-ticker]']]) check(await has(sel), `party: ${what}`);
    const click = async (sel) => (await run(`document.querySelector(${JSON.stringify(sel)}).click()`), sleep(700));
    await click('[data-test=ov-filter-foot]');
    let got = await run(LOOK);
    check(got.names.length === 4, 'party: On foot shows the four on foot', got.names);
    await click('[data-test=ov-filter-all]');
    await click('[data-test=ov-events]');
    check(await has('[data-test=ov-log]'), 'party: the Events list opens');
    check(await has('[data-test=ov-alerts]'), 'party: with All and Alerts');
    await click('[data-test=ov-events]');
    // the ring in the corner of a camera picture swaps the two
    const swap = await run(`new Promise((done) => { const c = document.querySelector('.ov .cell .corner'); if (!c) return done('no ring'); const cell = c.closest('.cell'); c.click(); setTimeout(() => done(!cell.querySelector('.corner') ? 'swapped' : 'same'), 500); })`);
    check(swap === 'swapped', 'party: the ring in the corner swaps camera and ship', swap);
    await click('[data-test=ov-table]');
    check(await run(`!!document.querySelector('.ov .scroll table, .ov .scroll [role=table]')`), 'party: the table');
    win.destroy();
  }
  {
    const { win, run } = await open('1280x842', { view: 'org', set: 'o6' });
    for (const [what, sel] of [['the org choice', '[data-test=org-all]'], ['View', '[data-test=ov-view]']]) check(await run(`!!document.querySelector(${JSON.stringify(sel)})`), `org: ${what}`);
    // one org picked: its members and its overlay are offered
    await run(`[...document.querySelectorAll('[data-test=org-all] ~ button')].find((b) => b.textContent.trim() === 'TESTORG').click()`);
    await sleep(1500);
    await run(`document.querySelector('[data-test=ov-view]').click()`);
    await sleep(300);
    for (const [what, sel] of [['All members', '[data-test=ov-members]'], ['Overlay layout', '[data-test=ov-overlay]']]) check(await run(`!!document.querySelector(${JSON.stringify(sel)})`), `org: ${what}`);
    check(await run(`document.querySelector('[data-test=ov-large]').getAttribute('aria-pressed') === 'true'`), 'six people and nothing chosen: large');
    win.destroy();
  }
  for (const size of ['1280x842', '1078x1225', '2560x720']) {
    const { win, run } = await open(size, { view: 'org', set: 'o30', layout: 'small' });
    await level(run, `org, thirty small at ${size}`);
    win.destroy();
  }
  check(beside > 0, 'and there were figures beside rows to measure', beside);
  // The page says why it is empty.
  for (const [what, query, words] of [
    ['signed out', { view: 'org', wall: 'signed-out' }, 'Sign in to see your party'],
    ['offline', { view: 'org', wall: 'offline' }, 'No connection to VOIDLOG.GG'],
    ['in no party', { view: 'party', wall: 'no-party' }, 'party'],
  ]) {
    const { win, run } = await open('1280x842', query);
    const said = await run(`document.querySelector('[data-test=ov-empty]')?.textContent.trim() ?? ''`);
    check(said.includes(words), `${what}: the page says so`, said);
    win.destroy();
  }
  {
    const { win, run } = await open('2560x720', { view: 'party', set: 'p8' });
    await run(`document.querySelector('.ov .scroll').scrollLeft = 600`);
    await sleep(800);
    const at = await run(`Math.round(document.querySelector('.ov .scroll').scrollLeft)`);
    await run(`[...document.querySelectorAll('.ov .cell .hit')].find((h) => h.getBoundingClientRect().left > 200).click()`);
    await sleep(800);
    await run(`document.querySelector('[data-test=person-back]').click()`);
    await sleep(2000);
    const back = await run(`Math.round(document.querySelector('.ov .scroll').scrollLeft)`);
    check(at > 100 && back === at, 'Back returns to the same place sideways too', { at, back });
    win.destroy();
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
