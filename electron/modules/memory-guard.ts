/**
 * Watches what the app's own processes hold. Past the mark one line goes to the log, saying which process it is, so
 * that the next report names itself. A Telemetry window that stays far too big is loaded again, once in a while.
 * Pure: what is read, written and reloaded is injected.
 */
export type ProcessUse = { pid: number; type: string; kb: number; cpu: number };
/** `page`: the file of one of our own pages, or what else it is. Never an address. */
export type PageProcess = { pid: number; page: string; popout: boolean };

export type MemoryGuardDeps = {
  processes(): ProcessUse[];
  pages(): PageProcess[];
  /** What a page of our own can say about itself (its tab, its canvases); '' for any other. Must not hang. */
  about(pid: number): Promise<string>;
  log(line: string): void;
  /** How the app draws now: by the graphics card or in software. */
  drawing(): string;
  /** The player has a mouse button down or is typing in the popped-out window. */
  busy(): boolean;
  /** Load the popped-out Telemetry window again. `shared`: other pages live in its process. */
  restart(shared: boolean): Promise<void>;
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

/** The graphics process can be lost over and over: this many lines of it in one run. */
export const GONE_LINES = 20;

export function createMemoryGuard(d: MemoryGuardDeps): { check(): Promise<void>; graphicsGone(reason: string): void } {
  let gone = 0;
  let lineAt = -Infinity;
  let reloadAt = -Infinity;
  /** Since when the popped-out window has been too big. */
  let over: number | null = null;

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

      // only the page's own process: with the graphics process big, loading the page again would not help
      const popout = pages.find((w) => w.popout);
      const its = popout && processes.find((p) => p.pid === popout.pid);
      let reload = false;
      if (!its || its.kb <= RELOAD_KB) over = null;
      else if (over === null) over = now;
      // not under the player's hand: the next check tries again
      else if (now - over >= CHECK_MS - SLACK_MS && now - reloadAt >= RELOAD_EVERY_MS && !d.busy()) reload = true;

      if (biggest && (total > TOTAL_KB || biggest.kb > ONE_KB) && now - lineAt >= LINE_EVERY_MS) {
        lineAt = now;
        const page = pages.filter((w) => w.pid === biggest.pid).map((w) => (w.popout ? `${w.page} (popped out)` : w.page)).join(' + ');
        const about = page ? await d.about(biggest.pid) : '';
        d.log(`Memory high: ${mb(total)} in ${processes.length} processes. Biggest: ${biggest.type}${page ? `, ${page}` : ''}, ${mb(biggest.kb)}, ${Math.round(biggest.cpu)} % CPU${about ? `, ${about}` : ''}. Drawing: ${d.drawing()}`);
      }

      if (reload) {
        reloadAt = now;
        over = null;
        d.log(`The Telemetry window held ${mb(its!.kb)} for ${CHECK_MS / 1000} s: loading it again`);
        await d.restart(pages.some((w) => !w.popout && w.pid === popout!.pid));
      }
    },
  };
}
