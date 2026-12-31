/** The one male/female choice of this run (body-choice.ts), wired to the sign-in, the server and the windows. */
import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { getAuthStatus, getFreshAccessToken, onAuthChange } from './auth-manager';
import { bodyChoiceStore, type Choice } from './body-choice';
import { SERVER_API_URL } from './server-config';

const EVERY_MS = 5 * 60_000;
const listeners = new Set<() => void>();
/** For the paired displays, which are no window of ours. */
export const onFigureBody = (heard: () => void): void => void listeners.add(heard);
let store: ReturnType<typeof bodyChoiceStore> | null = null;

async function account(choice?: Choice) {
  const token = await getFreshAccessToken();
  if (!token) return null;
  const res = await fetch(`${SERVER_API_URL}/api/users/me/settings/body`, {
    ...(choice ? { method: 'PUT', body: JSON.stringify(choice) } : {}),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  // 404: a server from before this; the choice stays on this PC and is offered again
  return res.ok ? ((await res.json()) as { body: unknown; at: unknown }) : null;
}

export function figureBody(): ReturnType<typeof bodyChoiceStore> {
  if (store) return store;
  const made = bodyChoiceStore({
    file: path.join(app.getPath('userData'), 'figure-body.json'),
    userId: () => getAuthStatus().userId,
    account,
    changed: (body) => {
      for (const heard of listeners) heard();
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('telemetry-page:body-changed', body);
    },
  });
  store = made;
  onAuthChange(() => void made.sync());
  setInterval(() => void made.sync(), EVERY_MS).unref?.();
  void made.sync();
  return made;
}
