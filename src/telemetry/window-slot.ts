/**
 * Which separate window this page is in, and where it keeps its tab. The address carries the number (`?w=2`; none
 * is window 1, or the main window) and, on the first load only, the tab to open on (`tab=`).
 */
const query = () => new URLSearchParams(globalThis.location?.search ?? '');

export const windowSlot = (): number => Number(query().get('w')) || 1;

/** The main window and every separate one remember their own tab; window 1 keeps the name it always had. */
export function viewKey(standalone: boolean, slot = windowSlot()): string {
  if (!standalone) return 'telemetry.view';
  return slot === 1 ? 'telemetry.view.window' : `telemetry.view.window.${slot}`;
}

/** Take the tab asked for with the opening, once: a reload then finds the one last chosen here. */
export function takeOpeningTab(): void {
  const q = query();
  const tab = q.get('tab');
  if (!tab) return;
  localStorage.setItem(viewKey(true), tab);
  q.delete('tab');
  const rest = q.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}`);
}
