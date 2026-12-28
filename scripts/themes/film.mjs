/**
 * A film of the tabs changing, picture by picture with the clock held, so a busy PC can't make it jerk:
 *   node scripts/themes/film.mjs <telemetry build> <css dir> <themes, comma> <out dir> [width height scene]
 * <theme>/0001.jpg ..., and list.json: how long each stands, in 60ths of a second, and what is happening.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const [, , dir, cssDir, themes, out, W = '1930', H = '1080', scene = 'flight'] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer((req, res) => {
  const p = path.join(path.resolve(dir), new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!fs.existsSync(p)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-film-'));
const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const url = await new Promise((ok) => { let b = ''; chrome.stderr.on('data', (d) => { b += d; const m = b.match(/listening on (ws:\S+)/); if (m) ok(m[1]); }); });
const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 1 << 28 });
await new Promise((r) => ws.on('open', r));
let id = 0; const waiting = new Map();
ws.on('message', (m) => { const d = JSON.parse(m); waiting.get(d.id)?.(d); waiting.delete(d.id); });
const send = (method, params = {}, sessionId) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); }).then((d) => { if (d.error) throw new Error(`${method}: ${d.error.message}`); return d.result; });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);
const run = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const metrics = async () => Object.fromEntries((await cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
/** Working time of the whole browser (its drawing processes too), in ms. */
const cpu = () => {
  const kids = new Map();
  const stat = (pid) => { try { const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); return f.slice(f.lastIndexOf(')') + 2).split(' '); } catch { return null; } };
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) { const s = stat(pid); if (s) kids.set(Number(pid), [Number(s[1]), Number(s[11]) + Number(s[12])]); }
  const mine = (pid) => { for (let p = pid, n = 0; p > 1 && n < 12; p = kids.get(p)?.[0] ?? 0, n++) if (p === chrome.pid) return true; return false; };
  return [...kids].filter(([pid]) => mine(pid)).reduce((a, [, [, t]]) => a + t, 0) * 10;
};
await cdp('Page.enable'); await cdp('Performance.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: Number(W), height: Number(H), deviceScaleFactor: 1, mobile: false });
const open = async (theme) => {
  await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?scene=${scene}&view=pilot` });
  await sleep(2500);
  if (theme !== 'default') await run(`(async () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(fs.readFileSync(path.join(cssDir, `${theme}.css`), 'utf8'))}; document.head.append(s); document.documentElement.dataset.theme = ${JSON.stringify(theme)}; window.dispatchEvent(new Event('voidlog:theme')); await document.fonts.ready; })()`);
  await sleep(1500);
};

const shot = async (file) => fs.writeFileSync(file, Buffer.from((await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 90 })).data, 'base64'));
const HOLD = `
  window.held = () => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition) && a.effect?.target?.matches?.('.wg-i, .th-shutter, .scope.under > *, .tl-panel > .in > .body, .main > *'));
  window.tab = (n) => [...document.querySelectorAll('.rail button')].find((b) => b.textContent.trim() === n).click();
  // does it, waits for the page to change, and holds the clock of everything that moves
  window.go = async (f) => { for (const a of window.all ?? []) if (a.playState === 'paused') a.play(); const changed = new Promise((r) => { const o = new MutationObserver(() => (o.disconnect(), r())); o.observe(document.querySelector('.wg'), { childList: true }); setTimeout(r, 4000); }); f(); await changed; await new Promise((r) => setTimeout(r, 0)); window.all = held(); for (const a of all) a.pause(); return Math.max(0, ...all.map((a) => a.effect.getComputedTiming().endTime)); };
  window.to = async (t) => { for (const a of all) { if (a.playState === 'finished') continue; if (a.effect.getComputedTiming().endTime <= t) a.finish(); else a.currentTime = t; } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); };`;
const FRAME = 1000 / 60;
const STEPS = [
  ['A click: Pilot to On foot', `tab('On foot')`],
  ['A click: On foot to Pilot', `tab('Pilot')`],
  ['A click: Pilot to Crew', `tab('Crew')`],
  ['Two quick clicks: Log, then On foot', `tab('Log')`, `tab('On foot')`],
  ['A click on Auto', `tab('Auto')`],
  ['Auto: you left the ship', `(window.__vitals = { hr: 80 }, __push())`],
  ['Auto: back in the ship', `(window.__vitals = null, __push())`],
  ['Reduced motion goes on in the middle of a click, then another click', `tab('Crew')`, `tab('Log')`, 'reduce'],
];
for (const theme of themes.split(',')) {
  await open(theme); await run(HOLD);
  const dirOf = path.join(out, theme); fs.mkdirSync(dirOf, { recursive: true });
  const list = []; // [picture, how many of 60 a second, caption, moving]
  let n = 0;
  const picture = async (times, caption, moving) => { const f = `${String(++n).padStart(4, '0')}.jpg`; await shot(path.join(dirOf, f)); list.push([f, times, caption, moving]); };
  await picture(40, 'Pilot', false);
  for (const [caption, first, second, reduce] of STEPS) {
    let end = await run(`go(() => ${first})`), t = 0;
    if (second) {
      for (; t < 65; t += FRAME) { await run(`to(${t})`); await picture(1, caption, true); }
      if (reduce) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      end = await run(`go(() => ${second})`); t = 0;
    }
    for (; t <= end + FRAME; t += FRAME) { await run(`to(${t})`); await picture(1, caption, true); }
    await sleep(caption.startsWith('Auto: you') ? 4200 : 200); // straight back would take Auto longer
    await picture(50, caption, false);
  }
  await cdp('Emulation.setEmulatedMedia', { features: [] });
  fs.writeFileSync(path.join(dirOf, 'list.json'), JSON.stringify(list));
  console.log(theme, n, 'pictures');
}
ws.close(); chrome.kill(); server.close();
setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(0); }, 400);
