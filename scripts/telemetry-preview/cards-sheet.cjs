/**
 * Every state of an Org card in one picture per window size: the list as it looks in that window, row under row.
 *   npx vite build -c scripts/telemetry-preview/vite.config.ts --outDir <dir>
 *   xvfb-run -a -s "-screen 0 2000x1400x24" npx electron scripts/telemetry-preview/cards-sheet.cjs <dir> <outDir> --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const [dir, out] = process.argv.slice(2).filter((a) => !a.startsWith('--')).map((a) => path.resolve(a));
const SIZES = ['1078x645', '1078x1225', '1366x768', '1930x1080'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const size of SIZES) {
    const [width, height] = size.split('x').map(Number);
    const win = new BrowserWindow({ show: true, width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, webSecurity: !process.env.MODELS } /* a page from disk may then ask the model server */ });
    const run = (js) => win.webContents.executeJavaScript(js);
    await win.loadFile(path.join(dir, 'index.html'), { query: { scene: 'flight', view: 'org', rich: '1', sheet: 'cards', orgs: '1', ...(process.env.MODELS ? { models: process.env.MODELS } : {}) } });
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector('.cards .card')`)); i++) await sleep(50);
    await sleep(process.env.MODELS ? 12000 : 3000);
    const view = await run(`(() => { const s = document.querySelector('.ov .scroll'), r = s.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.floor(r.height), inner: [innerWidth, innerHeight], rows: [...new Set([...s.querySelectorAll('.card')].map((c) => Math.round(c.getBoundingClientRect().top - r.top + s.scrollTop)))], ends: [...new Set([...s.querySelectorAll('.card')].map((c) => Math.round(c.getBoundingClientRect().bottom - r.top + s.scrollTop)))], all: s.scrollHeight }; })()`);
    const parts = [];
    for (let i = 0; i < view.rows.length; ) {
      const top = await run(`(() => { const s = document.querySelector('.ov .scroll'); s.scrollTop = ${view.rows[i]}; return s.scrollTop; })()`);
      win.webContents.invalidate();
      await sleep(1500);
      let next = i + 1;
      while (next < view.rows.length && view.ends[next] <= top + view.h + 1) next++;
      const from = view.rows[i] - top;
      const tall = Math.min(view.h - from, view.ends[next - 1] - view.rows[i]);
      const shot = await win.webContents.capturePage({ x: view.x, y: view.y + from, width: view.w, height: tall });
      const file = path.join(out, `part-${size}-${parts.length}.png`);
      fs.writeFileSync(file, shot.toPNG());
      parts.push(file);
      i = next;
    }
    const first = await (async () => { await run(`document.querySelector('.ov .scroll').scrollTop = 0`); await sleep(500); return win.webContents.capturePage(); })();
    fs.writeFileSync(path.join(out, `window-${size}.png`), first.toPNG());
    fs.writeFileSync(path.join(out, `parts-${size}.json`), JSON.stringify(parts));
    console.log(size, 'window', view.inner.join('x'), 'rows', view.rows.length, 'rows of', view.ends.map((e, i) => e - view.rows[i]).join(' '));
    win.destroy();
  }
  app.quit();
});
