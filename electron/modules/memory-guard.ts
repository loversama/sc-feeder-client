/**
 * Watches what the app's own processes hold. Past the mark one line goes to the log, saying which process it is, so
 * that the next report names itself. A Telemetry window that stays far too big is loaded again, once in a while;
 * each separate window counts for itself.
 * Pure: what is read, written and reloaded is injected.
 */
export type ProcessUse = { pid: number; type: string; kb: number; cpu: number };
/** `page`: the file of one of our own pages, or what else it is. Never an address. */
/** `window`: the number of a separate Telemetry window, 0 for any other page. */
export type PageProcess = { pid: number; page: string; window: number };

export type MemoryGuardDeps = {
  processes(): ProcessUse[];
  pages(): PageProcess[];
  /** What a page of our own can say about itself (its tab, its canvases); '' for any other. Must not hang. */
  about(pid: number): Promise<string>;
  log(line: string): void;
  /** How the app draws now: by the graphics card or in software. */
  drawing(): string;
  /** The player has a mouse button down or is typing in this separate window. */
  busy(window: number): boolean;
  /** Load this separate Telemetry window again. `shared`: other pages live in its process. */
  restart(window: number, shared: boolean): Promise<void>;
  now(): number;
};

export const CHECK_MS = 30_000;
export const TOTAL_KB = 3 * 1024 * 1024;
export const ONE_KB = 1.5 * 1024 * 1024;
export const RELOAD_KB = 2 * 1024 * 1024;
export const LINE_EVERY_MS = 5 * 60_000;
export const RELOAD_EVERY_MS = 10 * 60_000;
/** A check this much early still counts as CHECK_MS after the one before (timers are not exact). */
const SLACK_MS = 1000;

/** The tabs of the Telemetry page. Any other text of a selected tab could be anything, a player's name too. */
const TABS = ['auto', 'pilot', 'crew', 'on foot', 'minimal', 'log', 'org', 'party', 'cams'];
export const tabName = (text: string): string => (TABS.includes(text.trim().toLowerCase()) ? text.trim().toLowerCase() : 'other');

/** A button seen going down counts as held this long at most: letting go outside the window is not always heard. */
const HELD_MS = 30_000;
/** This long after a key the player is still typing. */
const TYPING_MS = 5000;

export function createInputWatch(now: () => number): { saw(type: string): void; busy(): boolean } {
  let down = -Infinity;
  let key = -Infinity;
  return {
    saw(type) {
      if (type === 'mouseDown') down = now();
      else if (type === 'mouseUp') down = -Infinity;
      else if (type === 'keyDown' || type === 'rawKeyDown' || type === 'char') key = now();
    },
    busy: () => now() - down < HELD_MS || now() - key < TYPING_MS,
  };
}

export type RestartIo = {
  /** End the page's process, without a crash report. */
  end(): void;
  /** True once the process is gone; false after `ms`. */
  gone(ms: number): Promise<boolean>;
  reload(): void;
  /** True once the page has loaded; false after `ms`. */
  loaded(ms: number): Promise<boolean>;
  /** Close this window and open it again, where it was. */
  reopen(): void;
};

export const ANSWER_MS = 5000;

/** A process of its own is ended first (a stuck page does not reload itself); a shared one never. */
export async function restartWindow(w: RestartIo, shared: boolean): Promise<void> {
  if (!shared) {
    const gone = w.gone(ANSWER_MS);
    w.end();
    await gone;
  }
  const loaded = w.loaded(ANSWER_MS);
  w.reload();
  if (!(await loaded)) w.reopen();
}

const mb = (kb: number) => `${Math.round(kb / 1024)} MB`;
const poppedOut = (w: PageProcess) => (w.window > 1 ? `${w.page} (popped out ${w.window})` : w.window ? `${w.page} (popped out)` : w.page);

/** The graphics process can be lost over and over: this many lines of it in one run. */
export const GONE_LINES = 20;

export function createMemoryGuard(d: MemoryGuardDeps): { check(): Promise<void>; graphicsGone(reason: string): void } {
  let gone = 0;
  let lineAt = -Infinity;
  const reloadAt = new Map<number, number>();
  /** Since when each separate window has been too big. */
  const over = new Map<number, number>();

  return {
    graphicsGone(reason: string): void {
      if (++gone <= GONE_LINES) d.log(`Graphics process gone (${reason}), ${gone === 1 ? 'the first time' : `${gone} times`} since start. Drawing: ${d.drawing()}`);
    },

    async check(): Promise<void> {
      const now = d.now();
      const processes = d.processes();
      const pages = d.pages();
      const total = processes.reduce((n, p) => n + p.kb, 0);
      const biggest = processes.reduce<ProcessUse | null>((a, p) => (!a || p.kb > a.kb ? p : a), null);

      // only a page's own process: with the graphics process big, loading the page again would not help
      const due: Array<{ window: number; pid: number; kb: number }> = [];
      const windows = pages.filter((w) => w.window);
      for (const n of over.keys()) if (!windows.some((w) => w.window === n)) over.delete(n);
      for (const { window, pid } of windows) {
        const its = processes.find((p) => p.pid === pid);
        const since = over.get(window);
        if (!its || its.kb <= RELOAD_KB) over.delete(window);
        else if (since === undefined) over.set(window, now);
        // not under the player's hand: the next check tries again
        else if (now - since >= CHECK_MS - SLACK_MS && now - (reloadAt.get(window) ?? -Infinity) >= RELOAD_EVERY_MS && !d.busy(window)) due.push({ window, pid, kb: its.kb });
      }

      if (biggest && (total > TOTAL_KB || biggest.kb > ONE_KB) && now - lineAt >= LINE_EVERY_MS) {
        lineAt = now;
        const page = pages.filter((w) => w.pid === biggest.pid).map(poppedOut).join(' + ');
        const about = page ? await d.about(biggest.pid) : '';
        d.log(`Memory high: ${mb(total)} in ${processes.length} processes. Biggest: ${biggest.type}${page ? `, ${page}` : ''}, ${mb(biggest.kb)}, ${Math.round(biggest.cpu)} % CPU${about ? `, ${about}` : ''}. Drawing: ${d.drawing()}`);
      }

      for (const { window, pid, kb } of due) {
        reloadAt.set(window, now);
        over.delete(window);
        d.log(`${window > 1 ? `Telemetry window ${window}` : 'The Telemetry window'} held ${mb(kb)} for ${CHECK_MS / 1000} s: loading it again`);
        await d.restart(window, pages.some((w) => w.window !== window && w.pid === pid));
      }
    },
  };
}
