/**
 * A quit goes through although a timer keeps opening its window again (electron/modules/quit-guard.ts).
 * One timer stops when asked, one does not care: will-quit must still come, with no window left.
 *
 *   npm run test:quit        (Linux needs a display: xvfb-run -a …)
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { initQuitGuard, quitStarted } = require(path.join(__dirname, '.out', 'quit-guard.cjs'));

const fail = (msg) => {
  console.log(`not ok - ${msg}`);
  app.exit(1);
};
const hidden = () => new BrowserWindow({ show: false });

app.whenReady().then(() => {
  let stopped = false;
  initQuitGuard([() => (stopped = true)]);
  // closes slowly, like a window with a page in it: the timers run while the app is closing
  const slow = hidden();
  slow.once('close', (e) => {
    e.preventDefault();
    setTimeout(() => slow.destroy(), 600);
  });
  const reopening = (stops) => {
    let w = hidden();
    setInterval(() => {
      if (w.isDestroyed() && !(stops && stopped)) w = hidden();
    }, 50);
  };
  reopening(true);
  reopening(false);
  app.on('will-quit', () => {
    if (!stopped || !quitStarted()) return fail('the parts were not told to stop');
    const left = BrowserWindow.getAllWindows().length;
    if (left) return fail(`${left} windows left at will-quit`);
    console.log('ok - will-quit came, no window left');
    app.exit(0);
  });
  setTimeout(() => fail('will-quit never came'), 8000);
  setTimeout(() => app.quit(), 200);
});
