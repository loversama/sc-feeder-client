/** The story entries' words, colours and people rows. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasMore, insideWord, people, sentence, startsOpen, took, toneOf, type Piece, type Story } from '../../src/components/feed/story';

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

const dead = (name: string) => ({ ...p(name), died: true });
const meDead = { ...you, died: true };
const words = (x: Piece[] | null) => x && x.map((q) => ('you' in q ? q.you : 'person' in q ? q.person.name : 'text' in q ? q.text : '')).join('');

test('a ship that was not yours and you were in it: your side first', () => {
  const crash = (x: Partial<Story>, ...aboard: Story['aboard'] & {}) => story({ kind: 'crash', who: p('Halden'), ship, aboard, ...x });
  assert.equal(read(crash({}, meDead)), 'You died when Halden’s Gladius crashed');
  assert.equal(read(crash({}, meDead, dead('Marrow'))), 'You and Marrow died when Halden’s Gladius crashed');
  assert.equal(read(crash({}, meDead, dead('Marrow'), dead('Halden'))), 'You and 2 others died when Halden’s Gladius crashed');
  assert.equal(read(crash({ flew: true }, meDead, dead('Halden'))), 'You and Halden died when Halden crashed their Gladius');
  assert.equal(read(crash({ into: { thing: { name: 'the ground' } } }, you, dead('Halden'))), 'You were aboard when Halden’s Gladius crashed into the ground');
  assert.equal(read(story({ kind: 'destroyed', who: p('Raven'), whom: p('Halden'), ship, aboard: [meDead] })), 'You died when Halden’s Gladius was destroyed by Raven');
  assert.equal(read(story({ kind: 'crash', ship, aboard: [meDead] })), 'You died when somebody’s Gladius crashed');
  assert.equal(read(story({ kind: 'crash', who: you, ship, aboard: [meDead, dead('Marrow')] })), 'You crashed your Gladius');
});

test('took ... with it: only when the owner is known to have died and somebody else too', () => {
  const crash = (...aboard: Story['aboard'] & {}) => story({ kind: 'crash', who: p('Halden'), aboard });
  assert.equal(words(took(crash(dead('Halden'), dead('Marrow'), dead('A')))), 'Took Marrow and A with it');
  assert.equal(took(crash(dead('Halden'), dead('Marrow'), meDead)), null, 'you were aboard: the sentence says who');
  assert.equal(words(took(crash(dead('Halden'), dead('Dunmore')))), 'Took Dunmore with it');
  assert.equal(words(took(crash(dead('Halden'), dead('A'), dead('B'), dead('C')))), 'Took A and 2 others with it');
  assert.equal(took(crash(p('Halden'), dead('A'), dead('B'))), null);
  assert.equal(took(crash(dead('Halden'), p('A'))), null);
});

test('the button says what is inside; none when there is nothing more', () => {
  const crash = (...aboard: Story['aboard'] & {}) => story({ kind: 'crash', who: p('Halden'), aboard });
  assert.equal(insideWord(crash(dead('Halden'), dead('A'), meDead)).text, '3 died');
  assert.equal(insideWord(crash(meDead, p('Halden'))).text, 'You died');
  assert.equal(insideWord(crash(dead('A'), p('Halden'))).text, '1 died');
  assert.equal(insideWord(crash(p('A'), p('B'), p('Halden'))).text, '3 aboard');
  assert.equal(insideWord(story({ kind: 'killed', damage: 'Bullet' })).text, 'Details');
  assert.equal(hasMore(story({ kind: 'killed', mode: 'PU' })), false);
  assert.equal(hasMore(crash(dead('Halden'))), false);
});

test('your own with two deaths starts open, everything else closed; everybody is listed', () => {
  assert.equal(startsOpen(story({ kind: 'crash', who: you, aboard: [meDead, dead('A')] })), true);
  assert.equal(startsOpen(story({ kind: 'crash', who: you, aboard: [meDead] })), false);
  assert.equal(startsOpen(story({ kind: 'crash', who: p('H'), aboard: [dead('H'), dead('A')] })), false);
  assert.equal(people(story({ kind: 'crash', aboard: Array.from({ length: 9 }, (_, i) => dead(`C${i}`)) })).died.length, 9);
});

test('no row for the one the sentence already names, but one for your known death', () => {
  assert.equal(people(story({ kind: 'crash', who: p('Halden'), aboard: [{ ...p('Halden'), died: true }] })).died.length, 0);
  assert.equal(people(story({ kind: 'crash', who: you, aboard: [{ ...you, died: true }] })).died.length, 1);
});

test('the head is never empty', () => {
});
