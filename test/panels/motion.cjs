/**
 * The change from one page to another in a real (hidden) Electron window, for Default and every look with a motion of
 * its own: the new page is complete in its first picture, the old one gone, all is over within 250 ms, only transform and opacity
 * move, a further click goes straight on, Auto may switch in the middle of a click, no scrollbar comes or goes, an alarm
 * has nothing over it, and with reduced motion nothing moves. Draws with the telemetry preview; part of npm run test:panels.
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const THEMES = (process.env.ONLY || 'default,drake,origin,banu,aegis,argo,mirai,aopoa,vanduul').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TOOLS = `
  window.tab = (name) => [...document.querySelectorAll('.rail button')].find((b) => b.textContent.trim() === name).click();
  window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // over when nothing moves any more: a busy machine starts late
  window.rest = async () => { await wait(250); for (let i = 0; i < 60 && (moving().length || old()); i++) await wait(50); };
  window.host = () => document.querySelector('.wg-host');
  window.panels = () => Object.fromEntries([...document.querySelectorAll('.wg > [data-id]')].map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.id, [r.x, r.y, r.width, r.height].map((n) => Math.round(n)).join()]; }));
  window.old = () => document.querySelectorAll('.th-shutter').length;
  window.moving = () => document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition) && a.playState !== 'finished' && a.effect.target?.closest('.wg') && (a.effect.target.matches('.wg-i, .th-shutter, .scope.under > *, .tl-panel > .in > .body')));
  window.look = () => ({ ends: moving().map((a) => a.effect.getComputedTiming().endTime), moves: [...new Set(moving().flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))))].filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)), old: old(), bar: host().offsetWidth - host().clientWidth });
  true`;

app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 700, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
  win.webContents.setFrameRate(60);
  const cdp = (m, p) => win.webContents.debugger.sendCommand(m, p);
  const run = (code) => win.webContents.executeJavaScript(code);
  let failures = 0;
  const check = (name, ok, got) => {
    console.log(`${ok ? 'ok' : 'not ok'} - ${name}${ok ? '' : ` ${JSON.stringify(got)}`}`);
    if (!ok) failures++;
  };
  const open = async (query, width, height, theme) => {
    await win.loadFile(PAGE, { query });
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    if (theme !== 'default') await run(`document.documentElement.dataset.theme = '${theme}'; dispatchEvent(new Event('voidlog:theme'))`);
    await run(TOOLS);
  };

  for (const theme of THEMES) {
    await open({ scene: 'flight', view: 'pilot' }, 1930, 1080, theme);
    const rest = {};
    for (const name of ['Crew', 'On foot', 'Log', 'Org', 'Pilot']) {
      const now = await run(`(async () => { tab('${name}'); await wait(0); return { ...look(), words: host().innerText.length, page: Object.keys(panels()).length }; })()`);
      await sleep(400);
      const then = await run('({ ...look(), page: Object.keys(panels()).length })');
      rest[name] = await run('panels()');
      check(`${theme}, ${name}: complete at once, over within 250 ms, then still`, now.page === then.page && now.words > 20 && now.ends.every((e) => e <= 250) && (name === 'Org' || now.ends.length > 1) && !then.ends.length && !then.old, { now, then });
      check(`${theme}, ${name}: only transform and opacity, no scrollbar comes or goes`, now.moves.every((m) => m === 'transform' || m === 'opacity') && now.bar === then.bar, { now, then });
    }
    const quick = await run(`(async () => { const most = []; for (const n of ['Crew', 'Log', 'On foot', 'Org', 'Crew', 'Pilot', 'Log', 'Pilot', 'Crew']) { tab(n); await wait(35); most.push(old()); } await rest(); return { most, end: panels(), ...look() }; })()`);
    check(`${theme}: nine quick clicks end on the last page, with nothing left over`, JSON.stringify(quick.end) === JSON.stringify(rest.Crew) && !quick.old && !quick.ends.length && Math.max(...quick.most) <= 40, quick);
  }

  // Auto: leaves the ship in the middle of a click's change, and a click in the middle of Auto's
  await open({ scene: 'flight', view: 'auto' }, 1930, 1080, 'default');
  const start = await run('panels()');
  await run('(window.__vitals = { hr: 80 }, __push(), true)');
  await sleep(1100);
  const foot = await run('({ page: panels(), ...look() })');
  check('Auto follows by the same change and comes to rest', 'footvitals' in foot.page && !foot.old && !foot.ends.length, foot);
  await run('(tab("Log"), window.__vitals = null, __push(), true)');
  await sleep(700);
  check('Auto never moves a page that was picked', 'timeline' in (await run('panels()')) && !('ship' in (await run('panels()'))), await run('panels()'));
  await sleep(1800);
  const both = await run('(async () => { tab("Auto"); await wait(40); tab("Log"); await wait(40); tab("Auto"); await wait(400); return { page: panels(), ...look() }; })()');
  check('a click in the middle of a change to Auto goes straight on', JSON.stringify(both.page) === JSON.stringify(start) && !both.old, { both, start });

  await cdp('Emulation.setDeviceMetricsOverride', { width: 1737, height: 1013, deviceScaleFactor: 1, mobile: false });
  await sleep(60);
  check('a new window size moves nothing', !(await run('look()')).ends.length, await run('look()'));

  // a page that scrolls, scrolled down
  await open({ scene: 'flight', view: 'pilot' }, 420, 600, 'default');
  const low = await run('(async () => { host().scrollTop = 9999; tab("Minimal"); await wait(0); const now = { ...look(), high: host().scrollHeight }; await wait(400); return { now, then: { ...look(), high: host().scrollHeight } }; })()');
  check('small window: the height is right at once and nothing that moves makes it longer', low.now.high === low.then.high && low.now.bar === low.then.bar, low);

  await open({ scene: 'damaged', view: 'log' }, 1930, 1080, 'drake');
  const alarm = await run(`(async () => { tab('Pilot'); await wait(0); const hit = (a, b) => { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); return p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1; };
    const red = [...document.querySelectorAll('.wg > * > .t-bad')]; return { red: red.length, moves: red.filter((r) => moving().some((a) => a.effect.target === r.parentElement || r.contains(a.effect.target))).length, over: red.filter((r) => [...document.querySelectorAll('.th-shutter')].some((o) => hit(r, o))).length }; })()`);
  check('an alarm is there in the first picture, standing still, with nothing over it', alarm.red > 0 && !alarm.over && !alarm.moves, alarm);

  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const calm = await run('(async () => { tab("On foot"); await wait(0); return look(); })()');
  check('reduced motion: the new page is just there', !calm.ends.length && !calm.old, calm);
  app.exit(failures ? 1 : 0);
});
