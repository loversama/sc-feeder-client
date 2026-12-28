/**
 * What a theme costs, in one software browser:  node scripts/themes/speed.mjs <telemetry build> <css dir> <themes, comma> [idle seconds] [rounds]
 * Page change: from the click on a key in the rail until the new page is painted (median over all pages and rounds).
 * Idle: the Pilot page left alone while the made-up flight goes on; the browser's working time in ms per second.
 * Themes take turns, so that a busy PC hits all of them alike. Compare with Default, not with another PC.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const [, , dir, cssDir, themes, idle = '60', rounds = '3'] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = createServer((req, res) => {
  const p = path.join(path.resolve(dir), new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  if (!fs.existsSync(p)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-speed-'));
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
await cdp('Emulation.setDeviceMetricsOverride', { width: 1930, height: 1080, deviceScaleFactor: 1, mobile: false });
const open = async (theme) => {
  await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?scene=damaged&view=pilot` });
  await sleep(2500);
  if (theme !== 'default') await run(`(async () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(fs.readFileSync(path.join(cssDir, `${theme}.css`), 'utf8'))}; document.head.append(s); document.documentElement.dataset.theme = ${JSON.stringify(theme)}; window.dispatchEvent(new Event('voidlog:theme')); await document.fonts.ready; })()`);
  await sleep(1500);
};
const change = `(async () => { const out = []; const keys = [...document.querySelectorAll('.rail button')].slice(1);
  for (const k of [...keys, keys[0]]) { const t = performance.now(); k.click(); await new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); })); out.push(performance.now() - t); await new Promise((r) => setTimeout(r, 350)); }
  return out; })()`;
const list = themes.split(','); const got = Object.fromEntries(list.map((t) => [t, { change: [], cpu: [], task: [], style: [] }]));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (let r = 0; r < Number(rounds); r++) for (const theme of r % 2 ? [...list].reverse() : list) {
  await open(theme);
  got[theme].change.push(...(await run(change)));
  if (Number(idle)) {
    await sleep(1500);
    const a = await metrics(), c = cpu(), t = Date.now();
    await sleep(Number(idle) * 1000);
    const b = await metrics(), s = (Date.now() - t) / 1000;
    got[theme].cpu.push((cpu() - c) / s); got[theme].task.push(((b.TaskDuration - a.TaskDuration) * 1000) / s); got[theme].style.push(((b.RecalcStyleDuration + b.LayoutDuration - a.RecalcStyleDuration - a.LayoutDuration) * 1000) / s);
  }
}
for (const t of list) console.log(`${t.padEnd(10)} page change ${median(got[t].change).toFixed(0)} ms (slowest ${Math.max(...got[t].change).toFixed(0)})${Number(idle) ? `, idle: browser ${median(got[t].cpu).toFixed(0)} ms/s, page ${median(got[t].task).toFixed(1)} ms/s, styles and layout ${median(got[t].style).toFixed(1)} ms/s` : ''}`);
ws.close(); chrome.kill(); server.close();
setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(0); }, 400);
