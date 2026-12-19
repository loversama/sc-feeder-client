/**
 * Screenshots of the preview build, one at a time, CPU only:
 *   node scripts/telemetry-preview/shoot.mjs <previewDir> <outDir> scene[:view]@WxH ...
 * Needs a Chromium: CHROME_PATH, or google-chrome on the PATH.
 * Also reports anything clipped, overflowing or wasting a lot of height inside a widget.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { WebSocket } from 'ws';

const [, , dir, out, ...shots] = process.argv;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const root = path.resolve(dir);
const server = createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(root) || !fs.existsSync(p)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-shoot-'));
const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--hide-scrollbars=false', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => {
  let buf = '';
  chrome.stderr.on('data', (d) => ((buf += d), (m => m && ok(m[1]))(buf.match(/listening on (ws:\S+)/))));
  chrome.on('exit', () => no(new Error(buf)));
});
const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 1 << 28 });
await new Promise((r) => ws.on('open', r));
let id = 0;
const pending = new Map();
const logs = [];
ws.on('message', (m) => {
  const d = JSON.parse(m);
  if (d.id) (pending.get(d.id)(d), pending.delete(d.id));
  else if (d.method === 'Runtime.exceptionThrown') logs.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
});
const send = (method, params = {}, sessionId) => new Promise((r) => (pending.set(++id, r), ws.send(JSON.stringify({ id, method, params, sessionId })))).then((d) => { if (d.error) throw new Error(`${method}: ${d.error.message}`); return d.result; });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);
await cdp('Runtime.enable');
await cdp('Page.enable');
fs.mkdirSync(out, { recursive: true });

/** Text cut off, large empty bands, or content past its panel (scrolling lists excepted). */
const CHECK = `(() => { const bad = [];
  for (const p of document.querySelectorAll('.tl-panel')) { const name = p.getAttribute('aria-label'); const box = p.getBoundingClientRect();
    for (const e of p.querySelectorAll('.w *')) { const s = getComputedStyle(e); if (s.display === 'none' || !e.getClientRects().length || e.closest('svg')) continue;
      let scroller = e.parentElement, inScroll = false; while (scroller && scroller !== p) { const o = getComputedStyle(scroller); if (/auto|scroll/.test(o.overflowY)) inScroll = true; scroller = scroller.parentElement; }
      const r = e.getBoundingClientRect(); if (!r.width || s.position === 'absolute') continue;
      if (!inScroll && (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.top < box.top + 27)) bad.push(name + ': ' + (e.className || e.tagName) + ' "' + (e.textContent || '').trim().slice(0, 24) + '" outside');
      const pr = e.parentElement.getBoundingClientRect();
      if (s.whiteSpace === 'nowrap' && (r.right > pr.right + 3 || e.scrollWidth > e.clientWidth + 3 && s.display !== 'inline') && s.overflow === 'visible' && e.textContent.trim()) bad.push(name + ': spills "' + e.textContent.trim().slice(0, 24) + '"');
      if (e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && s.overflow !== 'visible' && e.clientWidth) bad.push(name + ': cut "' + e.textContent.trim().slice(0, 30) + '"'); } }
  /* wasted space: the tallest band of a panel with nothing in it */
  for (const p of document.querySelectorAll('.tl-panel')) { const w = p.querySelector('.w'); if (!w) continue; const box = w.getBoundingClientRect(); if (box.height < 60 || box.top > innerHeight) continue;
    const spans = [...w.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return e.getClientRects().length && s.visibility !== 'hidden' && (e.tagName === 'svg' || e.classList.contains('tl-bar') || (e.children.length === 0 && e.textContent.trim()) || e.classList.contains('lamp') || e.classList.contains('gun')); }).map((e) => { const r = e.getBoundingClientRect(); return [Math.max(r.top, box.top), Math.min(r.bottom, box.bottom)]; }).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    let at = box.top, gap = 0; for (const [a, b] of spans) { gap = Math.max(gap, a - at); at = Math.max(at, b); } gap = Math.max(gap, box.bottom - at);
    if (gap > 110 && gap / box.height > 0.34) bad.push(p.getAttribute('aria-label') + ': ' + Math.round(gap) + ' px (' + Math.round(gap / box.height * 100) + '%) empty'); }
  return [...new Set(bad)].slice(0, 14); })()`;

for (const shot of shots) {
  const [, scene, view, q, w, h] = shot.match(/^([\w-]+)(?::(\w+))?(\?[^@]+)?@(\d+)x(\d+)$/);
  await cdp('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
  logs.length = 0;
  await cdp('Page.navigate', { url: `${base}?scene=${scene}${view ? `&view=${view}` : ''}${q ? `&${q.slice(1)}` : ''}` });
  for (let i = 0; i < 60; i++) {
    const r = await cdp('Runtime.evaluate', { expression: 'document.documentElement.dataset.ready' });
    if (r.result.value) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, Number(process.env.SETTLE ?? 1500)));
  const name = `${scene}${view ? `-${view}` : ''}${q ? `-${q.slice(1).replace(/\W+/g, '-')}` : ''}-${w}x${h}.png`;
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, name), Buffer.from(data, 'base64'));
  const issues = (await cdp('Runtime.evaluate', { expression: CHECK, returnByValue: true })).result.value;
  console.log(`${name}${issues?.length ? `\n   ${issues.join('\n   ')}` : ''}${logs.length ? `\n   console: ${[...new Set(logs)].slice(0, 5).join(' | ').slice(0, 900)}` : ''}`);
}
ws.close();
chrome.kill();
server.close();
setTimeout(() => (fs.rmSync(profile, { recursive: true, force: true }), process.exit(0)), 500);
