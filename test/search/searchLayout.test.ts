import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAnswer, type SearchKind } from '../../shared/search/searchCore';
import { PER_GROUP, columnCount, hasMore, layout, pageCount, step, walkOrder } from '../../shared/search/searchLayout';

const rows = (kind: SearchKind, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `${kind}:${i}`, kind, group: 'wiki', name: `${kind} ${i}`, fact: '', picture: null, page: `/x/${kind}${i}`, mark: [] }));
const answer = (similar = false) =>
  readAnswer({
    v: 1, q: 'aa', similar, missing: [],
    kinds: [{ kind: 'ship', label: 'Ships', total: 7, more: false }, { kind: 'npc', label: 'NPCs', total: 1, more: false }],
    results: [...rows('ship', 7), ...rows('npc', 1)],
  })!;

test('the large best match, six rows a panel, and when "Show all" stands', () => {
  const cols = layout(answer(), 3);
  assert.equal(cols[0]![0]!.best?.id, 'ship:0');
  const ships = cols.flat().find((b) => b.group?.kind === 'ship')!.group!;
  assert.equal(ships.results.length, PER_GROUP);
  assert.equal(hasMore(ships, cols), false, 'six rows and the large card are all seven');
  assert.equal(walkOrder(cols).length, 8);
  const flat = layout(answer(true), 1);
  assert.equal(flat[0]![0]!.best, undefined, 'similar names: nothing is large');
  assert.equal(hasMore(flat[0]![0]!.group!, flat), true);
});

test('columns, steps and pages', () => {
  assert.deepEqual([columnCount(960), columnCount(620), columnCount(619)], [3, 2, 1]);
  assert.deepEqual([step(-1, 1, 3), step(-1, -1, 3), step(2, 1, 3), step(0, -1, 3), step(0, 1, 0)], [0, 2, 0, 2, -1]);
  assert.equal(pageCount({ total: 50, more: true }, 3, 24, 24), 4);
  assert.equal(pageCount({ total: 25, more: false }, 1, 24, 24), 2);
});
