/** The "Place names on arrival" card in Settings, from the settings preview build: electron settings.cjs <settings.html> <out dir> */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const [page, out] = process.argv.filter((a) => !a.startsWith('--')).slice(-2);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1100, height: 900, useContentSize: true, frame: false, webPreferences: { backgroundThrottling: false } });
  await win.loadFile(page);
  await new Promise((r) => setTimeout(r, 1500));
  for (const theme of ['default', 'drake']) {
    if (theme !== 'default') await win.webContents.insertCSS(fs.readFileSync(path.join(path.dirname(page), 'themes', `${theme}.css`), 'utf8'));
    const rect = await win.webContents.executeJavaScript(`(() => {
      document.documentElement.dataset.theme = '${theme}';
      const el = document.querySelector('[data-test="place-title-test"]');
      let card = el; while (card.parentElement && !card.querySelector('[data-test="place-title-switch"]')) card = card.parentElement;
      card.scrollIntoView({ block: 'center' });
      const b = card.getBoundingClientRect();
      return { x: Math.floor(b.x), y: Math.floor(b.y), width: Math.ceil(b.width), height: Math.ceil(b.height) };
    })()`);
    await new Promise((r) => setTimeout(r, 700));
    fs.writeFileSync(path.join(out, `settings-${theme}.png`), (await win.webContents.capturePage(rect)).toPNG());
  }
  app.quit();
});
