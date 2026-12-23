/** The story entries' words, colours and people rows. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heading, people, sentence, toneOf, type Piece, type Story } from '../../src/components/feed/story';

const you = { name: 'TestPilot', you: true };
const p = (name: string) => ({ name, id: name });
const ship = { name: 'Gladius', id: 'AEGS_Gladius' };
const story = (x: Partial<Story> & Pick<Story, 'kind'>): Story => ({ id: 'a', at: '2026-12-23T10:00:00Z', ...x });
const read = (s: Story) =>
  sentence(s).map((x: Piece) => ('you' in x ? x.you : 'person' in x ? x.person.name + (x.possessive ? '’s' : '') : 'ship' in x ? x.ship.name : 'thing' in x ? x.thing.name : x.text)).join('');

test('the sentences', () => {
  assert.equal(read(story({ kind: 'destroyed', who: you, whom: p('Test_Bandit'), ship })), 'You destroyed Test_Bandit’s Gladius');
  assert.equal(read(story({ kind: 'destroyed', who: p('Brack'), whom: you, ship })), 'Brack destroyed your Gladius');
  assert.equal(read(story({ kind: 'destroyed', whom: you, ship })), 'Your Gladius was destroyed');
  assert.equal(read(story({ kind: 'own-blown', who: you, ship })), 'You blew up your own Gladius');
  assert.equal(read(story({ kind: 'own-blown', who: p('Halden'), ship })), 'Halden blew up their own Gladius');
  assert.equal(read(story({ kind: 'crash', who: you, ship, into: { person: p('Quillon'), ship: { name: 'Aurora' } } })), 'You crashed your Gladius into Quillon’s Aurora');
  assert.equal(read(story({ kind: 'crash', who: p('Halden'), ship, into: { thing: { name: 'the ground' } } })), 'Halden’s Gladius crashed into the ground');
  assert.equal(read(story({ kind: 'bump', who: you, ship, part: 'tail', into: { person: p('Quillon') } })), 'Your Gladius’s tail hit Quillon');
  assert.equal(read(story({ kind: 'killed', who: p('Raven'), whom: you })), 'Raven killed you');
  assert.equal(read(story({ kind: 'killed', whom: you })), 'You died');
});

test('unknown is left out, never said', () => {
  for (const kind of ['destroyed', 'killed', 'own-blown', 'crash', 'bump'] as const) assert.doesNotMatch(read(story({ kind })), /unknown|undefined/i);
});

test('three colours: you got somebody, you lost, other people', () => {
  assert.equal(toneOf(story({ kind: 'destroyed', who: you, whom: p('Brack') })), 'win');
  assert.equal(toneOf(story({ kind: 'killed', who: p('Brack'), whom: you })), 'loss');
  assert.equal(toneOf(story({ kind: 'own-blown', who: you })), 'loss');
  assert.equal(toneOf(story({ kind: 'crash', who: p('Halden'), aboard: [you] })), 'loss');
  assert.equal(toneOf(story({ kind: 'killed', who: p('Raven'), whom: p('Moss') })), 'other');
  assert.equal(toneOf(story({ kind: 'bump', who: you })), 'other');
});

test('people aboard: up to six all, from seven five and the rest counted, you always among them', () => {
  const crew = (n: number) => [...Array.from({ length: n - 1 }, (_, i) => ({ ...p(`Crew${i}`), died: i === n - 2 })), { ...you, died: false }];
  assert.equal(people(story({ kind: 'crash', aboard: crew(6) })).more, 0);
  const many = people(story({ kind: 'crash', aboard: crew(9) }));
  assert.equal(many.more, 4);
  assert.equal(many.died.length + many.alive.length, 5);
  assert.ok(many.alive.some((x) => x.you));
  assert.deepEqual(many.died.map((x) => x.name), ['Crew7']);
});

test('no row for the one the sentence already names, but one for your known death', () => {
  assert.equal(people(story({ kind: 'crash', who: p('Halden'), aboard: [{ ...p('Halden'), died: true }] })).died.length, 0);
  assert.equal(people(story({ kind: 'crash', who: you, aboard: [{ ...you, died: true }] })).died.length, 1);
});

test('the head is never empty', () => {
  assert.equal(heading(story({ kind: 'destroyed', who: you })), 'Ship destroyed');
  assert.equal(heading(story({ kind: 'destroyed' })), 'Ship lost');
  assert.equal(heading(story({ kind: 'own-blown' })), 'Self-destruct');
  assert.equal(heading(story({ kind: 'crash' })), 'Crash');
});
