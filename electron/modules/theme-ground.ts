/** The ground of our windows, seen before a page draws and while a window is being resized: in the look's colour. */
import type { WebContents } from 'electron';

type Ground = { setBackgroundColor(c: string): void; webContents: WebContents };
/** With the colour each has in Default. */
const grounds = new Map<Ground, string>();
let look: string | null = null;

/** `own`: the colour in Default. For our own windows and the views that show the website. */
export function keepGround(g: Ground, own: string): void {
  grounds.set(g, own);
  g.webContents.once('destroyed', () => grounds.delete(g));
  if (look) g.setBackgroundColor(look);
}

/** null = Default. */
export function setGround(color: string | null): void {
  look = color;
  for (const [g, own] of grounds) if (!g.webContents?.isDestroyed()) g.setBackgroundColor(color ?? own);
}
