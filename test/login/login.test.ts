/** Who renews the login, when, and what the website in the app gets. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoginKeeper, ownerOf, playersRefreshCookies, readRenewal, type Renewal } from '../../electron/modules/login-keeper';
import { answerRenewal, withLogin, type SiteLoginDeps } from '../../electron/modules/site-login';

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
let serial = 0;
const jwt = (sub: string, lifeS = 900, iat = Math.floor(Date.now() / 1000)) => `h.${b64({ sub, iat, exp: iat + lifeS, n: ++serial })}.s`;
const user = { userId: 'me', username: 'TestPilot', rsiHandle: null, rsiMoniker: null, avatar: null, roles: ['user'] };
const answer = (status: number, body: unknown) => ({ status, ok: status < 400, json: async () => { if (body === undefined) throw new SyntaxError('not json'); return body; } });

/** A server that, like ours, retires a refresh token once it has been used. */
function world(over: { life?: number; server?: (used: string) => Renewal | Promise<Renewal> } = {}) {
  const w = { access: null as string | null, refresh: 'r0' as string | null, valid: 'r0', calls: 0, lost: 0, keeper: null as unknown as LoginKeeper };
  w.keeper = new LoginKeeper({
    accessToken: () => w.access,
    refreshToken: () => w.refresh,
    request: async (used) => {
      w.calls++;
      await new Promise((r) => setTimeout(r, 5));
      if (over.server) return over.server(used);
      if (used !== w.valid) return { kind: 'rejected' };
      w.valid = `r${w.calls}`;
      return { kind: 'ok', access: jwt('me', over.life), refresh: w.valid, user };
    },
    renewed: (r) => { w.access = r.access; w.refresh = r.refresh; },
    lost: () => { w.lost++; w.access = null; w.refresh = null; },
  });
  return w;
}

test('only a 401 from our own server ends the login', async () => {
  const kind = async (status: number, body?: unknown) => (await readRenewal(answer(status, body) as any)).kind;
  assert.equal(await kind(401, { statusCode: 401, message: 'Refresh token invalid or revoked' }), 'rejected');
  for (const [s, b] of [[401, undefined], [403, { message: 'no' }], [403, undefined], [429, {}], [500, {}], [502, undefined], [200, undefined], [200, { access_token: 'x' }]] as const) assert.equal(await kind(s, b), 'unavailable', `${s}`);
  assert.equal(await kind(200, { access_token: 'a', refresh_token: 'b', user: { id: 'me', username: 'TestPilot' } }), 'ok');
});

test('seven requests at once are one renewal', async () => {
  const w = world();
  const tokens = await Promise.all(Array.from({ length: 7 }, () => w.keeper.fresh()));
  assert.equal(w.calls, 1);
  assert.equal(new Set(tokens).size, 1);
  assert.equal(await w.keeper.fresh(), tokens[0]); // still good: no further renewal
  assert.equal(w.calls, 1);
  w.keeper.stop();
});

test('renews by itself before the token runs out, and never uses a token twice', async () => {
  const w = world({ life: 1 });
  await w.keeper.fresh();
  await new Promise((r) => setTimeout(r, 2400)); // more than two lifetimes, nobody asks
  assert.ok(w.calls >= 3, `renewed ${w.calls} times`);
  assert.ok(w.calls <= 6, `renewed ${w.calls} times`);
  assert.equal(w.lost, 0);
  assert.ok(w.refresh);
  w.keeper.stop();
});

test('no connection: still signed in, and the next try works', async () => {
  let up = false;
  const w = world({ server: () => (up ? { kind: 'ok', access: jwt('me'), refresh: 'r1', user } : { kind: 'unavailable', why: 'offline' }) });
  assert.equal(await w.keeper.fresh(), null);
  assert.deepEqual([w.refresh, w.lost], ['r0', 0]);
  up = true;
  assert.ok(await w.keeper.fresh());
  w.keeper.stop();
});

test('a server that does not answer holds nobody up', async () => {
  const w = world({ server: () => new Promise(() => {}) });
  const t = Date.now();
  assert.equal(await w.keeper.fresh(50), null);
  assert.ok(Date.now() - t < 1000);
  assert.equal(w.refresh, 'r0');
  w.keeper.stop();
});

test('signing in again while an old renewal is refused does not sign out', async () => {
  const w = world({ server: async () => { w.refresh = 'new'; w.access = jwt('me'); return { kind: 'rejected' }; } });
  await w.keeper.renew();
  assert.deepEqual([w.refresh, w.lost], ['new', 0]);
  w.keeper.stop();
});

test('a PC clock that is wrong does not renew without end', async () => {
  const w = world();
  w.access = jwt('me', 900, Math.floor(Date.now() / 1000) - 3600); // by our clock it ran out long ago
  assert.equal(await w.keeper.fresh(), w.access);
  assert.equal(w.calls, 0);
  w.keeper.stop();
});

// --- the website in the app ---

const API = 'https://api.voidlog.gg/api/auth/profile';
function site(over: Partial<SiteLoginDeps> = {}) {
  const token = jwt('me');
  return { token, d: { user: () => 'me', refreshToken: () => 'secret', fresh: async () => token, ...over } as SiteLoginDeps };
}

test('the website gets a good access token on its requests, whatever it holds itself', async () => {
  const { token, d } = site();
  for (const given of [undefined, 'Bearer session-valid', `Bearer ${jwt('me', -5)}`]) assert.equal((await withLogin(API, given ? { authorization: given } : {}, d))[given ? 'authorization' : 'Authorization'], `Bearer ${token}`);
  const theirs = `Bearer ${jwt('somebody-else')}`;
  assert.equal((await withLogin(API, { Authorization: theirs }, d)).Authorization, theirs); // signed in there with another account
  const own = { Cookie: `refresh_token=${jwt('somebody-else')}` };
  assert.deepEqual(await withLogin(API, own, d), own);
  assert.deepEqual(await withLogin('https://api.voidlog.gg/api/auth/login', {}, d), {});
  assert.deepEqual(await withLogin('https://voidlog.gg/_nuxt/x.js', {}, d), {});
  assert.deepEqual(await withLogin(API, {}, site({ user: () => null }).d), {}); // the app is signed out
});

test('only the live connection carries the refresh token, and only on the way out', async () => {
  const { d } = site();
  const h = await withLogin('wss://api.voidlog.gg/production/socket.io/?EIO=4&transport=websocket', { Cookie: 'a=1; refresh_token=old' }, d);
  assert.equal(h.Cookie, 'a=1; refresh_token=secret');
  assert.ok(!JSON.stringify(await withLogin(API, { Cookie: 'a=1' }, d)).includes('secret'));
});

test("the website's own renewal is answered by the app", async () => {
  const { d } = site();
  const a = await answerRenewal([], d);
  assert.equal(a!.status, 200);
  assert.ok(!JSON.stringify(a).includes('secret'));
  assert.equal((await answerRenewal([jwt('me')], d))!.status, 200); // left over from an older version of the app
  assert.equal(await answerRenewal([jwt('somebody-else')], d), null); // that login is the website's own
  assert.equal(await answerRenewal([], site({ user: () => null }).d), null);
  assert.equal((await answerRenewal([], site({ fresh: async () => null }).d))!.status, 503);
  assert.equal((await answerRenewal([], site({ fresh: async () => null, refreshToken: () => null }).d))!.status, 401);
});

test('whose token it is', () => {
  assert.equal(ownerOf(jwt('me')), 'me');
  for (const t of [null, '', 'session-valid', 'a.b.c']) assert.equal(ownerOf(t), null);
});

test("the player's own refresh_token cookies are the ones removed from web sessions", () => {
  const mine = { name: 'refresh_token', value: jwt('me') };
  const theirs = { name: 'refresh_token', value: jwt('someone-else') };
  const other = { name: 'access_token', value: jwt('me') };
  const junk = { name: 'refresh_token', value: 'not-a-token' };
  assert.deepEqual(playersRefreshCookies([mine, theirs, other, junk], 'me'), [mine]);
  assert.deepEqual(playersRefreshCookies([mine], null), []);
});
