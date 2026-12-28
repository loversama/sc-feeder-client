/**
 * The second connection for live values, on its own: a socket that does what the test says, with time and chance
 * injected. What the app's connection does with it is in live-connection.test.ts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveLink, liveAddress, SOCKET_OPTIONS, type LiveSocket } from '../../electron/modules/live-link';

const URL_ = 'wss://api.voidlog.gg/live';
const named = (extra: object = {}) => ({ v: 1, url: URL_, ticket: 'T1', lasts: 600, ...extra });
const welcome = (extra: object = {}) => ({ kind: 'welcome', v: 1, takes: { snapshot: 1, position: 1, motion: 4 }, ship: true, jump: true, ping: 10, ...extra });
const flush = async () => { for (let i = 0; i < 5; i++) await null; };

class Clock {
  t = 0;
  timers: Array<{ at: number; fn: () => void }> = [];
  after = (ms: number, fn: () => void) => {
    const timer = { at: this.t + ms, fn };
    this.timers.push(timer);
    return () => void (this.timers = this.timers.filter((x) => x !== timer));
  };
  async advance(ms: number): Promise<void> {
    const end = this.t + ms;
    for (;;) {
      await flush();
      const next = this.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers = this.timers.filter((x) => x !== next);
      this.t = next.at;
      next.fn();
    }
    this.t = end;
    await flush();
  }
}

class Socket implements LiveSocket {
  readyState = 0;
  bufferedAmount = 0;
  sent: any[] = [];
  closed: number | 'terminated' | null = null;
  #on = new Map<string, (...a: any[]) => void>();
  constructor(readonly url: string, readonly at: number) {}
  on(event: string, fn: (...a: any[]) => void) { this.#on.set(event, fn); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close(code = 1000) { this.closed = code; this.readyState = 3; }
  terminate() { this.closed = 'terminated'; this.readyState = 3; }
  emit(event: string, ...a: any[]) { this.#on.get(event)?.(...a); }
  opens() { this.readyState = 1; this.emit('open'); }
  says(m: unknown) { this.emit('message', typeof m === 'string' ? m : JSON.stringify(m), false); }
  ends(code: number) { this.readyState = 3; this.emit('close', code); }
}

function make(opts: { random?: () => number; allowLocal?: boolean; clock?: Clock } = {}) {
  const clock = opts.clock ?? new Clock();
  const sockets: Socket[] = [];
  const lines: string[] = [];
  const asked: number[] = [];
  const answers: unknown[] = [];
  const link = new LiveLink({
    open: (url, options) => {
      assert.deepEqual(options, SOCKET_OPTIONS);
      const s = new Socket(url, clock.t);
      sockets.push(s);
      return s;
    },
    ask: async () => { asked.push(clock.t); return answers.shift(); },
    now: () => clock.t,
    random: opts.random ?? (() => 0.5),
    after: clock.after,
    allowLocal: opts.allowLocal ?? false,
    version: '0.0.0',
    log: (l) => lines.push(l),
  });
  const last = () => sockets[sockets.length - 1];
  const open = async (info: unknown = named(), w: unknown = welcome()) => {
    link.use(info);
    await clock.advance(1000);
    last().opens();
    last().says(w);
  };
  return { clock, sockets, lines, asked, answers, link, last, open };
}

test('no address, or one that is not right: no second connection, everything the main way', async () => {
  for (const info of [undefined, null, { ...named(), v: 2 }, named({ url: 'ws://api.voidlog.gg' }), named({ ticket: '' }), named({ ticket: 'x'.repeat(2049) })]) {
    const m = make();
    m.link.use(info);
    await m.clock.advance(60_000);
    assert.equal(m.sockets.length, 0);
    for (const kind of ['snapshot', 'position', 'motion', 'now', 'map'] as const) {
      assert.equal(m.link.way(kind), 'main');
      assert.equal(m.link.held(kind), false);
      assert.equal(m.link.send(kind, {}), false);
    }
    assert.deepEqual(m.lines, []);
  }
});

test('only an address of its own domain over TLS; local ones only for a local app', () => {
  assert.equal(liveAddress(URL_, false), URL_);
  assert.equal(liveAddress('wss://voidlog.gg:443/live', false), 'wss://voidlog.gg:443/live');
  const no: unknown[] = ['ws://api.voidlog.gg', 'wss://voidlog.gg.evil.com', 'wss://evilvoidlog.gg', 'wss://a@evil.com', 'wss://voidlog.gg@evil.com', 'wss://u:p@api.voidlog.gg/live',
    'wss://api.voidlog.gg:8443', 'wss://api.voidlog.gg/live?t=1', 'wss://api.voidlog.gg/live?', 'wss://api.voidlog.gg/live#', 'http://api.voidlog.gg', 'https://api.voidlog.gg', '', 5,
    `wss://api.voidlog.gg/${'a'.repeat(201 - 'wss://api.voidlog.gg/'.length)}`, 'ws://localhost:1/live', 'ws://127.0.0.1:1/live'];
  for (const url of no) assert.equal(liveAddress(url, false), null, String(url));
  for (const url of ['ws://localhost:1/live', 'ws://127.0.0.1:5999']) assert.equal(liveAddress(url, true), url);
  assert.equal(liveAddress('ws://api.voidlog.gg', true), null);
});

test('hello first, nothing before welcome; the ticket is in no log line, address or other message', async () => {
  const m = make();
  m.link.use(named({ ticket: 'SECRET-TICKET' }));
  assert.equal(m.link.way('position'), 'wait');
  await m.clock.advance(1000);
  m.last().opens();
  assert.equal(m.link.send('position', { kind: 'position' }), false);
  m.last().says(welcome());
  assert.equal(m.link.send('position', { kind: 'position', position: {} }), true);
  assert.deepEqual(m.last().sent, [{ kind: 'hello', v: 1, ticket: 'SECRET-TICKET', app: '0.0.0' }, { kind: 'position', position: {} }]);
  assert.ok(!m.lines.join().includes('SECRET') && !m.lines.join().includes('voidlog.gg'));
  assert.ok(!m.last().url.includes('SECRET'));
});

test('takes: what is named goes live, the rest the main way; a second welcome counts at once; bad rates do no harm', async () => {
  const m = make();
  await m.open(named(), welcome({ takes: { snapshot: 1, events: 5, log: 5 } }));
  assert.equal(m.link.way('snapshot'), 'live');
  assert.equal(m.link.way('position'), 'main');
  assert.equal(m.link.way('motion'), 'live');
  assert.equal(m.link.perSecond(), 0);
  assert.deepEqual(m.link.takes(), { ship: false, jump: false });
  assert.equal(m.link.send('motion', {}), false);
  assert.equal(m.link.send('now', {}), false);
  m.last().says(welcome({ takes: { motion: 4 }, jump: false }));
  assert.equal(m.link.way('snapshot'), 'main');
  assert.equal(m.link.perSecond(), 4);
  assert.deepEqual(m.link.takes(), { ship: true, jump: false });
  m.last().says(welcome({ takes: { snapshot: -1, position: '4', motion: 1e9, map: null } }));
  assert.equal(m.link.perSecond(), 10);
  for (const kind of ['snapshot', 'position', 'map'] as const) assert.equal(m.link.way(kind), 'main');
});

test('the pace: at 4 a second, 20 values in a second are at most 5 messages', async () => {
  const m = make();
  await m.open();
  let sent = 0;
  for (let i = 0; i < 20; i++) {
    if (m.link.send('motion', { n: i })) sent++;
    await m.clock.advance(50);
  }
  assert.equal(sent, 5);
  assert.deepEqual(m.last().sent.slice(1).map((x) => x.n), [0, 4, 8, 12, 16]);
});

test('a slow line: nothing piles up, afterwards the newest goes', async () => {
  const m = make();
  await m.open();
  m.last().bufferedAmount = 1;
  assert.equal(m.link.send('motion', { n: 1 }), false);
  assert.equal(m.link.send('snapshot', { n: 1 }), true);
  await m.clock.advance(2000);
  m.last().bufferedAmount = 33 * 1024;
  for (const kind of ['snapshot', 'position', 'map', 'now'] as const) assert.equal(m.link.send(kind, { position: {} }), false);
  // the end of a position goes all the same
  assert.equal(m.link.send('position', { position: null }), true);
  m.last().bufferedAmount = 0;
  const before = m.last().sent.length;
  assert.equal(m.link.send('motion', { n: 2 }), true);
  assert.equal(m.last().sent.length, before + 1);
});

test('the main way in its place: nothing for 10 s, then at the old pace', async () => {
  const m = make();
  await m.open(named({ old: { snapshot: 0.5, position: 0.5 } }));
  m.last().ends(1006);
  assert.equal(m.link.way('snapshot'), 'wait');
  assert.equal(m.link.way('motion'), 'wait');
  m.sockets.length = 0;
  await m.clock.advance(10_000);
  assert.equal(m.link.way('snapshot'), 'main');
  assert.equal(m.link.way('motion'), 'main');
  let n = 0;
  for (let i = 0; i < 10; i++) {
    if (!m.link.held('snapshot')) n++;
    await m.clock.advance(1000);
  }
  assert.equal(n, 5);
  assert.equal(m.link.held('map'), false);
});

test('1,000 apps losing the connection together come back spread over 1 to 6 s', async () => {
  const clock = new Clock();
  const all = Array.from({ length: 1000 }, () => make({ clock, random: Math.random }));
  for (const m of all) m.link.use(named());
  await clock.advance(1000);
  for (const m of all) { m.last().opens(); m.last().says(welcome()); }
  const lost = clock.t;
  for (const m of all) m.last().ends(1006);
  await clock.advance(6000);
  const at = all.map((m) => m.sockets[1]!.at - lost).sort((a, b) => a - b);
  assert.ok(at[0]! >= 1000 && at[999]! <= 6000);
  for (let i = 0; i + 100 < 1000; i++) assert.ok(at[i + 100]! - at[i]! >= 250, `more than 100 within 250 ms around ${at[i]}`);
});

test('failed attempts go up the list and stay at the top; a minute open starts it again', async () => {
  const m = make({ random: () => 0 });
  m.link.use(named({ lasts: 3600 }));
  await m.clock.advance(0);
  const gaps: number[] = [];
  for (let i = 0; i < 9; i++) {
    const s = m.last(), at = m.clock.t;
    s.ends(1006);
    while (m.last() === s) await m.clock.advance(1000);
    gaps.push((m.clock.t - at) / 1000);
  }
  assert.deepEqual(gaps, [1, 2, 5, 15, 30, 60, 150, 150, 150]);
  m.last().opens();
  m.last().says(welcome());
  for (let i = 0; i < 7; i++) { await m.clock.advance(10_000); m.last().emit('ping'); }
  const s = m.last(), at = m.clock.t;
  s.ends(1006);
  while (m.last() === s) await m.clock.advance(1000);
  assert.equal((m.clock.t - at) / 1000, 1);
});

test('no welcome within 5 s is a failed attempt', async () => {
  const m = make({ random: () => 0 });
  m.link.use(named());
  await m.clock.advance(0);
  m.last().opens();
  await m.clock.advance(5000);
  assert.equal(m.sockets[0]!.closed, 'terminated');
  await m.clock.advance(1000);
  assert.equal(m.sockets.length, 2);
});

test('bye: closes and comes back inside the time named; nonsense is cut to the ranges', async () => {
  for (const [bye, from, to] of [[{ from: 2, to: 8 }, 2, 8], [{ from: 'x', to: null }, 1, 1], [{ from: -5, to: 1e9 }, 1, 600], [{ from: 30, to: 2 }, 30, 30]] as const) {
    for (const chance of [0, 0.999]) {
      const m = make({ random: () => chance });
      await m.open(named({ lasts: 3600 }));
      const s = m.last(), at = m.clock.t;
      s.says({ kind: 'bye', ...bye });
      assert.equal(s.closed, 1000);
      assert.equal(m.link.send('motion', {}), false);
      while (m.last() === s) await m.clock.advance(100);
      const after = (m.last().at - at) / 1000;
      assert.ok(after >= from - 0.1 && after <= to + 0.1, `${after} not in ${from}..${to}`);
    }
  }
});

test('4001: one new ticket and one more attempt at once; a second one in a row waits', async () => {
  const m = make({ random: () => 0 });
  await m.open();
  m.answers.push(named({ ticket: 'T2' }), named({ ticket: 'T3' }));
  m.last().ends(4001);
  await m.clock.advance(0);
  assert.equal(m.asked.length, 1);
  assert.equal(m.sockets.length, 2);
  m.last().opens();
  assert.equal(m.last().sent[0].ticket, 'T2');
  m.last().ends(4001);
  await m.clock.advance(14_000);
  assert.equal(m.asked.length, 1);
  assert.equal(m.sockets.length, 2);
  await m.clock.advance(1000);
  assert.equal(m.asked.length, 2);
  assert.equal(m.sockets.length, 3);
});

test('a ticket past its time is replaced before opening; no answer is a failed attempt; null switches it off', async () => {
  const m = make({ random: () => 0 });
  await m.open(named({ lasts: 30 }));
  await m.clock.advance(1000);
  m.answers.push(undefined, null);
  m.last().ends(1006);
  await m.clock.advance(1000);
  assert.equal(m.asked.length, 1);
  await m.clock.advance(2000);
  assert.equal(m.asked.length, 2);
  await m.clock.advance(600_000);
  assert.equal(m.sockets.length, 1);
  assert.equal(m.link.way('snapshot'), 'main');
  assert.ok(m.lines.includes('live connection off'));
});

test('4003: no further attempt until the next sign-in or `live`', async () => {
  const m = make();
  await m.open(named({ old: { snapshot: 0.1 } }));
  m.last().ends(4003);
  await m.clock.advance(600_000);
  assert.equal(m.sockets.length, 1);
  assert.equal(m.link.way('motion'), 'main');
  assert.equal(m.link.held('snapshot'), false);
  m.link.use(named(), true);
  await m.clock.advance(5000);
  assert.equal(m.sockets.length, 2);
});

test('close: the socket goes in the same tick, no timer stays, no late answer opens anything', async () => {
  const m = make();
  await m.open();
  m.link.close();
  assert.equal(m.last().closed, 1000);
  assert.equal(m.clock.timers.length, 0);
  // while a new ticket is being asked for
  const n = make({ random: () => 0 });
  await n.open();
  n.answers.push(named({ ticket: 'late' }));
  n.last().ends(4001);
  const due = n.clock.timers.shift()!;
  due.fn();
  n.link.close();
  await n.clock.advance(600_000);
  assert.equal(n.sockets.length, 1);
});

test('event `live`: the same address keeps the connection, another moves, null ends it', async () => {
  const m = make();
  await m.open();
  const first = m.last();
  m.link.use(named({ ticket: 'T2' }), true);
  await m.clock.advance(6000);
  assert.equal(m.sockets.length, 1);
  assert.equal(first.closed, null);
  m.link.use(named({ url: 'wss://two.voidlog.gg/live', ticket: 'T3' }), true);
  assert.equal(first.closed, 1000);
  assert.equal(m.link.way('position'), 'wait');
  await m.clock.advance(5000);
  assert.equal(m.last().url, 'wss://two.voidlog.gg/live');
  m.link.use(null, true);
  assert.equal(m.link.way('position'), 'main');
  await m.clock.advance(600_000);
  assert.equal(m.sockets.length, 2);
});

test('nothing received for 2.5 times the ping: closed and tried again', async () => {
  const m = make();
  await m.open();
  await m.clock.advance(20_000);
  m.last().emit('ping');
  await m.clock.advance(24_000);
  assert.equal(m.sockets.length, 1);
  await m.clock.advance(1000);
  assert.equal(m.sockets[0]!.closed, 'terminated');
  await m.clock.advance(6000);
  assert.equal(m.sockets.length, 2);
});

test('`no` reaches the sender of that kind; "unknown kind" moves it to the main way until the next welcome', async () => {
  const m = make();
  await m.open(named(), welcome({ takes: { snapshot: 1, position: 1, motion: 4, map: 1 } }));
  const got: string[] = [];
  for (const kind of ['snapshot', 'position', 'motion', 'now', 'map'] as const) m.link.send(kind, { position: {} }, (e) => got.push(`${kind}: ${e}`));
  for (const of of ['snapshot', 'position', 'motion', 'now', 'map']) m.last().says({ kind: 'no', of, error: 'not shared' });
  assert.deepEqual(got, ['snapshot: not shared', 'position: not shared', 'motion: not shared', 'now: not shared', 'map: not shared']);
  m.last().says({ kind: 'no', of: 'motion', error: 'unknown kind' });
  assert.equal(got.length, 5);
  assert.equal(m.link.way('motion'), 'main');
  m.last().says(welcome());
  assert.equal(m.link.way('motion'), 'live');
});

test('bad JSON, binary, odd shapes and unknown kinds do nothing', async () => {
  const m = make();
  await m.open();
  for (const bad of ['{', 'null', '5', '[]', JSON.stringify({ kind: 'run', cmd: 'x' }), JSON.stringify({ kind: 'welcome', v: 2, takes: {} }), JSON.stringify({ kind: 'no', of: 5 })]) m.last().says(bad);
  m.last().emit('message', Buffer.from('{"kind":"bye"}'), true);
  m.last().emit('error', new Error('x'));
  assert.equal(m.link.perSecond(), 4);
  assert.equal(m.sockets.length, 1);
});

test('any message is a sign of life, also one of an unknown kind; so are pings alone', async () => {
  for (const sign of ['message', 'ping'] as const) {
    const m = make();
    await m.open();
    for (let i = 0; i < 6; i++) {
      await m.clock.advance(10_000);
      if (sign === 'ping') m.last().emit('ping');
      else m.last().says({ kind: 'something-new' });
    }
    assert.equal(m.sockets.length, 1);
    assert.equal(m.last().closed, null);
  }
});

test('after a close the next sign-in uses its own ticket only', async () => {
  const m = make();
  await m.open(named({ ticket: 'first' }));
  m.link.close();
  await m.open(named({ ticket: 'second' }));
  assert.equal(m.last().sent[0].ticket, 'second');
  assert.equal(m.sockets.length, 2);
});
