/**
 * Stills of the party overlay's sizes and sections from the preview build.
 *   xvfb-run -a npx electron scripts/overlay-preview/shots.cjs <out dir> <index.html> [film.html] --no-sandbox
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const [out, index, film] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CASES = [
  ['org', ''], ['org-compact', 'compact=1'], ['party', 'mode=party'], ['multi', 'mode=multi'], ['orgs-folded', 'mode=orgs&scene=shared'],
  ['big-fit-1080', 'mode=big&screen=1080'], ['card', 'status=no-access'],
  ...['two', 'quiet', 'ship', 'org', 'joined', 'left', 'more', 'log'].map((p) => [`p-${p}`, `p=${p}`]),
  ...['org', 'joined', 'more'].flatMap((p) => [[`p-${p}-small`, `p=${p}&scale=0.75&compact=1`], [`p-${p}-large`, `p=${p}&scale=1.5`]]),
  ['p-two-light', 'p=more&bg=light'], ['p-none', 'p=none'],
  ...['five', 'all', 'shared'].map((p) => [`a8-${p}`, `p=${p}`]),
  ...['card', 'ship', 'name', 'left', 'leftship', 'leftorg'].map((w) => [`a9-${w}`, `w=${w}`]),
  ['a9-card-small', 'w=card&scale=0.75&compact=1'], ['a9-card-large', 'w=card&scale=1.5'],
];
app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, frame: false, webPreferences: { backgroundThrottling: false } });
  const shoot = async (name, file, search, wait) => {
    await win.loadFile(file, { search });
    await sleep(wait);
    win.webContents.setZoomFactor(1);
    const r = await win.webContents.executeJavaScript(`(() => { const b = (document.querySelector('.po') || document.querySelector('.self-card')).getBoundingClientRect(); return { x: Math.floor(b.x) - 4, y: Math.floor(b.y) - 4, width: Math.ceil(b.width) + 8, height: Math.ceil(b.height) + 8 }; })()`);
    fs.writeFileSync(path.join(out, `${name}.png`), (await win.webContents.capturePage(r)).toPNG());
    console.log(name, `${r.width - 8}x${r.height - 8}`);
  };
  for (const [name, search] of CASES) await shoot(name, index, search, 2500);
  if (film) {
    await shoot('self-ship', film, 'scene=nav&self=1', 1200);
    await shoot('self-jump', film, 'scene=nav&self=1', 17000);
    await shoot('party-jump', film, 'scene=nav', 17000);
  }
  app.quit();
});
