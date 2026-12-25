/**
 * Body cams with a party and two orgs, made-up people (&set=d, scripts/telemetry-preview/people.ts): the tabs combine,
 * the choice is remembered, nobody is there twice, and a party can end and begin while the page is open.
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const SHOTS = process.env.SHOTS;
// MODELS=https://voidlog.gg: with figures and ships, drawn without the graphics card (for pictures)
const MODELS = process.env.MODELS;
if (MODELS) for (const [k, v] of [['use-angle', 'swiftshader'], ['enable-unsafe-swiftshader']]) app.commandLine.appendSwitch(k, v);
let port;
function served() {
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
  port ??= new Promise((done) => {
    const root = path.dirname(PAGE);
    const server = require('node:http').createServer((q, r) => {
      const file = path.join(root, path.normalize(q.url.split('?')[0]));
      if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return r.writeHead(404).end();
      r.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file));
    }).listen(0, '127.0.0.1', () => done(server.address().port));
  });
  return port;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg, extra) => {
  console.log(`${cond ? 'ok' : 'not ok'} - ${msg}${!cond && extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  if (!cond) failures++;
};

async function open(size, query, partition) {
  const [width, height] = size.split('x').map(Number);
  const win = new BrowserWindow({ show: false, width, height: height - 55, useContentSize: true, enableLargerThanScreen: true, webPreferences: { backgroundThrottling: false, offscreen: true, partition } });
  win.setContentSize(width, height - 55);
  const q = { view: 'cams', scene: 'flight', rich: '1', set: 'd', pids: '1', orgs: '2', keep: '1', ...(MODELS ? { models: MODELS } : {}), ...query };
  if (MODELS) await win.loadURL(`http://127.0.0.1:${await served()}/index.html?${new URLSearchParams(q)}`);
  else await win.loadFile(PAGE, { query: q });
  const run = (js) => win.webContents.executeJavaScript(js);
  for (let i = 0; i < 100 && !(await run(`document.querySelectorAll('.wallpage nav button').length > 1`)); i++) await sleep(100);
  await sleep(MODELS ? 9000 : 1500);
  return { win, run };
}

/** The tabs, the marked ones, whose names the panels carry, and whether the tabs fit. */
const LOOK = `(() => {
  const nav = document.querySelector('.wallpage nav');
  const buttons = [...nav.querySelectorAll('button')];
  const text = [...document.querySelectorAll('.wall, .rows')].map((e) => e.textContent).join(' ');
  const PEOPLE = ['Halden', 'Marrow', 'Quillon', 'Osk Veyra', 'Corvane'];
  const titles = [...document.querySelectorAll('.wall header h2, .wall header h3, .wall header b, .wall .who, .wall .name')].map((e) => e.textContent.trim());
  return {
    tabs: buttons.map((b) => b.textContent.trim()),
    on: buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim()),
    people: PEOPLE.filter((n) => text.includes(n)),
    titles,
    roll: [...document.querySelectorAll('.roll button')].map((b) => b.title),
    cut: nav.scrollWidth > nav.clientWidth + 1 || buttons.some((b) => b.scrollWidth > b.clientWidth + 1),
    side: document.querySelector('.wallpage').scrollWidth > document.querySelector('.wallpage').clientWidth + 1,
  };
})()`;

const click = (run, label) => run(`[...document.querySelectorAll('.wallpage nav button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click()`).then(() => sleep(1800));
const names = (roll) => ['Halden', 'Marrow', 'Quillon', 'Osk Veyra', 'Corvane'].filter((n) => roll.some((t) => t.includes(n)));
// one mark per panel: nobody is in two
const once = (roll) => ['Halden', 'Marrow', 'Quillon', 'Osk Veyra', 'Corvane'].every((n) => roll.filter((t) => t.includes(n)).length <= 1);
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function shot(win, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG());
}

const ALL = ['Halden', 'Marrow', 'Quillon', 'Osk Veyra', 'Corvane'];

app.on('window-all-closed', () => {}); // one window after another
app.whenReady().then(async () => {
  const { win, run } = await open('1280x842', {}, 'rooms');
  const see = async (title, on, people) => {
    const v = await run(LOOK);
    check(same(v.on, on), `${title}: marked ${on.join(' + ')}`, v.on);
    check(same(names(v.roll), people) && once(v.roll), `${title}: ${people.join(', ')}, each once`, v.roll);
    await shot(win, `rooms-${title.replace(/[^a-z0-9]+/gi, '-')}`);
    return v;
  };
  const first = await see('never picked', ['All'], ALL);
  check(same(first.tabs, ['All', 'Party', 'All orgs', 'TESTORG', 'WINGS']), 'the tabs', first.tabs);
  await click(run, 'Party');
  await see('party', ['Party'], ['Halden', 'Marrow', 'Quillon']);
  await click(run, 'WINGS');
  await see('party and one org', ['Party', 'WINGS'], ['Halden', 'Marrow', 'Quillon', 'Osk Veyra', 'Corvane']);
  await click(run, 'Party');
  await see('one org', ['WINGS'], ['Marrow', 'Osk Veyra', 'Corvane']);
  await click(run, 'TESTORG');
  await see('both orgs', ['TESTORG', 'WINGS', 'All orgs'], ['Halden', 'Marrow', 'Osk Veyra', 'Corvane']);
  await run('location.reload()');
  await sleep(4000);
  await see('both orgs, opened again', ['TESTORG', 'WINGS', 'All orgs'], ['Halden', 'Marrow', 'Osk Veyra', 'Corvane']);
  await click(run, 'All orgs');
  await see('none left is All', ['All'], ALL);
  await run('window.__wall.party(false)');
  await sleep(2500);
  const gone = await see('the party ended under All', ['All'], ['Halden', 'Marrow', 'Osk Veyra', 'Corvane']);
  check(!gone.tabs.includes('Party'), 'no Party tab without a party', gone.tabs);
  await run('window.__wall.party(true)');
  await sleep(2500);
  await see('a party begins under All', ['All'], ALL);
  win.destroy();

  for (const size of ['420x600', '1078x1225', '1913x714', '1806x1241']) {
    const w = await open(size, {}, `rooms-${size}`);
    const v = await w.run(LOOK);
    // a small window shows the tabs that fit and the rest by sliding them: none may be cut at 420 with two short orgs
    check(!v.cut && !v.side, `${size}: the tabs are whole, nothing scrolls sideways`, v);
    check(once(v.roll) && same(names(v.roll), ALL), `${size}: everybody once`, v.roll);
    await shot(w.win, `rooms-All-${size}`);
    w.win.destroy();
  }
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
});
