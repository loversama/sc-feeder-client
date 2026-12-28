/** Sign-out: the player sees it at once, however long the clean-up takes. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOut, type SignOutSteps } from '../../electron/modules/sign-out';

function world(over: Partial<SignOutSteps> = {}) {
  const done: string[] = [];
  const step = (name: string) => async () => void done.push(name);
  const note = (name: string) => () => void done.push(name);
  const steps: SignOutSteps = {
    forget: step('forget'),
    disconnect: note('disconnect'),
    announce: note('announce'),
    clearWeb: step('clearWeb'),
    tellServer: step('tellServer'),
    guest: step('guest'),
    dropGuest: note('dropGuest'),
    connect: note('connect'),
    signedInAgain: () => false,
    ...over,
  };
  return { done, steps };
}

test('the old connection is closed and the windows told before the slow clean-up', async () => {
  let release = () => {};
  const w = world({ clearWeb: () => new Promise<void>((r) => (release = r)) });
  const running = signOut(w.steps);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(w.done, ['forget', 'disconnect', 'announce']);
  release();
  await running;
  assert.deepEqual(w.done, ['forget', 'disconnect', 'announce', 'tellServer', 'guest', 'connect', 'announce']);
});

test('a server that never answers does not hold the sign-out', async () => {
  const signals: AbortSignal[] = [];
  const hang = (signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<void>(() => {});
  };
  const w = world({ tellServer: hang, guest: hang, limitMs: 10 });
  await signOut(w.steps);
  assert.deepEqual(signals.map((s) => s.aborted), [true, true]);
  assert.deepEqual(w.done.slice(-2), ['connect', 'announce']);
});

test('a sign-in during the clean-up stays: no guest, no second connection, handed out again', async () => {
  let again = false;
  const w = world({ clearWeb: async () => void (again = true), signedInAgain: () => again });
  await signOut(w.steps);
  assert.deepEqual(w.done, ['forget', 'disconnect', 'announce', 'tellServer', 'dropGuest', 'announce']);
});

test('a sign-in while the guest token is asked for wins over the guest', async () => {
  let again = false;
  const w = world({ guest: async () => void (again = true), signedInAgain: () => again });
  await signOut(w.steps);
  assert.ok(!w.done.includes('connect'));
  assert.deepEqual(w.done.slice(-2), ['dropGuest', 'announce']);
});
