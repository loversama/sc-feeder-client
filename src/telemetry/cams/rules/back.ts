/**
 * The opened view as a step in the browser's history, so the phone's back gesture and a mouse's back button close it
 * and leave the page alone. The address does not change.
 */
export function backStep(close: () => void) {
  let inside = false;
  const onPop = () => {
    if (!inside) return;
    inside = false;
    close();
  };
  window.addEventListener('popstate', onPop);
  return {
    open() {
      if (inside) return;
      inside = true;
      // The router keeps its own notes in the state: they stay.
      window.history.pushState({ ...window.history.state }, '');
    },
    /** Back by our own button or Esc: the same way as the browser's. */
    back() {
      if (inside) window.history.back();
      else close();
    },
    stop: () => window.removeEventListener('popstate', onPop),
  };
}
