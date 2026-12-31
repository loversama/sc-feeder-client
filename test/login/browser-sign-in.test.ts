/** Signing in through the player's browser: what we accept on 127.0.0.1. Run with: npm run test:login */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { get } from 'node:http';
import { browserSignInUrl, cancelBrowserSignIn, openBrowserAgain, signInThroughBrowser, type BrowserAnswer } from '../../electron/modules/browser-sign-in';

const CODE = 'c'.repeat(43);
const ask = (url: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; body: string; headers: any }>((done, failed) => {
    get(url, { headers, agent: false }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => done({ status: res.statusCode!, body, headers: res.headers }));
    }).on('error', failed);
  });

/** Starts a sign-in and hands over the address the browser was sent to. */
async function begin(waitMs?: number) {
  let opened!: (url: URL) => void;
  const url = new Promise<URL>((done) => (opened = done));
  const answer: Promise<BrowserAnswer> = signInThroughBrowser('https://voidlog.gg', async (u) => opened(new URL(u)), waitMs);
  const at = await url;
  const port = at.searchParams.get('port')!;
  const state = at.searchParams.get('state')!;
  const local = (q: Record<string, string> = { code: CODE, state }, path = '/') => `http://127.0.0.1:${port}${path}?${new URLSearchParams(q)}`;
  return { at, port, state, local, answer };
}
const closed = (url: string) => assert.rejects(ask(url), /ECONNREFUSED|ECONNRESET|socket hang up/);

test('the website gets a port, a challenge and a state; the right answer gives the code and its verifier', async () => {
  const s = await begin();
  assert.equal(s.at.origin + s.at.pathname, 'https://voidlog.gg/login/app');
  assert.ok(Number(s.port) >= 1024);
  assert.equal(s.at.searchParams.get('with'), 'discord');
  const res = await ask(s.local());
  assert.equal(res.status, 200);
  assert.match(res.body, /postMessage\('voidlog-app-signed-in',"https:\/\/voidlog\.gg"\)/);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(!res.body.includes(CODE));
  const a = await s.answer;
  assert.equal(a.kind, 'code');
  if (a.kind !== 'code') return;
  assert.equal(a.code, CODE);
  assert.equal(createHash('sha256').update(a.verifier).digest('base64url'), s.at.searchParams.get('challenge'));
  assert.ok(!s.at.href.includes(a.verifier));
  assert.ok(a.wanted());
  await closed(s.local()); // one answer only
});

test('anything else is refused and we go on waiting', async () => {
  const s = await begin();
  const bad = [s.local({ code: CODE, state: 'x'.repeat(43) }), s.local({ state: s.state }), s.local({ code: 'short', state: s.state }), s.local(undefined, '/other')];
  for (const url of bad) assert.equal((await ask(url)).status, 404);
  assert.equal((await ask(s.local(), { host: `evil.invalid:${s.port}` })).status, 404);
  assert.equal((await ask(s.local())).status, 200);
  assert.equal((await s.answer).kind, 'code');
});

test('cancel and the time limit stop the listening', async () => {
  const a = await begin();
  cancelBrowserSignIn();
  assert.equal((await a.answer).kind, 'cancelled');
  await closed(a.local());
  const b = await begin(50);
  assert.equal((await b.answer).kind, 'timeout');
  await closed(b.local());
});

test('begun twice: the first ends, the second works', async () => {
  const first = await begin();
  const second = await begin();
  assert.equal((await first.answer).kind, 'cancelled');
  await closed(first.local());
  assert.equal((await ask(second.local())).status, 200);
  assert.equal((await second.answer).kind, 'code');
});

test('no browser to open', async () => {
  assert.equal((await signInThroughBrowser('https://voidlog.gg', async () => { throw new Error('none'); })).kind, 'no-browser');
});

test('opened again: the same page of the same sign-in, and only while one is waiting', async () => {
  assert.equal(await openBrowserAgain(), false);
  const opened: string[] = [];
  const answer = signInThroughBrowser('https://voidlog.gg', async (u) => void opened.push(u));
  while (!opened.length) await new Promise((r) => setTimeout(r, 5));
  assert.equal(await openBrowserAgain(), true);
  assert.equal(opened.length, 2);
  assert.equal(opened[0], opened[1]);
  cancelBrowserSignIn();
  assert.equal((await answer).kind, 'cancelled');
  assert.equal(await openBrowserAgain(), false);
  assert.equal(opened.length, 2);
});

test('no browser, but the page can take the address there: the sign-in stays open', async () => {
  let told = 0;
  const answer = signInThroughBrowser('https://voidlog.gg', async () => { throw new Error('none'); }, undefined, () => void told++);
  while (!told) await new Promise((r) => setTimeout(r, 5));
  const at = new URL(browserSignInUrl()!);
  assert.equal(await openBrowserAgain(), false);
  assert.equal((await ask(`http://127.0.0.1:${at.searchParams.get('port')}/?${new URLSearchParams({ code: CODE, state: at.searchParams.get('state')! })}`)).status, 200);
  assert.equal((await answer).kind, 'code');
  assert.equal(browserSignInUrl(), null);
});
