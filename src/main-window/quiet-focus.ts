/**
 * Chromium focuses the first button of a new window and draws its focus ring, as if someone had pressed
 * Tab. Drop that one; real keyboard focus afterwards shows as usual.
 */
export function quietFirstFocus(): void {
  let until = Date.now() + 2000;
  const off = () => (until = 0);
  window.addEventListener('keydown', off, { once: true });
  window.addEventListener('pointerdown', off, { once: true });
  document.addEventListener('focusin', (e) => Date.now() < until && (e.target as HTMLElement).blur());
}
