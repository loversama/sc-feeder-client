/**
 * The order of a sign-out. What the player sees comes first: the connection made for the account is closed and the
 * windows are told before anything slow. Clearing web storage took almost a minute on a busy app, and for that long
 * the app still looked signed in and stayed connected as the old account.
 *
 * Electron-free: auth-manager.ts hands in the steps (test/login/sign-out.test.ts).
 */
export type SignOutSteps = {
  /** Forget the login, in memory and on disk. */
  forget: () => Promise<void> | void;
  disconnect: () => void;
  /** Tell the windows and everything else who is signed in now. */
  announce: () => void;
  /** Sign the embedded website out too. */
  clearWeb: () => Promise<void>;
  tellServer: (signal: AbortSignal) => Promise<void>;
  guest: (signal: AbortSignal) => Promise<unknown>;
  dropGuest: () => void;
  connect: () => void;
  /** Somebody signed in while this sign-out was still cleaning up. */
  signedInAgain: () => boolean;
  /** How long the server gets for each request. */
  limitMs?: number;
};

/** A request that has its time: after it the sign-out goes on, whether or not the step heeds its signal. */
async function within(ms: number, step: (signal: AbortSignal) => Promise<unknown>): Promise<void> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      abort.abort();
      resolve();
    }, ms);
  });
  try {
    await Promise.race([step(abort.signal), late]);
  } catch {
    // the server not answering never keeps anybody signed in
  } finally {
    clearTimeout(timer);
  }
}

export async function signOut(s: SignOutSteps): Promise<void> {
  const limit = s.limitMs ?? 8000;
  await s.forget();
  s.disconnect();
  s.announce();
  await s.clearWeb();
  await within(limit, s.tellServer);
  if (!s.signedInAgain()) await within(limit, s.guest);
  if (s.signedInAgain()) {
    // The new sign-in keeps its connection; the clean-up may have taken the web pages' copy of it, so it is handed out again.
    s.dropGuest();
    s.announce();
    return;
  }
  s.connect();
  s.announce(); // now with the guest connection
}
