import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextUpdateStatus as next, type UpdateSignal, type UpdateStatus } from '../../shared/update-state';

const run = (...e: UpdateSignal[]) => e.reduce<UpdateStatus>(next, { state: 'idle' });
const found: UpdateSignal = { kind: 'found', version: '1.2.0', at: 5, autoDownload: true };

test('nothing newer', () => assert.deepEqual(run({ kind: 'check' }, { kind: 'none', at: 5 }), { state: 'latest', checkedAt: 5 }));
test('found, downloaded, ready', () => {
  assert.deepEqual(run({ kind: 'check' }, found), { state: 'downloading', version: '1.2.0', percent: 0, checkedAt: 5 });
  assert.equal(run(found, { kind: 'progress', percent: 41.7 }).percent, 42);
  assert.deepEqual(run(found, { kind: 'downloaded', version: '1.2.0' }), { state: 'ready', version: '1.2.0', checkedAt: 5 });
});
test('asks first when downloads are not automatic', () => assert.equal(run({ ...found, autoDownload: false } as UpdateSignal).state, 'available'));
test('the hourly check never hides a finished or running download', () => {
  const ready = run(found, { kind: 'downloaded', version: '1.2.0' });
  for (const e of [{ kind: 'check' }, { kind: 'none', at: 9 }, { kind: 'error' }, { ...found, at: 9 }] as UpdateSignal[]) assert.equal(next(ready, e).state, 'ready');
  assert.equal(run(found, { kind: 'progress', percent: 50 }, { kind: 'check' }).percent, 50);
});
test('a newer version replaces one that was ready', () => {
  const s = run(found, { kind: 'downloaded', version: '1.2.0' }, { ...found, version: '1.3.0' } as UpdateSignal);
  assert.equal(s.state, 'downloading');
  assert.equal(s.version, '1.3.0');
});
test('after a failure the player can check again', () => assert.equal(run({ kind: 'check' }, { kind: 'error' }, { kind: 'check' }).state, 'checking'));
