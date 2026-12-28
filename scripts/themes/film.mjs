/**
 * A film of the tabs changing, picture by picture with the clock held, so a busy PC can't make it jerk:
 *   node scripts/themes/film.mjs <telemetry build> <css dir> <themes, comma> <out dir> [width height tabs scene]
 * <theme>/0001.png ... at 60 pictures a second, and a strip of stills in <theme>-<n>-<tab>-<ms>.png.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const [, , dir, cssDir, themes, out, W = '1930', H = '1080', path1 = 'Crew,On foot,Pilot,Log,Org,Pilot', scene = 'flight'] = process.argv;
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
const HOLD = `window.held = () => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition) && a.effect?.target?.matches?.('.wg > *, .th-shutter, .scope.under > *, .main > *'));`;
for (const theme of themes.split(',')) {
  await open(theme); await run(HOLD);
  const dirOf = path.join(out, theme); fs.mkdirSync(dirOf, { recursive: true });
  let n = 0, k = 0; const next = () => path.join(dirOf, `${String(++n).padStart(4, '0')}.jpg`);
  const rest = async (count) => { const first = next(); await shot(first); for (let i = 1; i < count; i++) fs.copyFileSync(first, next()); };
  await rest(40);
  for (const tab of path1.split(',')) {
    k++;
    const end = await run(`(async () => { [...document.querySelectorAll('.rail button')].find((b) => b.textContent.trim() === ${JSON.stringify(tab)}).click(); await new Promise((r) => setTimeout(r, 0)); const h = held(); for (const a of h) a.pause(); window.all = h; return Math.max(0, ...h.map((a) => a.effect.getComputedTiming().endTime)); })()`);
    for (let t = 0, i = 0; t <= end + 17; t = ++i * (1000 / 60)) {
      await run(`(async () => { for (const a of all) { if (a.effect.getComputedTiming().endTime <= ${t}) a.finish(); else a.currentTime = ${t}; } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()`);
      await shot(next());
      if (i % 3 === 0) fs.copyFileSync(path.join(dirOf, `${String(n).padStart(4, '0')}.jpg`), path.join(out, `${theme}-${k}-${tab.replace(' ', '')}-${String(Math.round(t)).padStart(3, '0')}.jpg`));
    }
    await rest(45);
  }
  console.log(theme, n, 'pictures');
}
ws.close(); chrome.kill(); server.close();
setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(0); }, 400);
