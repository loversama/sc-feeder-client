/** The /frontend connection: opened only while needed, as a wall-only socket, handed out once the server knows us. */
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { opened, setting } from './link-stubs.cjs';
import { getFrontendSocket, needFrontend, renewFrontend } from '../../electron/modules/frontend-connection';

test('nobody needs it: nothing is opened; the first opens one, the last closes it', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'] });
  assert.equal(opened.length, 0);
  needFrontend('wall', true);
  needFrontend('cams', true);
  assert.equal(opened.length, 1);
  const s = opened[0];
  assert.equal(s.url, 'ws://test.invalid/frontend');
  const auth = await new Promise((done) => s.opts.auth(done));
  assert.deepEqual(auth, { clientId: 'test-client', only: 'wall', token: 'fresh-test-token' });

  s.connected = true;
  s.fire('connect');
  assert.equal(getFrontendSocket(), null, 'the server does not know us yet');
  mock.timers.tick(700);
  assert.equal(getFrontendSocket(), s);

  needFrontend('wall', false);
  assert.equal(s.closed, false);
  needFrontend('cams', false);
  assert.equal(s.closed, true);
  assert.equal(getFrontendSocket(), null);
});

test('another account gets a new connection; signed out none', () => {
  needFrontend('cams', true);
  const before = opened.at(-1);
  renewFrontend(true);
  assert.equal(before.closed, true);
  assert.notEqual(opened.at(-1), before);
  const count = opened.length;
  renewFrontend(false);
  assert.equal(opened.at(-1).closed, true);
  needFrontend('cams', false);
  assert.equal(opened.length, count);
});

test('a server that cannot be reached throws nothing: the socket keeps trying by itself', () => {
  needFrontend('wall', true);
  assert.doesNotThrow(() => opened.at(-1).fire('connect_error', new Error('websocket error')));
  needFrontend('wall', false);
});

test('offline mode: nothing is opened, whoever needs it', () => {
  setting.offline = true;
  const count = opened.length;
  needFrontend('wall', true);
  renewFrontend(true);
  assert.equal(opened.length, count);
  setting.offline = false;
  renewFrontend(true); // switched back: whoever still needs it gets it
  assert.equal(opened.length, count + 1);
  needFrontend('wall', false);
});
