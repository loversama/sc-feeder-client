/**
 * The one door to Electron's window list (desktopCapturer.getSources) for the body cam.
 *
 * Linux: Chromium's capturer asks the desktop's screen-share portal (a dialog, one per call) when XDG_SESSION_TYPE
 * says wayland and WAYLAND_DISPLAY is set, whatever --ozone-platform says. Under XWayland the app switches that off at
 * start (startup-guard.ts x11CaptureEnv), so the list comes from X11, where the game (a Wine window) is and where its
 * owner can be checked. If the portal would still be used, nothing is asked at all: a window picked in that dialog can
 * be any window, and it carries no id the owner check could use.
 *
 * Linux also stops after ONE failed or unanswered request until the player switches the body cam on again (`rearm`),
 * so nothing can keep opening dialogs. Electron is injected; this file is tested without it.
 */
import { displayInfo } from './linux-display';

/**
 * Windows: a list with window pictures opens one capture session per open window, and each session leaves graphics
 * memory behind until the app quits (electron/electron#55180; gigabytes in an evening). So the list is always asked
 * for without pictures there; pictures come from one kept stream (held-capture.ts).
 */
export const listsWithoutPictures = (platform: string): boolean => platform === 'win32';

type Env = Record<string, string | undefined>;

/** Chromium's own rule for "use the portal" (webrtc DesktopCapturer::IsRunningUnderWayland). */
export function capturerUsesPortal(platform: string, env: Env): boolean {
  return platform === 'linux' && !!env.XDG_SESSION_TYPE?.startsWith('wayland') && env.WAYLAND_DISPLAY !== undefined;
}

/** Why windows cannot be captured on this setup, or null when they can. */
export function captureBlocker(platform: string, env: Env, argv: string[]): string | null {
  if (platform !== 'linux') return null;
  if (!env.DISPLAY) return 'The body cam is not available on this setup: it needs X11 or XWayland to see the game window.';
  if (capturerUsesPortal(platform, env) || displayInfo(platform, env, argv).mode === 'wayland')
    return 'The body cam is not available on this setup: VOIDLOG runs as a native Wayland app, where the game window cannot be found and checked. Start VOIDLOG without VOIDLOG_WAYLAND to use it.';
  return null;
}

/** A window list on X11 takes well under a second; anything this slow is waiting for somebody. */
export const CAPTURE_LIST_TIMEOUT_MS = 15_000;

export type CaptureGateDeps<O, S> = { platform: string; env: Env; argv: string[]; getSources: (opts: O) => Promise<S[]>; log?: (msg: string) => void; timeoutMs?: number };

export class CaptureGate<O, S> {
  #d: CaptureGateDeps<O, S>;
  #stopped: string | null = null;
  /** Requests really made (tests, diagnostics). */
  calls = 0;

  constructor(d: CaptureGateDeps<O, S>) {
    this.#d = d;
  }

  /** Why nothing may be asked right now, or null. */
  unavailable(): string | null {
    return captureBlocker(this.#d.platform, this.#d.env, this.#d.argv) ?? this.#stopped;
  }

  /** The player switched the body cam on: one more try. */
  rearm(): void {
    this.#stopped = null;
  }

  async sources(opts: O): Promise<S[]> {
    const why = this.unavailable();
    if (why) throw new Error(why);
    this.calls++;
    // the one place every window list goes through, so no caller can ask for pictures on Windows
    if (listsWithoutPictures(this.#d.platform)) return this.#d.getSources({ ...opts, thumbnailSize: { width: 0, height: 0 } });
    if (this.#d.platform !== 'linux') return this.#d.getSources(opts);
    let t: ReturnType<typeof setTimeout> | undefined;
    try {
      const list = await Promise.race([
        this.#d.getSources(opts),
        new Promise<never>((_, no) => (t = setTimeout(() => no(new Error('no answer')), this.#d.timeoutMs ?? CAPTURE_LIST_TIMEOUT_MS))),
      ]);
      // Another request failed while this one was out: that stop holds for this one too.
      if (this.#stopped) throw new Error(this.#stopped);
      return list;
    } catch (err) {
      if (!this.#stopped) {
        this.#stopped = 'The body cam stopped: the system did not let VOIDLOG list the windows. It stays off until you switch it off and on again.';
        this.#d.log?.(`Window list failed (${(err as Error)?.message ?? err}); not asking again until the body cam is switched on again`);
      }
      throw new Error(this.#stopped);
    } finally {
      clearTimeout(t);
    }
  }
}
