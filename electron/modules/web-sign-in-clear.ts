/**
 * What a sign-out takes out of web storage. The website's sign-in goes; what the player set in the app's own windows
 * (pinned tab, panel size, body cam picks and so on) stays. Both live in the default session, so it is cleared by
 * address, never as a whole.
 *
 * Electron-free (test/login/web-sign-in-clear.test.ts).
 */
type Storage = 'cookies' | 'localstorage';
export type ClearableSession = { clearStorageData: (o: { origin?: string; storages: Storage[] }) => Promise<void> };

export async function clearDefaultSignIn(session: ClearableSession, websiteOrigins: string[]): Promise<void> {
  await session.clearStorageData({ storages: ['cookies'] });
  for (const origin of new Set(websiteOrigins)) await session.clearStorageData({ origin, storages: ['localstorage'] });
}
