/**
 * The motion rule in a real (hidden) Electron window: a click on another tab glides the panels that stay, fades
 * the rest and is over within 280 ms; a second click goes on from where they are; nothing moves on a resize or
 * with reduced motion. Draws with the telemetry preview; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TOOLS = `
  window.tab = (name) => [...document.querySelectorAll('.rail button')].find((b) => b.textContent.trim() === name).click();
  window.later = () => new Promise((r) => setTimeout(r, 0));
  window.panels = () => Object.fromEntries([...document.querySelector('.wg').children].map((e) => {
    const r = e.getBoundingClientRect();
    return [e.dataset.subject, { x: Math.round(r.x), y: Math.round(r.y), out: !!e.dataset.out, moves: e.getAnimations().length }];
  }));
  window.running = () => document.getAnimations().filter((a) => a.effect.target && a.effect.target.closest && a.effect.target.closest('.wg, .rail') && a.playState !== 'finished' && !(a instanceof CSSAnimation)).map((a) => a.effect.getComputedTiming().endTime);
  true`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 700, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
  win.webContents.setFrameRate(60);
  // the page's size is set here, not the window's: a test machine's screen is often smaller, and a page that scrolls swaps
  const sized = (width, height) => win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await win.loadFile(PAGE, { query: { scene: 'flight', view: 'pilot' } });
  win.webContents.debugger.attach('1.3');
  await sized(1930, 1080);
  await sleep(1500);
  const run = (code) => win.webContents.executeJavaScript(code);
  await run(TOOLS);
  let failures = 0;
  const check = (name, ok, got) => {
    console.log(`${ok ? 'ok' : 'not ok'} - ${name}${ok ? '' : ` ${JSON.stringify(got)}`}`);
    if (!ok) failures++;
  };

  check('the page is the size the test needs, and fits it', await run('innerWidth === 1930 && document.querySelector(".wg-host").scrollHeight <= document.querySelector(".wg-host").clientHeight'), await run('[innerWidth, innerHeight]'));
  const start = await run('panels()');
  const first = await run('tab("On foot"), later().then(() => ({ panels: panels(), ends: running() }))');
  check('a click moves panels, the old ones fade', first.ends.length > 1 && Object.values(first.panels).some((p) => p.out), first);
  check('nothing lasts longer than 280 ms', first.ends.every((e) => e <= 280), first.ends);
  await sleep(400);
  const foot = await run('({ panels: panels(), ends: running() })');
  check('then all is still and what left is gone', !foot.ends.length && Object.values(foot.panels).every((p) => !p.out && !p.moves), foot);
  check('a panel about the same thing is kept', 'vitals' in start && 'vitals' in foot.panels, [Object.keys(start), Object.keys(foot.panels)]);

  const quick = await run('(async () => { tab("Pilot"); await new Promise((r) => setTimeout(r, 60)); const mid = panels(); tab("Crew"); await later(); return { mid, next: panels() }; })()');
  const jumped = Object.keys(quick.mid).filter((k) => !quick.mid[k].out && quick.next[k] && !quick.next[k].out && Math.hypot(quick.next[k].x - quick.mid[k].x, quick.next[k].y - quick.mid[k].y) > 250);
  check('a second click goes on from where the panels are', !jumped.length, { jumped, ...quick });
  await sleep(400);

  await sized(1737, 1013);
  await sleep(80);
  check('nothing moves when the window changes its size', !(await run('running()')).length, await run('panels()'));

  await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const calm = await run('tab("On foot"), later().then(() => ({ panels: panels(), ends: running() }))');
  check('reduced motion: the new page is just there', !calm.ends.length && Object.values(calm.panels).every((p) => !p.out), calm);
  app.exit(failures ? 1 : 0);
});
