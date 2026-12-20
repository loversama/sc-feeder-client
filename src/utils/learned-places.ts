/**
 * Each window has its own copy of the place list (shared/places): add the places the server learned, as the main
 * process holds them (electron/modules/learned-places.ts). Waits at most 500 ms, so a window never hangs on it.
 */
import { applyLearnedPlaces } from '../../shared/places/learned';

export async function loadLearnedPlaces(): Promise<void> {
  try {
    const api = (window as unknown as { logMonitorApi?: { invoke?: <T>(channel: string) => Promise<T> } }).logMonitorApi;
    if (!api?.invoke) return;
    const view = await Promise.race([api.invoke<unknown>('get-learned-places'), new Promise<null>((r) => setTimeout(() => r(null), 500))]);
    applyLearnedPlaces(view);
  } catch {
    // without them the window shows places as before
  }
}
