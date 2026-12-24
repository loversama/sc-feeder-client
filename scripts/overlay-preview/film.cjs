/**
 * Films of the overlay's effects (mp4, 30 fps) and a sheet of frames per film. Software drawing, off screen.
 *   npx vite build --config scripts/overlay-preview/vite.config.ts
 *   xvfb-run -a npx electron scripts/overlay-preview/film.cjs <out dir> [name=query ...] --no-sandbox
 */
const { app, BrowserWindow } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const out = path.resolve(args[0] || 'films');
const films = (args.slice(1).length ? args.slice(1) : ['nav-jump=scene=nav', 'ship-hits=scene=hits', 'on-foot=scene=foot']).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
const SIZE = 720;
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});

async function film(name, query) {
  const win = new BrowserWindow({ width: SIZE, height: SIZE, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  let frame = null;
  win.webContents.on('paint', (_e, _d, image) => (frame = image));
  win.webContents.setFrameRate(30);
  await win.loadFile(path.join(__dirname, '.out', 'film.html'), { search: query });
  while (!frame) await new Promise((r) => setTimeout(r, 30));
  const { width, height } = frame.getSize();
  const file = path.join(out, `${name}.mp4`);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-s', `${width}x${height}`, '-r', '30', '-i', '-', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise((r) => ff.on('close', r));
  const t0 = Date.now();
  let written = 0;
  for (let done = false; !done; ) {
    await new Promise((r) => setTimeout(r, 16));
    const want = Math.floor(((Date.now() - t0) * 30) / 1000);
    const bytes = frame.toBitmap();
    while (written < want) {
      written++;
      if (!ff.stdin.write(bytes)) await new Promise((r) => ff.stdin.once('drain', r));
    }
    done = await win.webContents.executeJavaScript('!!window.done');
  }
  ff.stdin.end();
  await closed;
  win.destroy();
  const secs = written / 30;
  const tiles = 30;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', `fps=${tiles / secs},scale=480:-1,tile=6x5:padding=4:color=white`, '-frames:v', '1', path.join(out, `${name}-sheet.png`)]);
  console.log(`${name}.mp4 ${secs.toFixed(1)} s ${width}x${height}`);
}

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const [name, query] of films) await film(name, query);
  app.quit();
});
