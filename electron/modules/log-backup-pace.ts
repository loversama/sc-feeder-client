/**
 * How an old log goes to the server: never while the game runs, and slowly. A player can have years of them, and sent
 * as fast as the disk reads they are more than the server can take. No Electron import.
 */
export const CHUNK_SIZE = 512 * 1024;
/** Between two chunks the server gets: half a megabyte a second at most. */
export const SEND_GAP_MS = 1000;
/** Nothing is sent (signed out, or no account): only the reading here, which needs no more than a breath. */
export const READ_GAP_MS = 75;
/** How often it looks again while it waits. */
export const WAIT_MS = 5000;

export type PaceDeps = {
  gameRunning(): boolean;
  signedIn(): boolean;
  /** The server takes uploads now. */
  connected(): boolean;
  sleep(ms: number): Promise<void>;
  /** The next piece; false at the end of the file. Hands back how to send it. */
  next(): Promise<(() => void) | false>;
};

/** 'stopped': the game started. The file is not done, and is read again from its start later. */
export async function sendPaced(d: PaceDeps): Promise<'done' | 'stopped'> {
  for (;;) {
    // signed in but not connected: wait here, so that nothing piles up to go out all at once
    while (!d.gameRunning() && d.signedIn() && !d.connected()) await d.sleep(WAIT_MS);
    if (d.gameRunning()) return 'stopped';
    const send = await d.next();
    if (!send) return 'done';
    const goes = d.connected();
    send();
    await d.sleep(goes ? SEND_GAP_MS : READ_GAP_MS);
  }
}
