/**
 * Puts the app's look on a page, from its preload: before the first paint, and again on every change. The page's own
 * scripts have no part in it. Default is no style and no mark at all, so pages look as they always did.
 */
import { ipcRenderer } from 'electron';

/** `base`: where the style's own addresses (its fonts) start. */
export type Dress = { id: string; css: string; base: string };

const DEFAULT = 'default';
let sheet: CSSStyleSheet | null = null;
let worn = DEFAULT;
let clear = false;

/** A see-through window takes the colour names and nothing else: a theme's own ground would cover the game. */
function coloursOnly(s: CSSStyleSheet): void {
  for (let i = s.cssRules.length - 1; i >= 0; i--) {
    const rule = s.cssRules[i];
    if (!(rule instanceof CSSStyleRule) || !/^:root(\[data-theme=[^\]]*\])?$/.test(rule.selectorText)) s.deleteRule(i);
    else {
      while (rule.cssRules.length) rule.deleteRule(0); // the drawing is nested in it
      for (const name of [...rule.style]) if (!name.startsWith('--')) rule.style.removeProperty(name);
    }
  }
}

const mark = () => {
  const root = document.documentElement;
  if (!root) return false;
  if (worn === DEFAULT) root.removeAttribute('data-theme');
  else root.dataset.theme = worn;
  return true;
};

function put(d: Dress): void {
  let next: CSSStyleSheet | null = null;
  if (d.id !== DEFAULT && d.css) {
    next = new CSSStyleSheet({ baseURL: d.base });
    next.replaceSync(d.css);
    if (clear) coloursOnly(next);
  }
  // adopted sheets come after all of the page's own styles, also those loaded later
  document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((s) => s !== sheet), ...(next ? [next] : [])];
  sheet = next;
  worn = next ? d.id : DEFAULT;
  if (!mark()) {
    const seen = new MutationObserver(() => mark() && seen.disconnect());
    seen.observe(document, { childList: true });
  }
}

/** Parts that measure or draw by themselves look again, once the letters are there. */
async function tell(): Promise<void> {
  void document.documentElement?.offsetWidth; // the fonts start loading when a style asks for them
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1000))]);
  window.dispatchEvent(new Event('voidlog:theme'));
}

/** `seeThrough`: the windows over the game and the views over our own. They change at once, the others over 200 ms. */
export function dressPage({ seeThrough }: { seeThrough: boolean }): void {
  clear = seeThrough;
  const first = ipcRenderer.sendSync('theme:now') as Dress | null;
  if (first?.css) {
    put(first);
    window.addEventListener('DOMContentLoaded', () => void tell(), { once: true });
  }
  ipcRenderer.on('theme:changed', (_e, d: Dress) => {
    if (d.id === worn) return;
    const soft = !clear && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!soft) {
      put(d);
      return void tell();
    }
    const change = document.startViewTransition(() => put(d));
    change.ready
      .then(() => document.getAnimations().forEach((a) => /^::view-transition/.test((a.effect as KeyframeEffect)?.pseudoElement ?? '') && a.effect?.updateTiming({ duration: 200 })))
      .catch(() => {}); // skipped: the look is on all the same
    void change.updateCallbackDone.then(tell);
  });
}
