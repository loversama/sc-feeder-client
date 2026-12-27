/**
 * "Start with Windows" (and macOS): one ordinary login item for this executable, started with --hidden. No Electron
 * import, so it is tested with a stand-in for the system's list.
 */
export const START_ARGS = ['--hidden'];

type Query = { path: string; args: string[] };
export type LoginApi = {
  get(query: Query): { openAtLogin: boolean; launchItems?: Array<{ path: string; enabled: boolean }> };
  set(settings: Query & { openAtLogin: boolean; enabled?: boolean }): void;
};

/** Switched off outside the app (Task Manager, Windows settings): the entry is there and not enabled. */
export function switchedOffInSystem(api: LoginApi, exe: string): boolean {
  const own = (api.get({ path: exe, args: START_ARGS }).launchItems ?? []).filter((i) => i.path.toLowerCase() === exe.toLowerCase());
  return own.length > 0 && own.every((i) => !i.enabled);
}

export const isLoginItem = (api: LoginApi, exe: string): boolean => api.get({ path: exe, args: START_ARGS }).openAtLogin;

/**
 * Makes the system's entry match the setting. At a start (`byPlayer` false) an entry the player switched off in the
 * system stays off; their own switch in the app turns it on again. Returns whether it now starts with the computer.
 */
export function applyLoginItem(api: LoginApi, exe: string, enabled: boolean, byPlayer: boolean): boolean {
  if (enabled && !byPlayer && switchedOffInSystem(api, exe)) return false;
  api.set({ openAtLogin: enabled, path: exe, args: START_ARGS, ...(enabled ? { enabled: true } : {}) });
  return isLoginItem(api, exe);
}
