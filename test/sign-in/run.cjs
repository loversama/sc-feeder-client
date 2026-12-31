/**
 * The sign-in window's page in a real (hidden) window, with a stand-in for the app: every state, its words, where the
 * keyboard goes, and that nothing is cut off at the smallest size.
 *   npm run test:sign-in        (Linux needs a display: xvfb-run -a …)
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');

const PAGE = path.join(__dirname, '.out', 'index.html');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what, extra) => {
  console.log(`${ok ? 'ok' : 'not ok'} - ${what}${ok ? '' : ` (${JSON.stringify(extra)})`}`);
  if (!ok) failures++;
};

async function open(size = [420, 600]) {
  const win = new BrowserWindow({ show: false, width: size[0], height: size[1], useContentSize: true, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(PAGE);
  const js = (code) => win.webContents.executeJavaScript(code).catch((e) => { throw new Error(`${e.message}: ${code}`); });
  const until = async (code) => {
    for (let i = 0; i < 80; i++, await sleep(50)) if (await js(`!!(${code})`)) return true;
    return false;
  };
  await until(`document.querySelector('h1')`);
  const p = {
    js, until, close: () => win.destroy(),
    lessMotion: async () => { win.webContents.debugger.attach(); await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); },
    text: () => js(`document.querySelector('main').innerText`),
    calls: (name) => js(`standIn.calls.filter((c) => c[0] === ${JSON.stringify(name)}).length`),
    has: (t) => until(`document.querySelector('main').innerText.includes(${JSON.stringify(t)})`),
    click: (t) => js(`[...document.querySelectorAll('main button')].find((b) => b.innerText.trim() === ${JSON.stringify(t)}).click()`),
    focus: () => js(`document.activeElement.id || document.activeElement.innerText?.trim()`),
    set: (what, a) => js(`void (standIn[${JSON.stringify(what)}] = ${JSON.stringify(a)})`),
    fill: (id, v) => js(`(() => { const i = document.getElementById('${id}'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input')); })()`),
    key: async (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await sleep(100); },
    fits: () => js(`(() => { const s = document.querySelector('.sign-in'); return s.scrollHeight <= s.clientHeight && s.scrollWidth <= s.clientWidth; })()`),
    email: async () => { await p.click('Use email and password'); await until(`document.getElementById('password')`); },
  };
  return p;
}

const REASONS = { wrong: 'Wrong username', 'too-many': 'Too many tries', busy: 'isn’t answering', 'no-connection': 'No connection', offline: 'Offline mode is on', 'too-long': 'took too long', 'no-browser': 'didn’t open', failed: 'didn’t work' };

async function main() {
  let p = await open();
  await p.click('Continue with Discord');
  check(await p.has('Waiting for your browser'), 'Discord: waits for the browser');
  await sleep(300);
  check((await p.focus()) === 'h-browser', 'Discord: the heading is read out', await p.focus());
  await p.click('Open the browser again');
  check((await p.calls('authOpenBrowserAgain')) === 1 && (await p.calls('browser')) === 1, 'the browser opens again, in the same sign-in');
  check(await p.has('Opened again'), 'and the button says so');
  await p.click('Copy the link');
  check((await p.has('Link copied')) && (await p.calls('authCopyBrowserLink')) === 1, 'the link can be copied');
  await p.js(`standIn.notOpened()`);
  check((await p.has('The browser didn’t open')) && (await p.calls('browser')) === 1, 'no browser: says so and goes on waiting');
  await p.click('Cancel');
  check(await p.has('Continue with Discord'), 'Cancel leads back');
  check((await p.calls('cancel')) === 1 && !(await p.js(`!!document.querySelector('[role=alert]')`)), 'Cancel is no fault');
  await p.click('Continue with Discord');
  await p.has('Waiting');
  await p.js(`standIn.answer({ success: true, name: 'Test_Ava' })`);
  check(await p.has('Test_Ava'), 'success says who is signed in');
  check(await p.until(`standIn.calls.some((c) => c[0] === 'authCloseLoginWindow')`), 'the window is closed');
  const order = await p.js(`standIn.calls.map((c) => c[0]).filter((c) => /LoginSuccess|CloseLogin/.test(c)).join()`);
  check(order === 'authLoginSuccess,authCloseLoginWindow', 'the app goes on first, then the window closes', order);
  p.close();

  // Cancel while the server is slow: back at once, and a late refusal changes nothing
  p = await open();
  await p.js(`logMonitorApi, void 0`);
  await p.click('Continue with Discord');
  await p.has('Waiting');
  await p.js(`(() => { window.late = standIn.answer; standIn.answer = () => {}; })()`);
  await p.click('Cancel');
  check(await p.has('Continue with Discord'), 'Cancel works while the server is still thinking');
  await p.js(`late({ success: false, reason: 'busy' })`);
  await sleep(300);
  check(!(await p.js(`!!document.querySelector('[role=alert]')`)), 'an answer after Cancel is not shown');
  p.close();

  for (const [reason, words] of Object.entries(REASONS)) {
    p = await open([400, 500]);
    await p.set('browser', { success: false, reason });
    await p.click('Continue with Discord');
    check(await p.has(words), `Discord, ${reason}: says so`, await p.text());
    await sleep(250);
    check(await p.fits(), `Discord, ${reason}: fits at 400x500`);
    await p.email();
    check(!(await p.js(`!!document.querySelector('[role=alert]')`)), `Discord, ${reason}: gone on the next step`);
    await p.set('login', { success: false, reason });
    await p.fill('identifier', 'Test_Ava');
    await p.fill('password', 'made-up');
    await p.click('Sign in');
    check(await p.has(words), `email, ${reason}: says so`, await p.text());
    await sleep(250);
    check(await p.fits(), `email, ${reason}: fits at 400x500`);
    check((await p.js(`document.getElementById('identifier').value`)) === 'Test_Ava', `email, ${reason}: the name stays`);
    p.close();
  }

  p = await open();
  await p.email();
  await sleep(250);
  check((await p.focus()) === 'identifier', 'email: the first field has the keyboard', await p.focus());
  await p.key('Enter');
  check((await p.calls('login')) === 0 && (await p.js(`document.getElementById('identifier').getAttribute('aria-invalid')`)) === 'true', 'an empty form is not sent');
  await p.set('login', 'wait');
  await p.fill('identifier', 'Test_Ava');
  await p.fill('password', 'made-up');
  await p.key('Enter');
  check(await p.has('Signing in…'), 'Enter signs in');
  await p.key('Enter');
  check((await p.calls('login')) === 1, 'pressed twice, sent once');
  await p.key('Escape');
  check(await p.has('Signing in…'), 'Escape does not leave a sign-in that is running');
  await p.js(`standIn.answer({ success: false, reason: 'wrong' })`);
  await p.has('Wrong username');
  check((await p.focus()) === 'password', 'wrong password: straight back into the field', await p.focus());
  await p.key('Escape');
  check(await p.has('Continue with Discord'), 'Escape leads back');
  await p.email();
  check((await p.js(`document.getElementById('password').value`)) === '', 'the password is not kept');
  p.close();

  // the mark turns while we wait, and stands still for a player who asked for less motion
  p = await open();
  const turning = () => p.js(`(() => { const s = getComputedStyle(document.querySelector('.art img')); return s.animationName !== 'none' && s.animationPlayState === 'running'; })()`);
  check(!(await turning()), 'the mark stands still at first');
  await p.click('Continue with Discord');
  await p.has('Waiting');
  check(await turning(), 'the mark turns while waiting');
  await p.lessMotion();
  check(!(await turning()), 'less motion: it stands still');
  p.close();

  p = await open();
  await p.click('Continue without an account');
  check(await p.until(`standIn.calls.some((c) => c[0] === 'authContinueAsGuest') && standIn.calls.some((c) => c[0] === 'authCloseLoginWindow')`), 'without an account: the window closes');
  p.close();
}

app.on('window-all-closed', () => {});
app.whenReady().then(main).then(() => {
  console.log(failures ? `${failures} failed` : 'all passed');
  app.exit(failures ? 1 : 0);
}, (e) => (console.error(e), app.exit(1)));
