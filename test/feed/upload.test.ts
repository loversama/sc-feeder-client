/** Only the part of a Game.log the server does not have is sent after a restart. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OVERLAP_BYTES, logIdentity, recordSent, toUpload } from '../../electron/modules/log-upload';

const LOGIN = '<2026-12-19T09:26:48.630Z> [Notice] <AccountLoginCharacterStatus_Character> Character: geid 200000000001 - name TestPilot - state X';
const VERSION = "<2026-12-19T09:26:00.000Z> Command Line: --system-trace-env-id='pub-sc-alpha-500-14000000'";
const line = (i: number) => `<2026-12-19T10:00:00.000Z> line ${String(i).padStart(6, '0')} ${'x'.repeat(60)}`;
const log = (n: number, head = VERSION) => Buffer.from([head, LOGIN, ...Array.from({ length: n }, (_, i) => line(i))].join('\n') + '\n');
const idOf = (b: Buffer) => `client:${logIdentity(b)}`;

test('the first time, and for a new log or another account, all of it is sent', () => {
  const a = log(5000);
  assert.equal(toUpload(a, undefined, idOf(a)), a.toString());
  const r = recordSent({}, 'LIVE', idOf(a), a.length).LIVE;
  const relaunched = log(5000, VERSION.replace('09:26:00', '12:00:00'));
  assert.equal(toUpload(relaunched, r, idOf(relaunched)), relaunched.toString());
  assert.equal(toUpload(a, r, `other:${logIdentity(a)}`), a.toString());
  assert.equal(toUpload(a.subarray(0, 2000), r, idOf(a)), a.subarray(0, 2000).toString(), 'a log that got shorter');
});

test('after a restart: who is playing, a small overlap, and what is new; whole lines only', () => {
  const before = log(5000);
  const now = log(5100);
  const sent = toUpload(now, recordSent({}, 'LIVE', idOf(before), before.length).LIVE, idOf(now));
  assert.equal(idOf(before), idOf(now));
  const lines = sent.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, 2), [VERSION, LOGIN]);
  assert.ok(lines.slice(2).every((l) => /^<2026-12-19T10:00:00\.000Z> line \d{6} x+$/.test(l)));
  assert.equal(lines.at(-1), line(5099));
  assert.ok(sent.includes(line(4999)) && !sent.includes(line(100)));
  assert.ok(sent.length < OVERLAP_BYTES + 100 * 100 + 1000);
});

test('each log keeps its own place, and it only moves forward', () => {
  let r = recordSent({}, 'LIVE', 'a', 500, 1);
  r = recordSent(r, 'PTU', 'b', 900, 2);
  r = recordSent(r, 'LIVE', 'a', 300, 3);
  assert.deepEqual([r.LIVE.sent, r.PTU.sent], [500, 900]);
  assert.equal(recordSent(r, 'LIVE', 'c', 10, 4).LIVE.sent, 10, 'a new log starts over');
  for (let i = 0; i < 30; i++) r = recordSent(r, `p${i}`, 'x', 1, 10 + i);
  assert.equal(Object.keys(r).length, 12);
});
