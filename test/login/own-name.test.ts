/** What the signed-in player is called, and where "my profile" leads. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownName, ownProfilePath } from '../../shared/own-name';
import { readRenewal } from '../../electron/modules/login-keeper';

const made = { username: 'pilot.abcdefghjk', rsiHandle: null };

test('a made-up username is never what the player is called while there is a name', () => {
  assert.equal(ownName({ ...made, displayName: 'Test Ava' }), 'Test Ava');
  assert.equal(ownName({ ...made, rsiHandle: 'Test_Ava' }), 'Test_Ava');
  assert.equal(ownName({ username: 'Test_Bo' }), 'Test_Bo'); // an older server sends no displayName
  assert.equal(ownName(null), null);
});

test('"my profile" never goes to a made-up username', () => {
  assert.equal(ownProfilePath(made), '/settings/account');
  assert.equal(ownProfilePath({ ...made, rsiHandle: 'Test_Ava' }), '/user/Test_Ava');
  assert.equal(ownProfilePath({ username: 'Test_Bo', rsiHandle: 'Other' }), '/user/Test_Bo');
  assert.equal(ownProfilePath(null, 'Test_Cy'), '/user/Test_Cy');
});

test('a renewal keeps the shown name beside the username', async () => {
  const r = await readRenewal({ status: 200, ok: true, json: async () => ({ access_token: 'a', refresh_token: 'b', user: { id: 'me', username: made.username, displayName: 'Test Ava' } }) } as never);
  assert.equal(r.kind, 'ok');
  if (r.kind === 'ok') assert.deepEqual([r.user.username, r.user.displayName], [made.username, 'Test Ava']);
});
