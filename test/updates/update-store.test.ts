/** The hourly update check must not undo what the player sees. Run with: npm run test:updates */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPinia, setActivePinia } from 'pinia';
import { useUpdateStore } from '../../src/stores/updateStore';

function world() {
  const on: Record<string, (...a: any[]) => void> = {};
  const api = new Proxy({} as any, { get: (_t, name: string) => (name.startsWith('on') ? (cb: (...a: any[]) => void) => void (on[name] = cb) : () => {}) });
  (globalThis as any).window = { logMonitorApi: api };
  setActivePinia(createPinia());
  const store = useUpdateStore();
  const info = { version: '9.9.9' };
  const say = {
    checking: () => on.onUpdateChecking({}),
    found: (version = info.version) => on.onUpdateAvailable({}, { version }),
    none: () => on.onUpdateNotAvailable({}),
    downloaded: () => on.onUpdateDownloaded({}, info),
    error: () => on.onUpdateError({}, 'offline'),
  };
  return { store, say };
}

test('a downloaded update stays ready through the next checks, offline ones too', () => {
  const { store, say } = world();
  say.found();
  say.downloaded();
  for (const step of [say.checking, () => say.found(), say.error, say.none]) {
    step();
    assert.equal(store.state, 'ready');
  }
});

test('a notice put away stays away for that version, and returns for a newer one', () => {
  const { store, say } = world();
  say.found();
  store.dismissNotification();
  say.checking();
  say.found();
  say.downloaded(); // the download the app does by itself
  assert.equal(store.dismissed, false, 'ready to install is news once');
  store.dismissNotification();
  say.found();
  say.downloaded();
  assert.equal(store.dismissed, true);
  say.found('10.0.0');
  assert.deepEqual([store.state, store.dismissed], ['available', false]);
});
