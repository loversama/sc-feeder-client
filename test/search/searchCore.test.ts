import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SEARCH_KINDS, KIND_ICON, KIND_PLURAL, bestMatch, createSearch, eventTimeText, groupResults, missingText, moveSelection,
  KIND_ONE, allTotal, initials, nameParts, orderedResults, whenText, queryParams, readAnswer, totalText, variantsText, viewOf, type SearchState,
} from '../../shared/search/searchCore';

const examples: Record<string, any> = JSON.parse(readFileSync('test/search/examples.json', 'utf8'));
const example = (start: string) => examples[Object.keys(examples).find((k) => k.startsWith(start))!];
const P4 = example('suggest');
const TYPO = example('typo');
const ALL = example('everything');
const NOTHING = example('nothing');

test('every example answer is read whole', () => {
  for (const [name, raw] of Object.entries(examples)) {
    const answer = readAnswer(raw)!;
    assert.ok(answer, name);
    assert.equal(answer.results.length, raw.results.length, name);
    assert.equal(orderedResults(answer).length, raw.results.length, `${name}: every row belongs to a listed kind`);
  }
});

test('something else is no answer, and a row that cannot be opened is left out', () => {
  assert.equal(readAnswer([{ type: 'ship' }]), null);
  assert.equal(readAnswer('<html>'), null);
  const bad = ['//evil.example', 'https://evil.example/x', ''].map((page) => ({ ...P4.results[0], page }));
  assert.equal(readAnswer({ ...P4, results: [...bad, P4.results[0]] })!.results.length, 1);
  assert.equal(readAnswer({ ...P4, results: [{ ...P4.results[0], kind: 'later-kind' }] })!.results.length, 0);
});

test('every kind has an icon and a word', () => {
  for (const kind of SEARCH_KINDS) assert.ok(KIND_ICON[kind] && KIND_PLURAL[kind], kind);
});

test('rows are grouped in the order of the kinds; the best one can stand alone', () => {
  const answer = readAnswer(ALL)!;
  assert.deepEqual(groupResults(answer).map((g) => g.kind), ALL.kinds.map((k: any) => k.kind));
  const best = bestMatch(answer)!;
  assert.equal(best.name, 'Hurston');
  assert.ok(!groupResults(answer, best).flatMap((g) => g.results).includes(best));
  assert.equal(bestMatch({ ...answer, results: answer.results.filter((r) => r.kind === 'event') }), null);
  assert.equal(bestMatch(null), null);
});

test('arrows walk input, rows, input', () => {
  assert.equal(moveSelection(-1, 1, 3), 0);
  assert.equal(moveSelection(2, 1, 3), -1);
  assert.equal(moveSelection(-1, -1, 3), 2);
  assert.equal(moveSelection(0, -1, 3), -1);
  assert.equal(moveSelection(1, 1, 0), -1);
});

test('words', () => {
  assert.equal(totalText({ total: 50, more: true }), '50+');
  assert.equal(variantsText({ kind: 'weapon', variants: 9 }), '+9 skins');
  assert.equal(variantsText({ kind: 'armour', variants: 1 }), '+1 colour');
  assert.equal(variantsText({ kind: 'ship' }), '');
  assert.equal(missingText(['event']), 'Events did not answer');
  assert.equal(missingText(['player', 'org', 'event']), 'Players, orgs and events did not answer');
  assert.equal(missingText([]), '');
  assert.equal(eventTimeText('2026-12-20T18:05:00Z', 'Europe/London'), '20 Dec 2026, 18:05');
  assert.equal(eventTimeText(undefined), '');
  assert.deepEqual(queryParams({ q: '  p4  ', group: 'wiki', limit: 8 }), { q: 'p4', group: 'wiki', limit: 8 });
});

test('times, totals, initials', () => {
  const now = Date.parse('2026-12-23T09:00:00Z');
  assert.equal(whenText('2026-12-23T08:48:00Z', now), '12 min ago');
  assert.equal(whenText('2026-12-23T06:00:00Z', now), '3 h ago');
  assert.equal(whenText('2026-12-22T06:00:00Z', now, 'UTC'), '22 Dec');
  assert.equal(whenText('2025-05-31T06:00:00Z', now, 'UTC'), '31 May 2025');
  assert.equal(whenText(undefined, now), '');
  assert.equal(whenText('2026-12-23T08:59:40Z', now), 'just now');
  assert.ok(SEARCH_KINDS.every((k) => KIND_ONE[k]));
  assert.equal(KIND_ONE.weapon, 'Personal weapon');
  assert.equal(allTotal([{ kind: 'ship', label: 'Ships', total: 3, more: false }, { kind: 'event', label: 'Events', total: 50, more: true }]), '53+');
  assert.equal(initials('Hurston Example Org'), 'HE');
  assert.equal(initials('HurstonHauler_Test'), 'HT');
});

test('highlighted letters', () => {
  assert.deepEqual(nameParts('P4-AR Rifle', [[0, 2]]), [{ text: 'P4', on: true }, { text: '-AR Rifle', on: false }]);
  assert.deepEqual(nameParts('Gladius', []), [{ text: 'Gladius', on: false }]);
  assert.deepEqual(nameParts('abc', [[1, 9], [0, 2], [7, 1]]), [{ text: 'ab', on: true }, { text: 'c', on: true }]);
});

/** A box whose requests are answered by hand. */
function box(extra: { online?: () => boolean; timeoutMs?: number } = {}) {
  const asked: Array<{ q: string; signal: AbortSignal; answer: (v: unknown) => Promise<void>; fail: () => Promise<void> }> = [];
  let state!: SearchState;
  const settle = () => new Promise<void>((r) => setImmediate(r));
  const search = createSearch({
    fetch: (q, signal) => new Promise((resolve, reject) => asked.push({
      q, signal, answer: (v) => (resolve(v), settle()), fail: () => (reject(new Error('down')), settle()),
    })),
    onChange: (s) => (state = s),
    isOnline: extra.online,
    timeoutMs: extra.timeoutMs,
  });
  return { search, asked, view: () => viewOf(state), state: () => state };
}
const timers = () => mock.timers.enable({ apis: ['setTimeout'] });

test('asks 250 ms after the last key, from two characters on', (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('g');
  assert.equal(b.search.state().phase, 'idle');
  b.search.type('gl');
  mock.timers.tick(200);
  b.search.type('gla');
  mock.timers.tick(249);
  assert.equal(b.asked.length, 0);
  assert.equal(b.view(), 'searching');
  mock.timers.tick(1);
  b.search.type('gla ');
  mock.timers.tick(300);
  assert.deepEqual(b.asked.map((a) => a.q), ['gla']);
});

test('a late answer is dropped, old rows stay until the new ones are there', async (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('p4');
  mock.timers.tick(250);
  await b.asked[0]!.answer(P4);
  assert.equal(b.view(), 'results');
  assert.equal(b.search.picked()!.name, P4.results[0].name, 'the first row is picked by itself');

  b.search.type('gladu');
  assert.equal(b.state().phase, 'loading');
  assert.equal(b.state().answer!.q, 'p4');
  assert.equal(b.search.picked(), null, 'a dimmed row is never picked');
  b.search.move(1);
  assert.equal(b.state().selected, -1);
  mock.timers.tick(250);
  b.search.type('gladuis');
  assert.ok(b.asked[1]!.signal.aborted);
  mock.timers.tick(250);
  await b.asked[2]!.answer(TYPO);
  await b.asked[1]!.answer(ALL);
  assert.equal(b.state().answer!.q, 'gladuis');
  assert.equal(b.view(), 'similar');
  assert.equal(b.search.picked(), null, 'similar names: nothing is picked by itself');
  b.search.move(1);
  assert.equal(b.search.picked()!.name, TYPO.results[0].name);
});

test('Enter before the answer waits for it, one second at most', async (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('p4');
  const first = b.search.enter();
  mock.timers.tick(250);
  await b.asked[0]!.answer(P4);
  assert.equal((await first)!.name, P4.results[0].name);

  b.search.type('hurston');
  const late = b.search.enter();
  mock.timers.tick(1000);
  assert.equal(await late, null, 'no answer in time: all results');

  b.search.type('gladuis');
  const typedOn = b.search.enter();
  b.search.type('gladius');
  assert.equal(await typedOn, undefined, 'typing on cancels the Enter');

  const failed = b.search.enter();
  mock.timers.tick(250);
  await b.asked.at(-1)!.fail();
  assert.equal(await failed, null);
});

test('nothing found, no answer, try again, offline and the time limit are told apart', async (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('port olisar');
  mock.timers.tick(250);
  await b.asked[0]!.answer(NOTHING);
  assert.equal(b.view(), 'nothing');
  b.search.type('port');
  mock.timers.tick(250);
  await b.asked[1]!.fail();
  assert.equal(b.view(), 'error');
  b.search.retry();
  mock.timers.tick(0);
  assert.equal(b.asked.length, 3);
  await b.asked[2]!.answer([]);
  assert.equal(b.view(), 'error', 'an older server is no answer either');

  const off = box({ online: () => false });
  off.search.type('port');
  assert.equal(off.view(), 'offline');

  const slow = box({ timeoutMs: 6000 });
  slow.search.type('port');
  mock.timers.tick(250);
  mock.timers.tick(6000);
  await new Promise<void>((r) => setImmediate(r));
  assert.equal(slow.view(), 'error');
  assert.ok(slow.asked[0]!.signal.aborted);
});

test('clearing the box forgets everything, a running request included', async (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('p4');
  mock.timers.tick(250);
  b.search.type('p');
  await b.asked[0]!.answer(P4);
  assert.equal(b.view(), 'hint');
  assert.equal(b.state().answer, null);
});

test('the kinds the caller has pages for are sent only when there are some', () => {
  assert.equal(queryParams({ q: 'p4', with: '' }).with, undefined);
  assert.equal(queryParams({ q: 'p4', with: 'item,material' }).with, 'item,material');
});

test('a server that is just starting (503) reads "did not answer", never "nothing found"', async (t) => {
  timers(); t.after(() => mock.timers.reset());
  const b = box();
  b.search.type('p4');
  mock.timers.tick(250);
  await b.asked[0]!.fail();
  assert.equal(b.view(), 'error');
  b.search.retry();
  assert.equal(b.view(), 'searching');
});
