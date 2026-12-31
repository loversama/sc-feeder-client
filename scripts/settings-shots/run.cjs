/**
 * Screenshots of every Settings category in a hidden Electron window, at the window's real default size
 * and at a small and a large size. Uses the preview build (fake IPC bridge) and the real
 * custom-electron-titlebar, attached the way the app attaches it, so the frame matches the app.
 *
 *   npx vite build --config scripts/overlay-preview/vite.config.ts --outDir ../../scripts/settings-shots/.out --emptyOutDir
 *   xvfb-run -a electron scripts/settings-shots/run.cjs --no-sandbox --disable-gpu -- <out dir> [sizes]
 *
 * Writes <out dir>/<size>-<category>.png (the visible window) and <size>-<category>-full.png (the whole
 * scrolling content, for categories taller than the window).
 */
const { app, BrowserWindow, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { setupTitlebar, attachTitlebarToWindow } = require('custom-electron-titlebar/main');

const PAGE = path.join(__dirname, '.out', 'settings-window.html');
const args = process.argv.slice(process.argv.indexOf('--') + 1);
const OUT = path.resolve(args[0] || path.join(__dirname, 'shots'));
// "real" is the window's default on a 1920-wide main monitor (the old default was 38 % of the work area).
const SIZES = { real: [730, 650], small: [500, 400], large: [1400, 1000], ...JSON.parse(args[1] || '{}') };
// 'Debug > System Actions' is the Debug category's second tab.
const CATS = ['General', 'Kill Feed', 'Notifications', 'Data & API', 'Telemetry & Overlay', 'Sharing', 'Account', 'Debug', 'Debug > System Actions', 'About'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// What window-manager.ts injects into every window with the custom title bar (injectTitlebarCSS).
const INJECTED = `.cet-titlebar{background-color:transparent!important;border-bottom:none!important}
.cet-control-button{color:#fff!important;background-color:transparent!important}
.cet-title,.cet-icon{display:none!important}
#app,#login-app{height:100vh!important;overflow:auto!important}`;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  Menu.setApplicationMenu(null); // as app-main.ts does
  setupTitlebar();
  // SHOTS_ONLY=<prefix>: only the extra states whose name starts with it (skips the category tour).
  const ONLY = process.env.SHOTS_ONLY || '';
  for (const [name, [width, height]] of ONLY ? [] : Object.entries(SIZES)) {
    const win = new BrowserWindow({
      show: false, width, height, useContentSize: true, frame: false, titleBarStyle: 'hidden',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: false, contextIsolation: true, backgroundThrottling: false },
    });
    attachTitlebarToWindow(win);
    await win.loadFile(PAGE);
    await win.webContents.insertCSS(INJECTED);
    // A hidden window draws no frames, so CSS transitions never finish there: switch them off for the shots.
    await win.webContents.insertCSS('*, *::before, *::after { transition: none !important; animation: none !important; }');
    const js = (code) => win.webContents.executeJavaScript(code);
    for (let i = 0; i < 100 && !(await js(`!!document.querySelector('aside button, nav button')`)); i++) await sleep(50);
    await sleep(800);
    for (const cat of CATS) {
      const [top, tab] = cat.split(' > ');
      let found = await js(`(() => { const b = [...document.querySelectorAll('aside button, nav button')].find((x) => (x.innerText.trim() === ${JSON.stringify(top)} || x.title === ${JSON.stringify(top)})); if (b) b.click(); return !!b; })()`);
      if (found && tab) { await sleep(300); found = await js(`(() => { const b = [...document.querySelectorAll('main button, [role=tab]')].find((x) => x.innerText.trim() === ${JSON.stringify(tab)}); if (b) b.click(); return !!b; })()`); }
      if (!found) { console.log(`not found: ${cat}`); continue; }
      await sleep(900);
      // Close any notification toast so it does not cover the page.
      await js(`document.querySelectorAll('.el-notification, .el-message').forEach((e) => e.remove())`);
      // Let the page draw the change before capturing: a hidden window can hand back the previous frame.
      await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
      await sleep(250);
      const file = `${name}-${slug(cat)}`;
      fs.writeFileSync(path.join(OUT, `${file}.png`), (await win.webContents.capturePage()).toPNG());
      // The scroll area that is taller than its box, if any: grow the window to show all of it once.
      const extra = await js(`(() => { let m = 0; for (const e of document.querySelectorAll('*')) { const s = getComputedStyle(e).overflowY; if ((s === 'auto' || s === 'scroll') && e.scrollHeight - e.clientHeight > m) m = e.scrollHeight - e.clientHeight; } return m; })()`);
      if (extra > 4) {
        win.setContentSize(width, Math.min(height + extra + 40, 8000));
        await sleep(500);
        await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
        fs.writeFileSync(path.join(OUT, `${file}-full.png`), (await win.webContents.capturePage()).toPNG());
        win.setContentSize(width, height);
        await sleep(300);
      }
      const scrollers = await js(`[...document.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e).overflowY; return (s === 'auto' || s === 'scroll') && e.scrollHeight > e.clientHeight + 1; }).map((e) => (e.id ? '#' + e.id : '') + '.' + [...e.classList].join('.')).join(' | ')`);
      console.log(`${file}: ${extra > 4 ? 'scrolls ' + extra + 'px' : 'fits'}${scrollers ? ' · scroll areas: ' + scrollers : ''}`);
    }
    win.destroy();
  }
  // States the category tour does not reach, at the default size: signed out, search open, other tabs, party source, body-cam on.
  const EXTRA = [
    ['guest-account', { guest: '1' }, [`cat-account`]],
    ['search-open', {}, [], `(() => { const i = document.querySelector('[data-test=settings-search]'); i.focus(); i.value = 'overlay'; i.dispatchEvent(new Event('input')); })()`],
    ['debug-data-actions', {}, ['cat-debug'], `(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'System Actions').click(); setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Data Actions').click(), 100); })()`],
    ['debug-update-testing', {}, ['cat-debug'], `(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'System Actions').click(); setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Update Testing').click(), 100); })()`],
    ['debug-advanced', {}, ['cat-debug'], `(() => { [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'System Actions').click(); setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Advanced').click(), 100); })()`],
    ['party-source', {}, ['cat-telemetry'], `(() => { document.querySelector('[data-anchor=party-overlay]').scrollIntoView(); [...document.querySelectorAll('.el-radio-button')].find((b) => b.innerText.trim() === 'Party').querySelector('input').click(); })()`],
    ['bodycam-on', { bodycam: '1' }, ['cat-telemetry'], `document.querySelector('[data-anchor=bodycam]').scrollIntoView()`],
    // Dropdowns opened near the bottom edge of the smallest window: they must flip or fit.
    ['min-display-select', {}, ['cat-telemetry'], `(() => { const r = document.querySelector('[aria-label=Display]').closest('.s-row'); const m = document.querySelector('.s-main'); m.scrollTop += r.getBoundingClientRect().bottom - m.getBoundingClientRect().bottom + 4; setTimeout(() => r.querySelector('.el-select__wrapper').click(), 200); })()`, [640, 480]],
    ['min-sound-select', {}, ['cat-killfeed'], `(() => { const rows = document.querySelectorAll('.snd-row'); const r = rows[rows.length - 1]; const m = document.querySelector('.s-main'); m.scrollTop += r.getBoundingClientRect().bottom - m.getBoundingClientRect().bottom + 4; setTimeout(() => r.querySelector('.el-select__wrapper').click(), 200); })()`, [640, 480]],
    ['min-bodycam-select', { bodycam: '1' }, ['cat-telemetry'], `(() => { const r = document.querySelector('[data-anchor=bodycam] .el-select'); r.scrollIntoView({ block: 'end' }); setTimeout(() => r.querySelector('.el-select__wrapper').click(), 200); })()`, [640, 480]],
    ['sharing-highlight', { show: 'sharing', highlight: 'location' }, [], ''],
    ['overlay-party-card', {}, ['cat-telemetry'], `document.querySelector('[data-anchor=party-overlay]').scrollIntoView()`],
    // Linux: Settings > About on XWayland, overlay cards on native Wayland, the game not found.
    ['linux-before-about', {}, ['cat-about'], ''],
    ['linux-before-overlay', {}, ['cat-telemetry'], `document.querySelector('[data-anchor=debug-overlay]').scrollIntoView()`],
    ['linux-before-folder', {}, [], `document.querySelector('[data-anchor=game-folder]').scrollIntoView()`],
    ['linux-about-xwayland', { linux: 'xwayland' }, ['cat-about'], ''],
    ['lead-sharing', { gameparty: 'on' }, ['cat-sharing'], `document.querySelector('[data-anchor=sharing]').scrollIntoView()`, [1040, 860]],
    ['displays', {}, ['cat-telemetry'], `document.querySelector('[data-anchor=displays]').scrollIntoView()`],
    ['displays-min', {}, ['cat-telemetry'], `document.querySelector('[data-anchor=displays]').scrollIntoView()`, [640, 480]],
    ['displays-narrow', {}, ['cat-telemetry'], `document.querySelector('[data-anchor=displays]').scrollIntoView()`, [500, 400]],
    ['lead-about', {}, ['cat-about'], '', [730, 650]],
    ['linux-overlay-wayland', { linux: 'wayland' }, ['cat-telemetry'], `document.querySelector('[data-anchor=debug-overlay]').scrollIntoView()`],
    ['linux-not-found', { linux: 'notfound' }, [], `document.querySelector('[data-anchor=game-folder]').scrollIntoView()`],
    ['min-search-open', {}, [], `(() => { const i = document.querySelector('[data-test=settings-search]'); i.focus(); i.value = 'o'; i.dispatchEvent(new Event('input')); })()`, [640, 480]],
  ];
  const [dw, dh] = SIZES.default ?? SIZES.real;
  for (const [name, query, clicks, code, size] of EXTRA.filter(([n]) => n.startsWith(ONLY))) {
    const win = new BrowserWindow({ show: false, width: size ? size[0] : dw, height: size ? size[1] : dh, useContentSize: true, frame: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: false, contextIsolation: true, backgroundThrottling: false } });
    attachTitlebarToWindow(win);
    await win.loadFile(PAGE, { query });
    await win.webContents.insertCSS(INJECTED);
    await win.webContents.insertCSS('*, *::before, *::after { transition: none !important; animation: none !important; }');
    const js = (c) => win.webContents.executeJavaScript(c);
    for (let i = 0; i < 100 && !(await js(`!!document.querySelector('nav button')`)); i++) await sleep(50);
    await sleep(800);
    for (const c of clicks) { await js(`document.querySelector('[data-test=${c}]').click()`); await sleep(700); }
    if (code) { await js(code); await sleep(900); }
    await js(`document.querySelectorAll('.el-notification, .el-message').forEach((e) => e.remove())`);
    await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
    await sleep(250);
    fs.writeFileSync(path.join(OUT, `state-${name}.png`), (await win.webContents.capturePage()).toPNG());
    console.log(`state-${name}`);
    win.destroy();
  }
  app.exit(0);
}

app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => undefined);
app.whenReady().then(() => main().catch((err) => { console.error(err); app.exit(2); }));
