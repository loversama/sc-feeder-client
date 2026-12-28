/**
 * The trial themes on the real pages, in software, one browser:
 *   node scripts/themes/shoot.mjs <telemetry build> <feed build> <css dir> <out dir> <themes, comma> [shots, comma]
 * Each page opens in Default, then takes the theme without reloading. What moved, changed its words or is newly cut is listed.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const [, , tele, feed, cssDir, out, themes, only] = process.argv;
const SHOTS = {
  'pilot-1280': ['tele', 'scene=picked&view=pilot', 1280, 842],
  'pilot-1930': ['tele', 'scene=picked&view=pilot', 1930, 1080],
  'party-240': ['tele', 'scene=picked&view=party&set=p5', 1320, 842],
  'few3-1280': ['tele', 'scene=flight&rich=1&still=1&view=party&set=f3', 1280, 842],
  'few4-1078': ['tele', 'scene=flight&rich=1&still=1&view=party&set=f4', 1078, 645],
  'feed-470': ['feed', '', 470, 842],
  // the last seconds of a landing: too fast (red), and down
  'land-25': ['tele', 'scene=land-25&view=pilot', 1280, 842],
  'land-0': ['tele', 'scene=land-0&view=pilot', 1280, 842],
  // not for sending: the worst moments
  'damaged-1280': ['tele', 'scene=damaged&view=pilot', 1280, 842],
  'damaged-1930': ['tele', 'scene=damaged&view=pilot', 1930, 1080],
  'stories-470': ['feed', 'view=stories&set=expand', 470, 1500],
  'party-dead': ['tele', 'scene=picked&view=party&set=o6', 1320, 842],
  'nav-1280': ['tele', 'scene=sheet-nav&view=pilot', 1280, 842],
  'small-420': ['tele', 'scene=picked&view=pilot', 420, 600],
  'nogame': ['tele', 'scene=nogame&view=pilot', 1280, 842],
};
// each theme with a ship of its own maker: OWN=1
const SHIP = { drake: 'DRAK_Cutlass_Black', origin: 'ORIG_300i', kruger: 'KRIG_P72_Archimedes', aegis: 'AEGS_Gladius', anvil: 'ANVL_Hornet_F7C', crusader: 'CRUS_Starlifter_C2', misc: 'MISC_Freelancer', argo: 'ARGO_MOLE', mirai: 'MRAI_Guardian', co: 'CNOU_Mustang_Alpha', greycat: 'GRIN_ROC', tumbril: 'TMBL_Cyclone', gatac: 'GAMA_Railen', esperia: 'ESPR_Prowler', vanduul: 'VNCL_Scythe', banu: 'BANU_Defender', aopoa: 'XNAA_SanTokYai' };
// `crew@1078x645`: any page at any size, only compared, no picture. `sweep` stands for all of them
const VIEWS = ['pilot', 'crew', 'foot', 'minimal', 'log', 'org', 'party', 'cams'];
const SIZES = ['420x600', '1078x645', '1280x842', '1366x768', '1913x714', '1930x1080', '2117x1387', '1078x1871', '2560x720'];
const sweep = (name) => { const [view, w, h] = name.split(/[@x]/); return ['tele', `scene=${view === 'foot' ? 'foot' : 'damaged'}&view=${view}`, Number(w), Number(h), true]; };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = async (dir) => {
  const root = path.resolve(dir);
  const s = createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => s.once('listening', r));
  return s;
};
const servers = { tele: await serve(tele), feed: await serve(feed) };
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'th-shoot-'));
const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => { let b = ''; chrome.stderr.on('data', (d) => { b += d; const m = b.match(/listening on (ws:\S+)/); if (m) ok(m[1]); }); chrome.on('exit', () => no(new Error(b))); });
const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 1 << 28 });
await new Promise((r) => ws.on('open', r));
let id = 0; const pending = new Map();
ws.on('message', (m) => { const d = JSON.parse(m); if (d.id) { pending.get(d.id)(d); pending.delete(d.id); } });
const send = (method, params = {}, sessionId) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); }).then((d) => { if (d.error) throw new Error(`${method}: ${d.error.message}`); return d.result; });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);
const run = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
// the same clock in every run, so that two runs can be compared picture by picture
await cdp('Page.enable');
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{ const D = Date, t0 = D.UTC(2026, 11, 27, 15, 20, 10); const now = () => t0 + Math.floor(performance.now()); window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(now()); } static now() { return now(); } }; }` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the box round a low value reaches 3 px past its digits on purpose: left out while measuring
const MEASURE = `(() => { const rows = []; const noBox = document.createElement('style'); noBox.textContent = '.tl b::after, .tl .tl-v::after { display: none !important; }'; document.head.append(noBox); const all = [...document.querySelectorAll('body *')];
  for (let i = 0; i < all.length; i++) { const e = all[i]; if (e.closest('svg') && e.tagName !== 'svg') continue; const s = getComputedStyle(e); const r = e.getBoundingClientRect(); if (/STYLE|SCRIPT/.test(e.tagName)) continue;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join('').trim();
    const shown = r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    const panel = e.closest('.tl-panel, .void-panel, .story, .bar, .rail, .tick, .ticker')?.querySelector('h3, .ttl, h2, .id b')?.textContent ?? '';
    let cut = false; for (let p = e; p && own && shown; p = p.parentElement) { const o = getComputedStyle(p); if (p === e || o.overflowX !== 'visible') { if (p === e ? e.scrollWidth > e.clientWidth + 1 && s.display !== 'inline' : 0) cut = true; if (p !== e && !/auto|scroll/.test(o.overflowX + o.overflowY)) { const b = p.getBoundingClientRect(); if (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) cut = true; } } }
    const c = String(e.className?.baseVal ?? e.className ?? ''); const mid = e.dataset?.mid ?? (e.dataset ? (e.dataset.mid = String(window.__mid = (window.__mid ?? 0) + 1)) : ''); rows.push([mid, panel.slice(0, 24) + ' ' + e.tagName.toLowerCase() + '.' + c.split(' ')[0], own.slice(0, 40), shown, r.x, r.y, r.width, r.height, cut, /tl-bar|tl-panel|void-panel$|lamp|scope|tl-st|cell|hero/.test(c) || ['svg', 'IMG', 'CANVAS', 'BUTTON', 'LI'].includes(e.tagName), !!e.closest('header, h2, .chip, .rail') ]); }
  noBox.remove(); return rows; })()`;
const compare = (a, b) => {
  const bad = [];
  const after = new Map(b.map((r) => [r[0], r]));
  a.forEach((x) => {
    const y = after.get(x[0]); if (!y || (y[2] !== x[2])) return; const [, where, text, shown, l, t, w, h, cut, box, head] = x;
    if (text && /ago|now|^\d+[sm]$/.test(text)) return;
    if (shown && !y[3] && (text || box)) bad.push(`${where} "${text}" HIDDEN`);
    if (!shown || !y[3]) return;
    if (y[8] && !cut) bad.push(`${where} "${text}" CUT`);
    if (box && !head && (Math.abs(l - y[4]) > 0.6 || Math.abs(t - y[5]) > 0.6 || Math.abs(w - y[6]) > 0.6 || Math.abs(h - y[7]) > 0.6)) bad.push(`${where} "${text}" moved ${[4, 5, 6, 7].map((k) => (y[k] - x[k]).toFixed(1)).join(' ')}`);
    else if (text && (Math.abs(t - y[5]) > 2 || Math.abs(h - y[7]) > 2 )) bad.push(`${where} "${text}" shifted y ${(y[5] - t).toFixed(1)} h ${(y[7] - h).toFixed(1)}`);
  });
  return bad;
};

for (const name of (only === 'sweep' ? VIEWS.flatMap((v) => SIZES.map((z) => `${v}@${z}`)) : only ? only.split(',') : ['pilot-1280', 'pilot-1930', 'party-240', 'feed-470'])) {
  const [site, query, w, h] = SHOTS[name] ?? sweep(name);
  for (const theme of themes.split(',')) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: Number(process.env.SCALE ?? 1), mobile: false });
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await cdp('Page.navigate', { url: `http://127.0.0.1:${servers[site].address().port}/?${query}${process.env.OWN && SHIP[theme] ? `&ship=${SHIP[theme]}` : ''}` });
    await wait(site === 'feed' ? 6500 : name.startsWith('party') ? 3600 : 2200);
    // HIDE=<css selector>: left out of the picture, to compare everything else
    if (process.env.HIDE) await run(`{ const s = document.createElement('style'); s.textContent = ${JSON.stringify(`${process.env.HIDE} { visibility: hidden !important; }`)}; document.head.append(s); } true`);
    if (process.env.OPEN && site === 'feed') await run(process.env.OPEN);
    if (theme !== 'default') {
      const before = await run(MEASURE);
      const css = fs.readFileSync(path.join(cssDir, `${theme}.css`), 'utf8');
      await run(`(async () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.head.append(s); document.documentElement.dataset.theme = ${JSON.stringify(theme)}; window.dispatchEvent(new Event('voidlog:theme')); document.body.offsetHeight; await Promise.all([...document.fonts].map((f) => f.load().catch(() => 0))); await document.fonts.ready; await new Promise((r) => setTimeout(r, 700)); })()`);
      const bad = compare(before, await run(MEASURE)).filter((b) => !name.includes('@') || /CUT|HIDDEN/.test(b));
      console.log(`${theme}-${name}: ${bad.length ? `${bad.length} differences\n   ${[...new Set(bad)].slice(0, Number(process.env.MAX ?? 25)).join('\n   ')}` : 'nothing moved, hidden or cut'}`);
    }
    if (name.includes('@') && !process.env.KEEP) continue;
    // LONG=1 (or LONG="Ворон_Северный"): a very long name in every panel title, to see that it ends in "…" and stays off the word beside it
    if (process.env.LONG) await run(`document.querySelectorAll('.th-title').forEach((t) => { t.textContent = ${JSON.stringify(process.env.LONG === '1' ? 'TheVeryLongPilotHandle-Of-30-X' : process.env.LONG)}; }); true`);
    if (process.env.PROBE) console.log(JSON.stringify(await run(process.env.PROBE), null, 1));
    fs.mkdirSync(out, { recursive: true });
    // CLIP=x,y,w,h: only that piece, as <theme>.webp (the tiles in the settings, see AppearanceSettings.vue)
    const [x, y, width, height] = (process.env.CLIP ?? '').split(',').map(Number);
    const piece = height ? { format: 'webp', quality: 82, clip: { x, y, width, height, scale: 1 } } : { format: 'png' };
    const { data } = await cdp('Page.captureScreenshot', piece);
    fs.writeFileSync(path.join(out, height ? `${theme}.webp` : `${theme}-${name}.png`), Buffer.from(data, 'base64'));
  }
}
ws.close(); chrome.kill(); Object.values(servers).forEach((s) => s.close());
setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(0); }, 400);
