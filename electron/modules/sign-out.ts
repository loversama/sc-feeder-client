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
  /** Tell the windows and everything else that nobody is signed in. */
  announce: () => void;
  /** Sign the embedded website out too. */
  clearWeb: () => Promise<void>;
  tellServer: () => Promise<void>;
  guest: () => Promise<unknown>;
  connect: () => void;
};

export async function signOut(s: SignOutSteps): Promise<void> {
  await s.forget();
  s.disconnect();
  s.announce();
  await s.clearWeb();
  await s.tellServer();
  await s.guest();
  s.connect();
  s.announce(); // now with the guest connection
}
