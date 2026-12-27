/** Start with the computer and the install number, against stand-ins: nothing of this PC is read or changed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLoginItem, isLoginItem, START_ARGS, type LoginApi } from '../../electron/modules/login-item';
import { keptClientId, type ClientIdStores } from '../../electron/modules/client-id';

const EXE = 'C:\\Programs\\VOIDLOG.GG\\VOIDLOG.GG.exe';

/** Windows' Run list: an entry is "on" for a question only with the same arguments, as Electron answers it. */
function system(entry: { args: string[]; enabled: boolean } | null = null) {
  const state = { entry, writes: 0 };
  const api: LoginApi = {
    get: (q) => ({
      openAtLogin: !!state.entry && state.entry.args.join() === q.args.join(),
      launchItems: state.entry ? [{ path: EXE.toLowerCase(), enabled: state.entry.enabled }] : [],
    }),
    set: (s) => {
      state.writes++;
      state.entry = s.openAtLogin ? { args: s.args, enabled: s.enabled ?? true } : null;
    },
  };
  return { api, state };
}

test('on: one entry that starts hidden, and it is seen to be there', () => {
  const { api, state } = system();
  assert.equal(applyLoginItem(api, EXE, true, false), true);
  assert.deepEqual(state.entry, { args: START_ARGS, enabled: true });
  assert.equal(isLoginItem(api, EXE), true);
});

test('off: the entry an older version left is removed, and none is made', () => {
  for (const entry of [{ args: START_ARGS, enabled: true }, null]) {
    const { api, state } = system(entry);
    assert.equal(applyLoginItem(api, EXE, false, false), false);
    assert.equal(state.entry, null);
  }
});

test('switched off in Task Manager: left alone at a start, on again by the switch in the app', () => {
  const { api, state } = system({ args: START_ARGS, enabled: false });
  applyLoginItem(api, EXE, true, false);
  assert.deepEqual([state.writes, state.entry?.enabled], [0, false]);
  applyLoginItem(api, EXE, true, true);
  assert.equal(state.entry?.enabled, true);
});

function stores(secure: string | null, plain: string | null, broken: Array<'read' | 'write'> = []) {
  const s = { secure, plain, made: 0 };
  const io: ClientIdStores = {
    readSecure: () => {
      if (broken.includes('read')) throw new Error('no key ring');
      return s.secure;
    },
    writeSecure: (id) => {
      if (broken.includes('write')) throw new Error('no key ring');
      s.secure = id;
    },
    readPlain: () => s.plain,
    writePlain: (id) => void (s.plain = id),
    make: () => `new-${++s.made}`,
    warn: () => {},
  };
  return { s, io };
}

test('the install number is made once and is the same at every start after', () => {
  const { s, io } = stores(null, null);
  assert.deepEqual([keptClientId(io), keptClientId(io), keptClientId(io)], ['new-1', 'new-1', 'new-1']);
  assert.deepEqual([s.secure, s.plain], ['new-1', 'new-1']);
});

test('what an older version kept stays: the encrypted copy first, else the plain one', () => {
  assert.equal(keptClientId(stores('a', 'b').io), 'a');
  assert.equal(keptClientId(stores(null, 'b').io), 'b');
  assert.equal(keptClientId(stores('a', null).io), 'a');
});

test('without safe storage it is still kept', () => {
  const { s, io } = stores(null, null, ['read', 'write']);
  assert.deepEqual([keptClientId(io), keptClientId(io)], ['new-1', 'new-1']);
  assert.equal(s.plain, 'new-1');
});
