/** The app's side of memory-guard.ts: its own processes only (app.getAppMetrics), no other program is asked. */
import { app, webContents, type WebContents } from 'electron';
import * as logger from './logger';
import { CHECK_MS, createInputWatch, createMemoryGuard, restartWindow, tabName } from './memory-guard';
import { getTelemetryPopouts, openTelemetryPopout } from './telemetry/page-ipc';

const MODULE_NAME = 'Memory';
/** A page stuck in a loop answers nothing. */
const ANSWER_MS = 2000;
const ABOUT = `JSON.stringify([document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim() ?? '', document.querySelectorAll('canvas').length])`;

/** The file name of a page of ours; anything else is somebody's website and stays unnamed. */
function pageOf(wc: WebContents): string {
  const url = wc.getURL();
  const dev = process.env['VITE_DEV_SERVER_URL'];
  if (!url.startsWith('file:') && !(dev && url.startsWith(dev))) return 'web page';
  return new URL(url).pathname.split('/').pop() || 'index.html';
}

const live = () => webContents.getAllWebContents().filter((wc) => !wc.isDestroyed());

async function about(pid: number): Promise<string> {
  const wc = live().find((w) => w.getOSProcessId() === pid && pageOf(w) !== 'web page');
  if (!wc) return '';
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ANSWER_MS)));
  try {
    const answer = await Promise.race([wc.executeJavaScript(ABOUT) as Promise<string>, late]);
    if (answer === null) return 'the page does not answer';
    const [tab, canvases] = JSON.parse(answer) as [string, number];
    return `${tab ? `tab ${tabName(tab)}, ` : ''}${canvases} canvases`;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/** True when `event` comes within `ms`. */
function within(wc: WebContents, event: 'render-process-gone' | 'did-finish-load', ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (came: boolean) => {
      clearTimeout(timer);
      wc.removeListener(event as 'did-finish-load', yes);
      resolve(came);
    };
    const yes = () => done(true);
    const timer = setTimeout(() => done(false), ms);
    wc.once(event as 'did-finish-load', yes);
  });
}

export function startMemoryWatch(): void {
  const inputs = new WeakMap<WebContents, ReturnType<typeof createInputWatch>>();
  app.on('web-contents-created', (_e, wc) => {
    const input = createInputWatch(() => performance.now());
    inputs.set(wc, input);
    wc.on('input-event', (_event, i) => input.saw(i.type));
  });
  const guard = createMemoryGuard({
    processes: () => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, kb: m.memory.workingSetSize, cpu: m.cpu.percentCPUUsage })),
    pages: () => {
      const popouts = getTelemetryPopouts();
      return live().map((wc) => ({ pid: wc.getOSProcessId(), page: pageOf(wc), window: popouts.find((p) => p.win.webContents.id === wc.id)?.slot ?? 0 }));
    },
    about,
    drawing: () => {
      const g = app.getGPUFeatureStatus();
      return `compositing ${g.gpu_compositing}, rasterization ${g.rasterization}, webgl ${g.webgl}`;
    },
    log: (line) => logger.warn(MODULE_NAME, line),
    busy: (window) => {
      const wc = getTelemetryPopouts().find((p) => p.slot === window)?.win.webContents;
      return !!wc && !!inputs.get(wc)?.busy();
    },
    // the page keeps its tab and person (they are stored), the window its place
    restart: async (window, shared) => {
      const win = getTelemetryPopouts().find((p) => p.slot === window)?.win;
      if (!win) return;
      const wc = win.webContents;
      await restartWindow(
        {
          // ended from outside, not crashed: no crash report and no dump. Nothing of ours listens for this window.
          end: () => void process.kill(wc.getOSProcessId()),
          // a reload from inside the event ends the whole app (seen with Electron 41): a moment later
          gone: async (ms) => {
            const came = await within(wc, 'render-process-gone', ms);
            await new Promise((r) => setTimeout(r, 200));
            return came;
          },
          reload: () => wc.reload(),
          loaded: (ms) => within(wc, 'did-finish-load', ms),
          reopen: () => {
            win.destroy();
            openTelemetryPopout({ slot: window });
          },
        },
        shared,
      );
    },
    now: () => performance.now(),
  });
  app.on('child-process-gone', (_e, d) => d.type === 'GPU' && d.reason !== 'clean-exit' && guard.graphicsGone(d.reason));
  setInterval(() => void guard.check().catch((err) => logger.warn(MODULE_NAME, `Not checked: ${(err as Error).message}`)), CHECK_MS).unref?.();
}
