import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardSends, isAppPage, isSiteUrl, isWebLink, mayCarrySignIn } from '../../shared/site-scope';

const ELSEWHERE = [
  'https://example.com/', 'https://example.com/api/x', 'https://example.com/?u=voidlog.gg', 'https://example.com/voidlog.gg/api/',
  'https://voidlog.gg.example.com/', 'https://notvoidlog.gg/', 'https://xvoidlog.gg/', 'https://other.voidlog.gg/', 'https://voidlog.gg@example.com/',
  'https://user:pw@voidlog.gg/', 'https://voidlog.gg:8443/', 'http://voidlog.gg/', 'http://api.voidlog.gg/', 'ws://api.voidlog.gg/',
  'https://killfeed.sinfulshadows.com/', 'http://localhost:3001/', 'data:text/html,hi', 'javascript:1', 'about:blank', 'blob:https://voidlog.gg/1', 'file:///C:/x.html', '', null, undefined, 5,
];

test('only voidlog.gg over https counts as the website', () => {
  for (const u of ['https://voidlog.gg', 'https://voidlog.gg/user/x?a=1#b', 'https://www.voidlog.gg/', 'HTTPS://VOIDLOG.GG/map']) assert.equal(isSiteUrl(u), true, u);
  for (const u of [...ELSEWHERE, 'https://api.voidlog.gg/']) assert.equal(isSiteUrl(u), false, String(u));
});

test('the sign-in goes to the website and the API only', () => {
  for (const u of ['https://voidlog.gg/api/x', 'https://api.voidlog.gg/telemetry/me', 'wss://api.voidlog.gg/socket.io/?x=1']) assert.equal(mayCarrySignIn(u), true, u);
  for (const u of ELSEWHERE) assert.equal(mayCarrySignIn(u), false, String(u));
});

test('local servers only in development, only ours', () => {
  assert.equal(isSiteUrl('http://localhost:3001/map', true), true);
  assert.equal(mayCarrySignIn('http://localhost:5324/api', true), true);
  for (const u of ['http://localhost:9999/', 'http://127.0.0.1:3001/', 'https://localhost:3001/']) assert.equal(mayCarrySignIn(u, true), false, u);
  assert.equal(isSiteUrl('http://localhost:5324/', true), false, 'the API is not a page');
});

test("the app's own pages", () => {
  const root = 'file:///C:/Program%20Files/App/resources/app.asar/dist';
  assert.equal(isAppPage('file:///c:/program files/app/resources/app.asar/dist/index.html#x', root), true);
  for (const u of ['file:///C:/Program%20Files/App/resources/app.asar/dist-other/x.html', 'file:///C:/Program%20Files/App/resources/app.asar/dist/../secret.html', 'file:///C:/Program%20Files/App/resources/app.asar/dist/..%2fsecret.html', 'file://server/Program%20Files/App/resources/app.asar/dist/x.html', 'https://voidlog.gg/'])
    assert.equal(isAppPage(u, root), false, u);
  assert.equal(isAppPage('file:///x', null), false);
  assert.equal(isAppPage('http://localhost:5173/index.html', root, 'http://localhost:5173/'), true);
  assert.equal(isAppPage('http://localhost:5173/index.html', root, null), false);
});

test('only web links go to the browser', () => {
  assert.equal(isWebLink('https://example.com'), true);
  for (const u of ['file:///etc/passwd', 'ms-settings:x', 'javascript:1', 'steam://run/1', '']) assert.equal(isWebLink(u), false, u);
});

test('a window moved on to the website is sent nothing about the player', () => {
  const got: string[] = [];
  let url = '';
  const wc = { getURL: () => url, send: (channel: string, ..._a: unknown[]) => void got.push(channel) };
  guardSends(wc, (u) => isAppPage(u, 'file:///app/dist', 'http://localhost:5173'));
  const channels = ['telemetry-page:show', 'telemetry-page:frame', 'log-update', 'kill-feed-event', 'auth-status-changed', 'auth-data-updated', 'voidlog-map:frame'];
  const through = (at: string) => {
    url = at;
    got.length = 0;
    channels.forEach((c) => wc.send(c, {}));
    return [...got];
  };
  assert.deepEqual(through('file:///app/dist/web-content.html'), channels);
  assert.deepEqual(through('http://localhost:5173/telemetry.html'), channels, 'the dev server is ours');
  assert.deepEqual(through(''), channels, 'nothing loaded yet');
  for (const at of ['https://voidlog.gg/map', 'https://example.com/', 'HTTPS://VOIDLOG.GG/']) assert.deepEqual(through(at), ['auth-data-updated', 'voidlog-map:frame'], at);
});
