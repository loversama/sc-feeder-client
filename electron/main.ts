/**
 * Main-process entry (bootstrap). Keeps the startup path tiny and only imports Electron and Node
 * built-ins, so it can always run:
 *
 * - loads the application (app-main.ts) with a dynamic import. A missing module, e.g. when the app
 *   is launched while an update is still being written, becomes a friendly "finishing an update"
 *   dialog with Retry instead of a raw "Uncaught Exception: ERR_MODULE_NOT_FOUND" crash;
 * - `--smoke-test`: loads the whole main-process module graph and the native modules, checks the
 *   packaged files, opens no window and exits 0 (or 1). Used by CI on every OS before a release
 *   (scripts/smoke-packaged.mjs). See CLAUDE.md "Packaging rules".
 */
import { app, dialog } from 'electron';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { isMissingModuleError, preloadBundleProblems, x11CaptureEnv, xwaylandRelaunch } from './startup-guard';

const SMOKE_TEST = process.argv.includes('--smoke-test');

/** Files the packaged app reads from its own directory (app.asar). */
const REQUIRED_APP_FILES = [
  'package.json',
  'dist/index.html',
  'dist/settings.html',
  'dist/theme-preview.html',
  'dist/themes/aegis.css',
  'dist/login.html',
  'dist/event-details.html',
  'dist/web-content.html',
  'dist/telemetry.html',
  'dist/map-window.html',
  'dist/wiki-window.html',
  'dist/search-drop.html',
  'dist/local3d-ask.html',
  'dist/overlay.html',
  'dist/party-overlay.html',
  'dist/compass.html',
  'dist/place-title.html',
  'dist/bodycam-live.html',
  'dist/voidlog-icon.png',
  'dist-electron/preload.mjs',
  'dist-electron/overlay-preload.mjs',
  'dist-electron/party-overlay-preload.mjs',
  'dist-electron/compass-preload.mjs',
  'dist-electron/place-title-preload.mjs',
  'dist-electron/webview-preload.mjs',
  'dist-electron/webcontents-header-preload.mjs',
  'dist-electron/webcontents-view-preload.mjs',
  'dist-electron/planet-tiles.mjs',
  'dist-electron/hud-worker.mjs',
];


async function showUpdateInProgressDialog(err: unknown): Promise<void> {
  const detail = String((err as Error)?.message ?? err).split('\n')[0].slice(0, 300);
  try {
    await app.whenReady();
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      title: 'VOIDLOG.GG',
      message: 'VOIDLOG is finishing an update',
      detail:
        'Please wait a moment and reopen VOIDLOG. If this keeps happening, reinstall it from voidlog.gg.\n\n' +
        `Details: ${detail}`,
      buttons: ['Retry', 'Quit'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) app.relaunch();
  } catch {
    // no dialog possible: fall through and exit
  }
  app.exit(0);
}

/**
 * The 3D builder in a packaged app: the helper beside app.asar starts. A build without the helper (a Mac, where there is no game; a local build without Rust) passes, unless
 * VOIDLOG_SMOKE_HELPER=1 says it has to be there.
 */
async function checkLocal3d(): Promise<string> {
  const folder = path.join(process.resourcesPath, 'local3d');
  const program = path.join(folder, process.platform === 'win32' ? 'voidlog-local3d.exe' : 'voidlog-local3d');
  if (!fs.existsSync(program)) {
    if (process.env.VOIDLOG_SMOKE_HELPER === '1') throw new Error(`the 3D helper is missing: ${program}`);
    return 'no 3D helper in this build';
  }
  for (const text of ['LICENSE-StarBreaker', 'THIRD-PARTY-NOTICES.txt']) {
    if (!fs.existsSync(path.join(folder, text))) throw new Error(`${text} is missing beside the 3D helper`);
  }
  // without arguments it says what is missing and ends: enough to know that it runs here
  const run = spawnSync(program, [], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
  if (run.status !== 1 || !run.stdout.includes('--archive is missing')) throw new Error(`the 3D helper does not run: ${run.error?.message ?? run.status}`);
  return '3D helper starts';
}

/** The thread that reads the game's position text starts from app.asar and answers; on Windows with koffi inside it. */
async function checkReader(): Promise<string> {
  if (process.platform !== 'win32') return 'no screen reader on this system';
  const worker = new Worker(path.join(app.getAppPath(), 'dist-electron', 'hud-worker.mjs'));
  let timer: NodeJS.Timeout | undefined;
  try {
    const answer = await new Promise<{ result?: unknown; error?: string }>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the screen reader gave no answer')), 30_000);
      worker.once('message', resolve);
      worker.once('error', reject);
      // no window: it looks at nothing
      worker.postMessage({ id: 1, known: null, hwnd: 0, cam: null });
    });
    if (answer.result !== 'away') throw new Error(`the screen reader does not work: ${answer.error ?? JSON.stringify(answer)}`);
    return 'screen reader thread answers';
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/**
 * Waits until the processes Electron starts for itself (network service, GPU) are running; they are not yet when the app
 * says it is ready. Exiting while one is still being started ends on Windows, about one time in eight, in an access
 * violation inside Electron (0xC0000005) after everything else has passed. Gives up after 10 s and says so.
 */
async function ownProcessesStarted(): Promise<string> {
  const until = Date.now() + 10_000;
  const running = (): boolean => {
    const all = app.getAppMetrics();
    return all.some((p) => p.type === 'GPU') && all.some((p) => p.serviceName === 'network.mojom.NetworkService');
  };
  while (!running()) {
    if (Date.now() > until) return 'network or GPU process not seen within 10 s';
    await new Promise((r) => setTimeout(r, 50));
  }
  return 'network and GPU process started';
}

async function runSmokeTest(): Promise<void> {
  const result: { ok: boolean; version: string; packaged: boolean; appPath: string; checks: string[]; error?: string } = {
    ok: false,
    version: app.getVersion(),
    packaged: app.isPackaged,
    appPath: app.getAppPath(),
    checks: [],
  };
  try {
    // Modules may read userData at import time: keep the smoke run away from real user data.
    app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-smoke-')));
    process.env.VOIDLOG_SMOKE_TEST = '1';

    const appMain = await import('./app-main');
    if (typeof appMain.startApp !== 'function') throw new Error('app-main has no startApp()');
    result.checks.push('main-process module graph loaded');
    result.checks.push(...appMain.smokeChecks());

    const { default: Database } = await import('better-sqlite3');
    const db = new Database(':memory:');
    const row = db.prepare('SELECT 41 + 1 AS answer').get() as { answer: number };
    db.close();
    if (row.answer !== 42) throw new Error('better-sqlite3 returned a wrong result');
    result.checks.push('better-sqlite3 native module works');

    const missing = REQUIRED_APP_FILES.filter((f) => !fs.existsSync(path.join(app.getAppPath(), f)));
    if (missing.length) throw new Error(`missing app files: ${missing.join(', ')}`);
    result.checks.push(`${REQUIRED_APP_FILES.length} app files present`);

    const preloads = REQUIRED_APP_FILES.filter((f) => /preload\.mjs$/.test(f));
    const bad = preloads.flatMap((f) =>
      preloadBundleProblems(fs.readFileSync(path.join(app.getAppPath(), f), 'utf8')).map((p) => `${f}: ${p}`),
    );
    if (bad.length) throw new Error(`preloads must be self-contained (sandbox): ${bad.join('; ')}`);
    result.checks.push(`${preloads.length} preloads self-contained`);

    result.checks.push(await checkLocal3d());
    result.checks.push(await checkReader());

    await app.whenReady();
    result.checks.push('app ready (no window opened)');
    result.checks.push(await ownProcessesStarted());
    result.ok = true;
  } catch (err) {
    result.error = String((err as Error)?.stack ?? err);
  }
  const line = `VOIDLOG_SMOKE_RESULT ${JSON.stringify(result)}`;
  console.log(line);
  const out = process.env.VOIDLOG_SMOKE_OUT;
  if (out) {
    try {
      fs.writeFileSync(out, JSON.stringify(result, null, 2));
    } catch (err) {
      console.error(`cannot write ${out}: ${err}`);
    }
  }
  app.exit(result.ok ? 0 : 1);
}

async function boot(): Promise<void> {
  if (SMOKE_TEST) return runSmokeTest();
  const relaunch = xwaylandRelaunch(process.platform, process.env, process.argv, process.execPath);
  if (relaunch) {
    // The new process inherits this: its window capturer must use X11 from the start, never the screen-share dialog.
    Object.assign(process.env, x11CaptureEnv(process.platform, process.env, relaunch.args));
    app.relaunch(relaunch);
    app.exit(0);
    return;
  }
  // The same for a start with the player's own --ozone-platform=x11 (read at each capture, so this is early enough).
  Object.assign(process.env, x11CaptureEnv(process.platform, process.env, process.argv));
  try {
    const { startApp } = await import('./app-main');
    startApp();
  } catch (err) {
    console.error('VOIDLOG failed to start:', err);
    if (isMissingModuleError(err)) return showUpdateInProgressDialog(err);
    try {
      await app.whenReady();
      dialog.showErrorBox('VOIDLOG.GG could not start', String((err as Error)?.stack ?? err).slice(0, 2000));
    } catch {
      // ignore
    }
    app.exit(1);
  }
}

void boot();
