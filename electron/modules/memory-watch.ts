/** The app's side of memory-guard.ts: its own processes only (app.getAppMetrics), no other program is asked. */
import { app, webContents, type WebContents } from 'electron';
import * as logger from './logger';
import { CHECK_MS, createMemoryGuard } from './memory-guard';
import { getTelemetryPopout } from './telemetry/page-ipc';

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
    return `${tab ? `tab ${tab.slice(0, 20)}, ` : ''}${canvases} canvases`;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export function startMemoryWatch(): void {
  const guard = createMemoryGuard({
    processes: () => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, kb: m.memory.workingSetSize, cpu: m.cpu.percentCPUUsage })),
    pages: () => {
      const popout = getTelemetryPopout()?.webContents.id;
      return live().map((wc) => ({ pid: wc.getOSProcessId(), page: pageOf(wc), popout: wc.id === popout }));
    },
    about,
    drawing: () => {
      const g = app.getGPUFeatureStatus();
      return `compositing ${g.gpu_compositing}, rasterization ${g.rasterization}, webgl ${g.webgl}`;
    },
    log: (line) => logger.warn(MODULE_NAME, line),
    // a page that is stuck does not reload by itself: its process is ended first. The window stays where it is, and
    // the page keeps its tab and person (they are stored)
    reload: () => {
      const wc = getTelemetryPopout()?.webContents;
      if (!wc) return;
      wc.forcefullyCrashRenderer();
      wc.reload();
    },
    now: () => performance.now(),
  });
  app.on('child-process-gone', (_e, d) => d.type === 'GPU' && d.reason !== 'clean-exit' && guard.graphicsGone(d.reason));
  setInterval(() => void guard.check().catch((err) => logger.warn(MODULE_NAME, `Not checked: ${(err as Error).message}`)), CHECK_MS).unref?.();
}
