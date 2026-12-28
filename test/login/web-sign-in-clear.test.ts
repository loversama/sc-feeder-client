/** Sign-out keeps what the player set in the app's own windows. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearDefaultSignIn } from '../../electron/modules/web-sign-in-clear';

test('cookies go, the website\'s storage goes, the app\'s own storage is never cleared as a whole', async () => {
  const asked: { origin?: string; storages: string[] }[] = [];
  await clearDefaultSignIn({ clearStorageData: async (o) => void asked.push(o) }, ['https://voidlog.gg', 'https://voidlog.gg', 'https://www.voidlog.gg']);
  assert.deepEqual(asked, [
    { storages: ['cookies'] },
    { origin: 'https://voidlog.gg', storages: ['localstorage'] },
    { origin: 'https://www.voidlog.gg', storages: ['localstorage'] },
  ]);
});
