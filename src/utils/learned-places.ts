/**
 * Each window has its own copy of the place list (shared/places): add the places the server learned, as the main
 * process holds them (electron/modules/learned-places.ts), and every newer copy it sends. Waits at most 500 ms at
 * start, so a window never hangs on it. Adding is one-way: a place once added stays until the window reloads.
 */
import { applyLearnedPlaces } from '../../shared/places/learned';

export async function loadLearnedPlaces(): Promise<void> {
  try {
    const w = window as unknown as {
      logMonitorApi?: { invoke?: <T>(channel: string) => Promise<T> };
      ipcRenderer?: { on?: (channel: string, listener: (event: unknown, view: unknown) => void) => void };
    };
    w.ipcRenderer?.on?.('learned-places', (_event, view) => applyLearnedPlaces(view));
    const api = w.logMonitorApi;
    if (!api?.invoke) return;
    const view = await Promise.race([api.invoke<unknown>('get-learned-places'), new Promise<null>((r) => setTimeout(() => r(null), 500))]);
    applyLearnedPlaces(view);
  } catch {
    // without them the window shows places as before
  }
}
