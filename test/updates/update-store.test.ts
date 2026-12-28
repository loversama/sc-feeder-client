/** The hourly update check must not undo what the player sees. Run with: npm run test:updates */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPinia, setActivePinia } from 'pinia';
import { useUpdateStore } from '../../src/stores/updateStore';
import { nextUpdateStatus, STALLED_MS, type UpdateStatus } from '../../shared/update-state';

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
    progress: () => on.onUpdateDownloadProgress({}, 10, 1, 1, 10),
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

test('an install that fails is shown, and can be tried again; a later check that fails is not', () => {
  const { store, say } = world();
  say.found();
  say.downloaded();
  store.installUpdate();
  say.error();
  assert.equal(store.state, 'error');
  store.checkForUpdate(); // Retry
  say.found();
  say.downloaded();
  assert.equal(store.state, 'ready');
  say.error(); // the hourly check, not the install
  assert.equal(store.state, 'ready');
  store.installUpdate();
  say.error();
  assert.equal(store.state, 'error', 'the second try is heard too');
});

test('a download that stopped moving without a word is offered again', (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const { store, say } = world();
  say.found();
  say.progress();
  now += STALLED_MS - 1;
  say.found();
  assert.equal(store.state, 'downloading');
  now += 1;
  say.found();
  assert.equal(store.state, 'available');
  store.startDownload();
  assert.equal(store.state, 'downloading');
});

test('About page: a failed install and a dead download are said there too', () => {
  const ready: UpdateStatus = { state: 'ready', version: '9.9.9' };
  assert.equal(nextUpdateStatus(ready, { kind: 'error' }).state, 'ready');
  assert.deepEqual(nextUpdateStatus(ready, { kind: 'install-failed' }), { state: 'failed', version: '9.9.9', checkedAt: undefined, install: true });
  const found = (s: UpdateStatus, at: number) => nextUpdateStatus(s, { kind: 'found', version: '9.9.9', at, autoDownload: true });
  const moving = nextUpdateStatus(found({ state: 'idle' }, 0), { kind: 'progress', percent: 10, at: 1000 });
  assert.equal(found(moving, 1000 + STALLED_MS - 1).state, 'downloading');
  assert.equal(found(moving, 1000 + STALLED_MS).state, 'available');
});
