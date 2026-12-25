/**
 * Component test for the Settings inputs, in a real (hidden) Electron window: types into the rendered
 * TelemetrySettings (preview build with a fake IPC bridge that records every save) and checks what the
 * field shows and what was saved. Guards against controlled inputs that discard keystrokes.
 *
 *   npm run test:settings-inputs        (Linux needs a display: xvfb-run -a …)
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const OUT = path.join(__dirname, '.out', 'settings.html');
// The whole Settings window (sidebar, title bar, every category) with the same kind of fake bridge.
const WINDOW = path.join(__dirname, '.out', 'settings-window.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg, extra) => {
  console.log(`${cond ? 'ok' : 'not ok'} - ${msg}${!cond && extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  if (!cond) failures++;
};

async function open(query, { page = OUT, ready = 'h3', width = 1280, height = 1600 } = {}) {
  const win = new BrowserWindow({ show: false, width, height, webPreferences: { backgroundThrottling: false } });
  // A fresh window right after another was destroyed can abort its first navigation (ERR_FAILED): retry.
  for (let attempt = 0; ; attempt++) {
    try {
      await win.loadFile(page, { query });
      break;
    } catch (err) {
      if (attempt >= 3) throw err;
      await sleep(300);
    }
  }
  const js = (code) => win.webContents.executeJavaScript(code);
  for (let i = 0; i < 100 && !(await js(`!!document.querySelector('${ready}')`)); i++) await sleep(50);
  await sleep(300);
  const field = (sel) => `(() => { const el = document.querySelector('${sel}'); return el && (el.matches('input') ? el : el.querySelector('input')); })()`;
  return {
    win,
    js,
    value: (sel) => js(`${field(sel)}?.value ?? null`),
    exists: (sel) => js(`!!${field(sel)}`),
    calls: () => js(`JSON.parse(JSON.stringify(window.__calls))`),
    saves: async () => (await js(`JSON.parse(JSON.stringify(window.__calls))`)).filter((c) => c.channel.endsWith(':set-settings')).map((c) => c.arg),
    async type(sel, text, { clear = false } = {}) {
      await js(`(() => { const i = ${field(sel)}; i.focus(); ${clear ? 'i.select();' : ''} })()`);
      for (const ch of text) {
        win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
        await sleep(15);
      }
      await sleep(150);
    },
    async enter() {
      await this.key('Enter');
    },
    async key(keyCode) {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
      await sleep(300);
    },
  };
}

async function main() {
  // 0. Fresh install (real defaults): both overlays on, every verified org ticked.
  let p = await open({ fresh: '1' });
  check(await p.js(`document.querySelector('[data-test=party-overlay-switch]')?.classList.contains('is-checked') === true`), 'fresh install: party overlay is ON');
  check(await p.js(`document.querySelector('[data-test=org-overlay-switch]')?.classList.contains('is-checked') === true`), 'fresh install: org overlay is ON');
  check(await p.js(`[...document.querySelectorAll('.el-checkbox[data-test^=org-]')].every((e) => e.classList.contains('is-checked'))`), 'fresh install: every verified org ticked');
  p.win.destroy();

  // 1. Org checklist: every verified org, all ticked by default; the free-text tag box is gone.
  p = await open({ source: 'org' });
  check(!(await p.exists('[data-test=org-tag]')) && !(await p.exists('[data-test=org-tag-select]')), 'no free-text org tag box any more');
  const ticked = () => p.js(`[...document.querySelectorAll('.el-checkbox[data-test^=org-]')].map((e) => (e.classList.contains('is-checked') ? '+' : '-') + e.getAttribute('data-test').slice(4)).join(',')`);
  check((await ticked()) === '+VOID,+WING,+TRDR', 'every verified org is listed in org order and ticked by default', await ticked());
  await p.js(`document.querySelector('[data-test=org-WING]').click()`);
  await sleep(300);
  check(JSON.stringify((await p.saves()).at(-1)) === JSON.stringify({ partyOverlayOrgsUnticked: ['WING'] }), 'unticking an org saves the UNTICKED set', (await p.saves()).at(-1));
  check((await ticked()) === '+VOID,-WING,+TRDR', 'the unticked org shows unticked', await ticked());
  await p.js(`document.querySelector('[data-test=orgs-none]').click()`);
  await sleep(300);
  check(JSON.stringify((await p.saves()).at(-1)?.partyOverlayOrgsUnticked) === JSON.stringify(['VOID', 'WING', 'TRDR']), 'None unticks every org', (await p.saves()).at(-1));
  await p.js(`document.querySelector('[data-test=orgs-all]').click()`);
  await sleep(300);
  check(JSON.stringify((await p.saves()).at(-1)) === JSON.stringify({ partyOverlayOrgsUnticked: [] }), 'All ticks every org again (empty unticked set)', (await p.saves()).at(-1));
  check((await ticked()) === '+VOID,+WING,+TRDR', 'all ticked after All', await ticked());
  const status = await p.js(`document.body.innerText`);
  check(/\[VOID\] Voidrunners 3 online · \[TRDR\] Night Traders 1 online/.test(status), 'status line lists every live org section');
  p.win.destroy();

  // 2. A stored unticked set; and the no-orgs / load-failure messages.
  p = await open({ source: 'org', unticked: 'TRDR,GONE' });
  check((await ticked()) === '+VOID,+WING,-TRDR', 'a stored unticked set is shown; orgs not in it stay ticked', await ticked());
  p.win.destroy();
  p = await open({ source: 'org', orgs: 'none' });
  check(await p.js(`!!document.querySelector('[data-test=orgs-empty]')`), 'no verified orgs: explains how to get them');
  p.win.destroy();
  p = await open({ source: 'org', orgs: 'fail' });
  check(/Could not load your orgs/.test(await p.js(`document.body.innerText`)), 'org list failure: says so with a Retry');
  p.win.destroy();

  p = await open({ source: 'org' });
  // 3. Hotkey fields accept typing and save on Enter.
  for (const [sel, key, text] of [
    ['[data-test=party-hotkey]', 'partyOverlayHotkey', 'Ctrl+Alt+K'],
    ['[data-test=switch-hotkey]', 'partyOverlaySwitchHotkey', 'Ctrl+Alt+L'],
    ['[data-test=overlay-hotkey]', 'overlayHotkey', 'Ctrl+Alt+J'],
  ]) {
    await p.type(sel, text, { clear: true });
    check((await p.value(sel)) === text, `${key}: typing stays in the field`, await p.value(sel));
    await p.enter();
    check((await p.saves()).some((s) => s[key] === text), `${key}: Enter saves`, (await p.saves()).slice(-2));
  }
  p.win.destroy();

  // 4. The party comes from the game: no invite code, nothing to create or join.
  p = await open({ noparty: '1' });
  check(await p.js(`!!document.querySelector('[data-test=party-empty]') && !document.querySelector('[data-test=join-code]') && !/invite code|Create a party/i.test(document.body.innerText)`), 'no party: one line, no code, create or join');
  p.win.destroy();

  // 5. The whole window: every category opens with its own heading and cards.
  const W = { page: WINDOW, ready: 'nav button', width: 1040, height: 780 };
  p = await open({}, W);
  const cats = await p.js(`[...document.querySelectorAll('nav button')].map((b) => b.getAttribute('data-test'))`);
  check(cats.length === 9, 'window: nine categories in the sidebar', cats);
  for (const id of cats) {
    await p.js(`document.querySelector('[data-test=${id}]').click()`);
    await sleep(400);
    const state = await p.js(`({ on: document.querySelector('nav button.on')?.getAttribute('data-test'), head: document.querySelector('.s-page-head h2')?.innerText, cards: document.querySelectorAll('.s-page .s-card').length })`);
    check(state.on === id && !!state.head && state.cards > 0, `window: ${id} is marked active and shows its cards`, state);
  }
  // One scroll area: the page body never scrolls, only .s-main.
  check(await p.js(`document.scrollingElement.scrollHeight <= innerHeight && getComputedStyle(document.querySelector('.s-main')).overflowY === 'auto'`), 'window: one scroll area');

  // A click on a switch saves what it now shows. These two once flipped twice and saved the old value.
  for (const [cat, label, channel] of [['notifications', 'Show kill notifications', 'setNotificationSettings'], ['killfeed', 'Fetch profile data', 'setFetchProfileData']]) {
    await p.js(`document.querySelector('[data-test=cat-${cat}]').click()`);
    await sleep(400);
    const sw = `[...document.querySelectorAll('.el-switch')].find((e) => e.querySelector('input').getAttribute('aria-label') === '${label}')`;
    for (const want of [false, true]) {
      await p.js(`${sw}.click()`);
      await sleep(400);
      const sent = (await p.calls()).filter((c) => c.channel === channel).map((c) => c.arg);
      const shown = await p.js(`${sw}.classList.contains('is-checked')`);
      check(sent.at(-1) === want && shown === want, `${label}: a click saves and shows ${want}`, { sent, shown });
    }
  }

  // 6. CSV path: typing stays in the field, Save sends what was typed.
  await p.js(`document.querySelector('[data-test=cat-data_api]').click()`);
  await sleep(400);
  await p.type('[data-test=csv-path]', 'D:/Logs/kills.csv', { clear: true });
  check((await p.value('[data-test=csv-path]')) === 'D:/Logs/kills.csv', 'csv path: typing stays in the field', await p.value('[data-test=csv-path]'));
  await p.js(`document.querySelector('[data-test=csv-save]').click()`);
  await sleep(300);
  check((await p.calls()).some((c) => c.channel === 'setCsvLogPath' && c.arg === 'D:/Logs/kills.csv'), 'csv path: Save sends the typed path');

  // 7. Search: finds a card in another category, Enter goes there.
  await p.type('[data-test=settings-search]', 'hotkey');
  const found = await p.js(`[...document.querySelectorAll('[data-test=settings-results] li')].map((l) => l.innerText.replace(/\s+/g, ' ').trim())`);
  check(found.length > 0 && found.every((t) => /Telemetry & Overlay/.test(t)), 'search: "hotkey" lists the overlay cards', found);
  await p.enter();
  await sleep(600);
  check(await p.js(`document.querySelector('nav button.on')?.getAttribute('data-test') === 'cat-telemetry' && !!document.querySelector('[data-anchor=debug-overlay], [data-anchor=party-overlay]')`), 'search: Enter opens the category with the card');
  check((await p.value('[data-test=settings-search]')) === '', 'search: the box is cleared after going there');

  // Sharing never scrolls sideways: every column, the new gear box included, is on screen at every window size.
  for (const [width, height] of [[820, 780], [640, 480], [1280, 800]]) {
    for (const orgs of ['0', '3']) {
      const s = await open({ show: 'sharing', sharingorgs: orgs }, { page: WINDOW, ready: '[data-col=gear]', width, height });
      const fit = await s.js(`(() => { const box = document.querySelector('[data-col=gear]').closest('.scroll'), main = document.querySelector('.s-main');
        const ticks = [...box.querySelectorAll('tbody tr')].map((tr) => tr.lastElementChild.getBoundingClientRect().right);
        const cut = [...box.querySelectorAll('thead th .name')].filter((n) => { const r = document.createRange(); r.selectNodeContents(n); const w = r.getBoundingClientRect(), th = n.closest('th').getBoundingClientRect(); return w.left < th.left - 0.5 || w.right > th.right + 0.5 || n.scrollWidth > n.clientWidth + 0.5; }).map((n) => n.textContent);
        return { columns: box.querySelectorAll('thead th').length - 1, rows: ticks.length, over: box.scrollWidth - box.clientWidth, page: main.scrollWidth - main.clientWidth, out: ticks.filter((x) => x > innerWidth).length, cut }; })()`);
      check(fit.columns === 7 && fit.rows === Number(orgs) + 1 && fit.over <= 0 && fit.page <= 0 && !fit.out && !fit.cut.length, `sharing at ${width}x${height} with ${orgs} orgs: all columns fit`, fit);
      s.win.destroy();
    }
  }

  // Sharing: the party is the first row, and a click anywhere in a cell saves exactly that one thing.
  {
    const s = await open({ show: 'sharing' }, { page: WINDOW, ready: '[data-col=gear]', width: 1078, height: 645 });
    const rows = await s.js(`[...document.querySelectorAll('[data-anchor=sharing] tbody th')].map((t) => t.innerText.trim())`);
    check(rows.join() === 'My party,VOID,WING', 'sharing: My party is the first row', rows);
    const sent = async () => (await s.calls()).filter((c) => c.channel === 'setSharing' || c.channel === 'bodycam:set-settings');
    // near a corner of the cell, well away from the box
    const click = async (row, cell) => {
      const at = await s.js(`(() => { const td = document.querySelectorAll('[data-anchor=sharing] tbody tr')[${row}].querySelector('[data-cell=${cell}]'); td.scrollIntoView({ block: 'center' }); const r = td.getBoundingClientRect(); return { x: Math.round(r.left + 5), y: Math.round(r.top + 5) }; })()`);
      for (const type of ['mouseDown', 'mouseUp']) s.win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
      await sleep(400);
    };
    for (const [row, cell, name, want] of [
      [0, 'contracts', 'party contracts', { channel: 'setSharing', arg: { contracts: { party: true } } }],
      [2, 'location', 'org location', { channel: 'setSharing', arg: { location: { orgs: ['VOID', 'WING'], party: false } } }],
      [0, 'bodycam', 'party body-cam', { channel: 'bodycam:set-settings', arg: { orgs: [], enabled: true, party: true } }],
    ]) {
      const before = (await sent()).length;
      await click(row, cell);
      const now = (await sent()).slice(before);
      check(JSON.stringify(now) === JSON.stringify([want]), `sharing: a click in the cell saves ${name} and nothing else`, now);
    }
    // an empty box can be seen, and shows the pointer and the keyboard
    await s.win.webContents.insertCSS('*, *::before, *::after { transition: none !important; }');
    const box = (row, cell) => `document.querySelectorAll('[data-anchor=sharing] tbody tr')[${row}].querySelector('[data-cell=${cell}] .el-checkbox')`;
    const look = (row, cell) => s.js(`(() => { const b = ${box(row, cell)}, i = b.querySelector('.el-checkbox__inner'), c = getComputedStyle(i), rgb = (v) => v.match(/[\\d.]+/g).slice(0, 3).map(Number);
      const lum = (v) => rgb(v).map((n) => n / 255).map((n) => (n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)).reduce((sum, n, k) => sum + n * [0.2126, 0.7152, 0.0722][k], 0);
      let under = b; while (under && getComputedStyle(under).backgroundColor === 'rgba(0, 0, 0, 0)') under = under.parentElement;
      // the grid's own ground: what the rows stand on
      const ground = getComputedStyle(b.closest('.scroll')).backgroundColor;
      return { checked: b.classList.contains('is-checked'), edge: c.borderTopColor, contrast: (lum(c.borderTopColor) + 0.05) / (lum(ground) + 0.05), outline: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, cell: getComputedStyle(b).backgroundColor }; })()`);
    // a hidden window has neither the pointer nor the focus: the debugger gives both
    s.win.webContents.debugger.attach();
    const cdp = (method, params) => s.win.webContents.debugger.sendCommand(method, params);
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
    const empty = await look(2, 'spending');
    check(!empty.checked && empty.contrast >= 3, 'sharing: the edge of an empty box stands out 3 to 1 or more', empty);
    const at = await s.js(`(() => { const e = ${box(2, 'spending')}; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + 6), y: Math.round(r.top + 6) }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    await sleep(300);
    const over = await look(2, 'spending');
    check(over.edge === 'rgb(132, 132, 252)' && over.cell !== empty.cell, 'sharing: the pointer turns the edge violet and lights the cell', over);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await s.js(`${box(2, 'contracts')}.querySelector('input').focus()`);
    await s.key('Tab');
    const focused = await look(2, 'status');
    check(focused.outline === 'solid 2px rgb(132, 132, 252)', 'sharing: the keyboard shows a violet ring', focused);
    s.win.destroy();
  }

  // Sharing: every box, party and org, on and off, gets across to the main process, also with body-cam already on.
  {
    const s = await open({ show: 'sharing', bodycam: '1' }, { page: WINDOW, ready: '[data-col=gear]', width: 1040, height: 780 });
    const state = () => s.js(`({ boxes: [...document.querySelectorAll('[data-anchor=sharing] tbody tr')].map((tr) => [...tr.querySelectorAll('td .el-checkbox')].map((b) => (b.classList.contains('is-checked') ? '+' : '-')).join('')), error: document.querySelector('.el-message--error')?.innerText ?? null })`);
    const saves = async () => (await s.calls()).filter((c) => c.channel === 'setSharing' || c.channel === 'bodycam:set-settings').length;
    const size = await s.js(`[...document.querySelectorAll('[data-anchor=sharing] tbody tr')].map((tr) => tr.querySelectorAll('td .el-checkbox').length)`);
    const failed = [];
    for (let row = 0; row < size.length; row++) {
      for (let col = 0; col < size[row]; col++) {
        // once and back: on and off, or off and on
        for (let n = 0; n < 2; n++) {
          const was = (await state()).boxes[row][col];
          const before = await saves();
          await s.js(`document.querySelectorAll('[data-anchor=sharing] tbody tr')[${row}].querySelectorAll('td .el-checkbox input')[${col}].click()`);
          await sleep(120);
          const now = await state();
          if ((await saves()) !== before + 1 || now.boxes[row][col] === was || now.error) failed.push({ row, col, was, error: now.error });
        }
      }
    }
    check(size.length === 3 && !failed.length, `sharing: every box saves, on and off (${size.join('+')})`, failed);
    s.win.destroy();
  }

  // 8. Esc: clears the search first, then closes the window (not while a dropdown is open).
  await p.type('[data-test=settings-search]', 'sound');
  await p.key('Escape');
  check((await p.value('[data-test=settings-search]')) === '' && !p.win.isDestroyed(), 'Esc with text in the search box clears it and keeps the window');
  await p.js(`document.activeElement.blur()`);
  await p.js(`document.querySelector('[data-test=cat-telemetry]').click()`);
  await sleep(400);
  await p.js(`document.querySelector('[data-anchor=party-overlay] .el-select .el-select__wrapper').click()`);
  await sleep(400);
  const dropdownOpen = await p.js(`[...document.querySelectorAll('.el-select__popper')].some((e) => getComputedStyle(e).display !== 'none')`);
  await p.key('Escape');
  check(dropdownOpen && !p.win.isDestroyed(), 'Esc with a dropdown open closes the dropdown, not the window');
  await sleep(300);
  await p.js(`document.activeElement && document.activeElement.blur()`);
  const openNow = await p.js(`[...document.querySelectorAll('.el-select__popper, .el-select-dropdown, .el-overlay')].filter((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).map((e) => e.className + ' ' + e.getAttribute('style')).concat([document.activeElement?.tagName + '.' + document.activeElement?.className])`);
  const closed = new Promise((r) => p.win.once('closed', () => r(true)));
  await p.key('Escape');
  check(await Promise.race([closed, sleep(1500).then(() => false)]), 'Esc closes the window', openNow);
  if (!p.win.isDestroyed()) p.win.destroy();

  console.log(failures ? `# fail ${failures}` : '# pass');
  app.exit(failures ? 1 : 0);
}

app.commandLine.appendSwitch('disable-gpu');
// Windows are opened and destroyed one after another: do not quit when the last one closes.
app.on('window-all-closed', () => undefined);
app.whenReady().then(() => main().catch((err) => {
  console.error(err);
  app.exit(2);
}));
