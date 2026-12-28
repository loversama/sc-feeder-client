/** Sign-out: the player sees it at once, however long the clean-up takes. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOut, type SignOutSteps } from '../../electron/modules/sign-out';

function world(over: Partial<SignOutSteps> = {}) {
  const done: string[] = [];
  const step = (name: string) => async () => void done.push(name);
  const steps: SignOutSteps = {
    forget: step('forget'),
    disconnect: () => void done.push('disconnect'),
    announce: () => void done.push('announce'),
    clearWeb: step('clearWeb'),
    tellServer: step('tellServer'),
    guest: step('guest'),
    connect: () => void done.push('connect'),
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
