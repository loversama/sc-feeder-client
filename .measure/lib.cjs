/** One window, one page, N seconds: CPU per second, long tasks, layout jumps, console errors. Software drawing, so compare, don't quote as the game PC's. */
const { app, BrowserWindow } = require('electron');
const at = (what) => process.env.TRACE && process.stderr.write(`${new Date().toISOString().slice(11, 23)} ${what}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.on('window-all-closed', () => undefined);

const WATCH = `(() => {
  if (window.__m) return;
  const m = (window.__m = { long: [], shift: [], muts: 0 });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => m.long.push(e.duration))).observe({ type: 'longtask' });
  new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) m.shift.push({ v: +e.value.toFixed(4), who: (e.sources || []).map((s) => (s.node && (s.node.className?.baseVal ?? s.node.className)) || s.node?.nodeName).join('|').slice(0, 80) }); })).observe({ type: 'layout-shift' });
  new MutationObserver((l) => (m.muts += l.length)).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
})()`;

async function open(file, query, width, height) {
  const win = new BrowserWindow({ width, height, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false } });
  const errors = new Map();
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) { const k = `${level === 3 ? 'error' : 'warn'}: ${message.slice(0, 160)}`; errors.set(k, (errors.get(k) || 0) + 1); } });
  at('window');
  win.webContents.debugger.attach();
  at('attached');
  await win.loadFile(file, { query });
  at('loaded');
  await win.webContents.debugger.sendCommand('Performance.enable');
  at('enabled');
  await sleep(2500);
  const js = (code) => win.webContents.executeJavaScript(code);
  at('slept');
  await js(WATCH);
  at('watching');
  return { win, js, errors };
}

async function measure(page, seconds) {
  const get = async () => Object.fromEntries((await page.win.webContents.debugger.sendCommand('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  await page.js('window.__m.long.length = 0; window.__m.shift.length = 0; window.__m.muts = 0');
  const a = await get();
  at('metrics');
  await sleep(seconds * 1000);
  const b = await get();
  at('metrics again');
  const m = await page.js('window.__m');
  const ms = (k) => +(((b[k] - a[k]) * 1000) / seconds).toFixed(1);
  const rate = (k) => +((b[k] - a[k]) / seconds).toFixed(1);
  return {
    msPerSecond: { all: ms('TaskDuration'), script: ms('ScriptDuration'), style: ms('RecalcStyleDuration'), layout: ms('LayoutDuration') },
    perSecond: { layouts: rate('LayoutCount'), styles: rate('RecalcStyleCount'), domChanges: +(m.muts / seconds).toFixed(1) },
    longTasks: m.long.length, longest: Math.round(Math.max(0, ...m.long)),
    jumps: m.shift.length, jumpSum: +m.shift.reduce((s, x) => s + x.v, 0).toFixed(3), jumped: [...new Set(m.shift.map((x) => x.who))].slice(0, 5),
    nodes: b.Nodes, heapMB: +(b.JSHeapUsedSize / 1e6).toFixed(1),
  };
}
const fs = require('node:fs');
const path = require('node:path');
async function shot(page, name) {
  const dir = path.join(__dirname, 'pics');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), (await page.win.webContents.capturePage()).toPNG());
}
const report = (name, result, errors) => console.log(JSON.stringify({ name, ...result, console: errors ? Object.fromEntries(errors) : undefined }));
const main = (run) => app.whenReady().then(run).then(() => app.exit(0), (e) => { console.error(e); app.exit(1); });
module.exports = { shot, open, measure, report, sleep, main };
