// Windows only. What the body cam costs the main process: window lists with pictures (0.4.0) against lists without
// pictures plus one kept capture (the fix), with the same page scripts as the app (capture-page.ts, bundled to
// capture-page.cjs beside this file). Captures only windows this probe opens itself in a second process; the "with
// pictures" lists also make thumbnails of other open windows, as 0.4.0 does, which are dropped at once. Nothing is
// saved or sent. Closes itself.
//   electron <this folder>      PROBE_OLD=<lists with pictures, 12; 100 on CI>  PROBE_PICTURES=<100; 300 on CI>
// Result: result.txt beside this file.
const { app, BrowserWindow, desktopCapturer } = require('electron');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const TITLE = 'cam memory probe source';
const OLD = Number(process.env.PROBE_OLD ?? (process.env.CI ? 100 : 12));
const PICTURES = Number(process.env.PROBE_PICTURES ?? (process.env.CI ? 300 : 100));
/** Stop before the memory of this process gets anywhere near a problem (one list can add a few hundred MB). */
const LIMIT_MB = 1200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.join(__dirname, 'result.txt');
const say = (s) => {
  fs.appendFileSync(out, s + '\n');
  console.log(s);
};

if (process.argv.includes('--source')) {
  // the windows to capture, in a process of their own (a process's own windows are captured another way)
  app.setPath('userData', path.join(os.tmpdir(), 'cam-probe-source'));
  app.whenReady().then(() => {
    const made = [TITLE, 'probe other 1', 'probe other 2', 'probe other 3'].map((title, i) => {
      const w = new BrowserWindow({ x: 40 + i * 30, y: 40 + i * 30, width: i ? 800 : 960, height: i ? 500 : 540, title, show: false });
      w.loadURL(`data:text/html,<title>${title}</title><body style="background:%23246;color:white;font:80px sans-serif"><div id=t></div><script>let n=0;setInterval(()=>t.textContent=++n,200)</script>`);
      w.once('ready-to-show', () => w.showInactive());
      return w;
    });
    // the probe asks for the first window to be minimised and restored through this file
    const ctl = path.join(os.tmpdir(), 'cam-probe-ctl');
    setInterval(() => {
      const want = fs.existsSync(ctl) ? fs.readFileSync(ctl, 'utf8') : '';
      if (want === 'minimise' && !made[0].isMinimized()) made[0].minimize();
      if (want === 'restore' && made[0].isMinimized()) made[0].showInactive();
    }, 300);
    setTimeout(() => app.quit(), 280_000);
  });
} else {
  const { startScript, drawScript } = require('./capture-page.cjs');
  app.setPath('userData', path.join(os.tmpdir(), 'cam-probe'));
  const ctl = path.join(os.tmpdir(), 'cam-probe-ctl');
  const measure = () =>
    JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$p=Get-Process -Id ${process.pid}; $g=@{}; try { $c=[Diagnostics.PerformanceCounterCategory]::new('GPU Process Memory').ReadCategory(); foreach($n in 'dedicated usage','total committed'){ $s=0; foreach($v in $c[$n].Values){ if($v.InstanceName -like 'pid_${process.pid}_*'){ $s+=$v.Sample.RawValue } }; $g[$n]=[long]($s/1MB) } } catch {}; @{ handles=$p.HandleCount; private=[long]($p.PrivateMemorySize64/1MB); gpu=$g['dedicated usage']; committed=$g['total committed'] } | ConvertTo-Json -Compress`], { encoding: 'utf8' }));
  const line = (what, m) => say(`${what}: handles ${m.handles}, private ${m.private} MB, graphics ${m.gpu ?? 'n/a'} MB (committed ${m.committed ?? 'n/a'} MB)`);
  const show = (what) => {
    const m = measure();
    line(what, m);
    return m;
  };
  const why = (e) => (e && (e.stack || `${e.name}: ${e.message}`)) || String(e);
  const list = (w, h) => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: w, height: h }, fetchWindowIcons: false });
  /** CPU of all this app's processes over `ms`, in percent of one core. */
  const cpu = async (ms) => {
    app.getAppMetrics();
    await sleep(ms);
    return app.getAppMetrics().reduce((s, m) => s + m.cpu.percentCPUUsage, 0).toFixed(1);
  };
  let source;
  const finish = (code) => {
    source?.kill();
    fs.rmSync(ctl, { force: true });
    say('done');
    app.exit(code);
  };
  setTimeout(() => (say('overall time limit'), finish(1)), 270_000);
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    fs.writeFileSync(out, `Windows ${os.release()}, Electron ${process.versions.electron}\n`);
    fs.rmSync(ctl, { force: true });
    source = spawn(process.execPath, [__dirname, '--source'], { stdio: 'ignore' });
    try {
      await sleep(5000);
      show('at start');
      let found;
      for (let i = 1; i <= 100; i++) found = await list(0, 0);
      show(`after 100 lists without pictures (${found.length} windows)`);
      const s = found.find((x) => x.name === TITLE);
      if (!s) throw new Error('the source window is not in the list');
      say(`CPU without a capture: ${await cpu(8000)} %`);

      // ---- first what 0.4.0 does: a list with pictures for every picture sent
      const before = measure();
      for (let i = 1; i <= OLD; i++) {
        const made = await list(640, 360);
        if (i === 1) say(`thumbnails in the list: ${made.filter((x) => !x.thumbnail.isEmpty()).length} of ${made.length} not empty`);
        await sleep(200);
        const m = measure();
        if (i <= 3 || i % 10 === 0 || i === OLD) line(`after ${i} lists WITH pictures (0.4.0)`, m);
        // without a graphics counter on a PC with a real card: only a few
        if (m.gpu > LIMIT_MB || m.private - before.private > LIMIT_MB || (m.gpu == null && !process.env.CI && i >= 3)) {
          line(`stopped after ${i} lists with pictures (limit)`, m);
          break;
        }
      }
      await sleep(5000);
      show('5 s after the last list with pictures');
      // ---- then the fix: one kept capture, the app's own scripts
      // as in the app: a new hidden window for every open, destroyed to close
      let host = null;
      const size = { width: 640, height: 360 };
      const close = () => {
        host?.destroy();
        host = null;
      };
      const open = async (fps) => {
        close();
        const t = Date.now();
        host = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
        host.webContents.session.setPermissionRequestHandler((_w, p, cb) => cb(p === 'media'));
        await host.loadFile(path.join(__dirname, 'host.html'));
        await Promise.race([host.webContents.executeJavaScript(startScript(s.id, fps, size, true)), sleep(10_000).then(() => Promise.reject(new Error('capture start timed out')))]);
        return Date.now() - t;
      };
      const picture = () => host.webContents.executeJavaScript(drawScript(92, size, false));
      const kind = (u) => (u && u.startsWith('data:') ? `picture of ${u.length} characters` : String(u));
      say(`capture opened at 1 frame a second in ${await open(1)} ms`);
      await sleep(1500);
      say(`first picture: ${kind(await picture())}`);
      show('one capture open');
      let good = 0;
      for (let i = 1; i <= PICTURES; i++) {
        if ((await picture())?.startsWith('data:')) good++;
        await sleep(100);
        if (i % 100 === 0) show(`after ${i} pictures from it (${good} good)`);
      }
      say(`CPU with the capture at 1 frame a second: ${await cpu(8000)} %`);
      fs.writeFileSync(ctl, 'minimise');
      await sleep(6000);
      say(`minimised, 6 s later: ${kind(await picture())}; in the window list: ${(await list(0, 0)).some((x) => x.id === s.id)}`);
      fs.writeFileSync(ctl, 'restore');
      await sleep(3000);
      say(`restored, 3 s later: ${kind(await picture())}`);
      say(`capture opened at 5 frames a second in ${await open(5)} ms`);
      say(`CPU with the capture at 5 frames a second: ${await cpu(8000)} %`);
      for (let i = 3; i <= 8; i++) {
        const fps = i % 2 ? 1 : 5;
        say(`open ${i} at ${fps} frames a second: ${await open(fps).then((ms) => `${ms} ms`, why)}`);
        await sleep(500);
      }
      await sleep(2000);
      show('after 8 opens in total');
      close();
      await sleep(3000);
      show('capture closed');

      finish(0);
    } catch (e) {
      say('failed: ' + why(e));
      finish(1);
    }
  });
}
