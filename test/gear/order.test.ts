import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { firstColours, gearRank, nothingKnown, placeRank, planetRank, RANK, settlementOrder, shapeFamily, type Situation } from '../../shared/local3d-order';
import { buildWishes, gearKeys, KEPT_MS, placeIds, SETTLE_MS } from '../../electron/modules/build-wishes';
import { BACKOFF_MS, EVERY_MS, MIN_GAP_MS, partyReader } from '../../electron/modules/party-read';
import { createPageApi, onPageAnswer } from '../../electron/modules/telemetry/page-api';
import { shareParty } from '../../electron/modules/telemetry/page-party-board';
import { EVERYONE_PATH } from '../../electron/modules/display/everyone';
import { getPlace } from '../../shared/places';

const HELMET = 'aaa_armor_heavy_helmet_01_01_01';
const BLUE = 'aaa_armor_heavy_helmet_01_01_02';
const RIFLE = 'bbb_rifle_energy_01';
const piece = (cls: string, over: Partial<{ key: string; otherBody: boolean; firstColour: boolean }> = {}) => ({ cls, key: `${cls}.m`, otherBody: false, firstColour: true, ...over });
const rankOf = (id: string, s: Situation) => placeRank(id, getPlace(id)?.system, s);

test('the order of gear: own, party, others, then shapes, then colours; the other body only when worn around', () => {
  const s: Situation = { ...nothingKnown(), own: new Set([HELMET]), party: { gear: new Set(['p_core.f']), places: new Set() }, others: { gear: new Set(['o_core.m']), places: new Set() } };
  assert.equal(gearRank(piece(HELMET), s), RANK.own);
  assert.equal(gearRank(piece('p_core', { key: 'p_core.f', otherBody: true }), s), RANK.partyGear, 'their body, not mine');
  assert.equal(gearRank(piece('o_core'), s), RANK.othersGear);
  assert.equal(gearRank(piece('x_core'), s), RANK.shapes);
  assert.equal(gearRank(piece(BLUE, { firstColour: false }), s), RANK.colours);
  assert.equal(gearRank(piece(HELMET, { key: `${HELMET}.f`, otherBody: true }), s), Infinity, 'my own armour on the other body');
  assert.equal(gearRank(piece('x_core', { key: 'x_core.f', otherBody: true }), s), Infinity, 'nobody around wears it');
});

test('colours of one shape are one family, and one of each comes first', () => {
  assert.equal(shapeFamily(HELMET), shapeFamily(BLUE));
  assert.deepEqual([...firstColours([BLUE, RIFLE, HELMET])].sort(), [HELMET, RIFLE]);
});

const TRESSLER = 'port-tressler';
const EVERUS = 'everus-harbor';
const PYRO = 'ruin-station';

function rig() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'wishes-'));
  const world = { at: 1_000_000, own: [HELMET], here: null as unknown, to: null as unknown };
  const file = path.join(root, 'wishes.json');
  const make = () =>
    buildWishes({ file, own: () => world.own, where: () => ({ here: world.here, to: world.to }), now: () => world.at });
  const later = (ms = SETTLE_MS) => void (world.at += ms);
  return { world, wishes: make(), make, later, file };
}

test('a change of the own gear counts at once, anything else after a moment', () => {
  const r = rig();
  assert.equal(gearRank(piece(HELMET), r.wishes.situation()), RANK.own);
  const version = r.wishes.version();
  r.world.own = [RIFLE];
  assert.equal(gearRank(piece(RIFLE), r.wishes.situation()), RANK.own);
  assert.equal(gearRank(piece(HELMET), r.wishes.situation()), RANK.shapes);
  assert.equal(r.wishes.version(), version + 1);
  r.world.here = TRESSLER;
  assert.equal(r.wishes.version(), version + 1, 'not looked at again yet');
  r.later();
  assert.equal(r.wishes.version(), version + 2);
});

test('where the player is, a jump that starts, and leaving the system', () => {
  const r = rig();
  assert.equal(rankOf(EVERUS, r.wishes.situation()), RANK.mySystem, 'nothing known: Stanton');
  assert.equal(rankOf(PYRO, r.wishes.situation()), RANK.otherSystems);
  r.world.here = TRESSLER;
  r.later();
  assert.equal(rankOf(TRESSLER, r.wishes.situation()), RANK.here);
  r.world.to = EVERUS;
  r.later();
  assert.equal(rankOf(EVERUS, r.wishes.situation()), RANK.jumping);
  r.world.here = PYRO;
  r.world.to = null;
  r.later();
  const s = r.wishes.situation();
  assert.equal(s.system, 'pyro');
  assert.equal(rankOf(PYRO, s), RANK.here);
  assert.equal(rankOf(EVERUS, s), RANK.otherSystems);
  r.world.here = null;
  r.later();
  assert.equal(r.wishes.situation().system, 'pyro', 'unknown: the last known one');
});

test('a party member joins in another system: their gear and place move up, others after them', () => {
  const r = rig();
  assert.equal(rankOf(PYRO, r.wishes.situation()), RANK.otherSystems);
  r.wishes.answer('/telemetry/board/party', { players: [{ userId: 'Test_Ava', gear: { body: 'f', core: { cls: 'P_Armor_Core_01_01_01' } } }] });
  r.wishes.answer('/starmap/people?scope=party', { people: [{ name: 'Test_Ava', position: { place: { id: PYRO, name: 'x' } } }, { name: 'Test_Me', you: true, position: { place: { id: EVERUS, name: 'x' } } }] });
  r.wishes.answer('/telemetry/board/org/TEST', { players: [{ userId: 'Test_Bo', gear: { weapons: [{ cls: RIFLE }] } }] });
  r.wishes.answer('/starmap/people', { people: [{ name: 'Test_Bo', position: { trip: { to: { id: TRESSLER, name: 'x' } } } }] });
  r.later();
  const s = r.wishes.situation();
  assert.equal(rankOf(PYRO, s), RANK.partyPlaces);
  assert.equal(rankOf(TRESSLER, s), RANK.othersPlaces);
  assert.equal(rankOf(EVERUS, s), RANK.mySystem, 'the player themself is nobody else');
  assert.equal(gearRank(piece('p_armor_core_01_01_01', { key: 'p_armor_core_01_01_01.f', otherBody: true }), s), RANK.partyGear);
  assert.equal(gearRank(piece(RIFLE, { key: `${RIFLE}.s` }), s), RANK.othersGear);
});

test('party and others are remembered for a day, as piece and place names only', async () => {
  const r = rig();
  r.wishes.answer('/telemetry/board/party', { players: [{ userId: 'Test_Ava', name: 'Test_Ava', gear: { body: 'm', core: { cls: 'p_armor_core_01_01_01' } } }] });
  r.wishes.answer('/starmap/people?scope=party', { people: [{ name: 'Test_Ava', position: { place: { id: PYRO, name: 'x' } } }] });
  await r.wishes.flush();
  const written = readFileSync(r.file, 'utf8');
  assert.ok(written.includes('p_armor_core_01_01_01.m') && written.includes(PYRO));
  assert.ok(!written.includes('Test_Ava'), 'no people');
  r.later(KEPT_MS - 10_000);
  assert.equal(rankOf(PYRO, r.make().situation()), RANK.partyPlaces);
  r.later(20_000);
  const s = r.make().situation();
  assert.equal(rankOf(PYRO, s), RANK.otherSystems);
  assert.equal(s.party.gear.size, 0);
});

test('names that are not in the places data, and gear that is not gear, count for nothing', () => {
  assert.deepEqual(placeIds('nowhere at all'), []);
  assert.deepEqual(placeIds(undefined), []);
  assert.deepEqual(gearKeys(null), []);
  assert.deepEqual(gearKeys({ body: 'f', note: 'two words', n: 3 }), []);
  assert.deepEqual(placeIds({ id: TRESSLER })[0], getPlace(TRESSLER) && placeIds(TRESSLER)[0]);
});

test('the file is not written again and again while you play', async () => {
  const r = rig();
  const answer = (cls: string) => r.wishes.answer('/telemetry/board/party', { players: [{ gear: { body: 'm', core: { cls } } }] });
  const written = () => readFileSync(r.file, 'utf8');
  answer('p_core_01');
  // until it is there: on a busy PC the first write outlasts any fixed pause
  for (let i = 0; i < 500 && !(existsSync(r.file) && written().includes('p_core_01.m')); i++) await new Promise((done) => setTimeout(done, 10));
  const first = written();
  for (let i = 0; i < 5; i++) {
    r.later(5000);
    answer('p_core_01');
  }
  r.later(5000);
  answer('p_core_02');
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(written(), first, 'the same again, and a new name within the minute, wait');
  await r.wishes.flush();
  assert.ok(written().includes('p_core_02.m'));
});

test('the party list is read at the start, when somebody joins or leaves, and every ten minutes while in a party', async () => {
  const world = { at: 1_000_000, on: true, members: '', status: 403 as number | null, reads: 0 };
  const look = partyReader({
    on: () => world.on,
    members: () => world.members,
    now: () => world.at,
    read: async () => (world.reads++, world.status === null ? null : { status: world.status }),
  });
  const after = async (ms: number) => {
    world.at += ms;
    await look();
    return world.reads;
  };
  world.on = false;
  assert.equal(await after(0), 0, '3D off: nothing is read');
  world.on = true;
  assert.equal(await after(0), 1);
  assert.equal(await after(EVERY_MS * 3), 1, 'in no party: not again');
  world.members = 'Test_Ava|1';
  world.status = 200;
  assert.equal(await after(0), 2, 'somebody joined');
  assert.equal(await after(MIN_GAP_MS), 2, 'nothing changed');
  assert.equal(await after(EVERY_MS), 3);
  world.members = 'Test_Ava,Test_Bo|2';
  assert.equal(await after(1000), 3, 'not sooner than a minute');
  assert.equal(await after(MIN_GAP_MS), 4);
  world.status = null;
  world.members = '';
  assert.equal(await after(MIN_GAP_MS), 5);
  assert.equal(await after(MIN_GAP_MS), 6, 'a failed read is tried again');
  assert.equal(await after(MIN_GAP_MS), 6, 'after two failures: not before five minutes');
  assert.equal(await after(BACKOFF_MS[1] - MIN_GAP_MS), 7);
  assert.equal(await after(BACKOFF_MS[1]), 7, 'and then fifteen');
  assert.equal(await after(BACKOFF_MS[2] - BACKOFF_MS[1]), 8);
  world.status = 403;
  assert.equal(await after(BACKOFF_MS[3]), 9);
  assert.equal(await after(EVERY_MS), 9, 'in no party');
  world.status = 200;
  world.members = 'Test_Ava|1';
  assert.equal(await after(0), 10);
  world.at += EVERY_MS - 1000;
  look.heard();
  assert.equal(await after(5000), 10, 'a page has just read it');
  assert.equal(await after(EVERY_MS), 11);
});

test('a planet goes by who is at it or jumping there, else it waits like another system', () => {
  const at = (over: Partial<Situation>) => planetRank('nyx-i-far', { ...nothingKnown(), system: 'nyx', ...over });
  assert.ok(getPlace('nyx-i'), 'the planet is a place');
  assert.equal(at({ here: new Set(['nyx-i', 'nyx']) }), RANK.here);
  assert.equal(at({ to: new Set(['nyx-i']) }), RANK.jumping);
  assert.equal(at({ party: { gear: new Set(), places: new Set(['nyx-i']) } }), RANK.partyPlaces);
  assert.equal(at({}), RANK.otherSystems);
});

test('settlements: where the player is, then the party, then the rest from the player outwards', () => {
  const at = (id: number, place: string, x: number, y: number) => ({ id, place, at: [x, y, 0] });
  const list = [at(1, 'far', -1, 0), at(2, 'party', 0, 1), at(3, 'near', 0.9, 0.1), at(4, 'here', 1, 0)];
  const s: Situation = { ...nothingKnown(), here: new Set(['here']), party: { gear: new Set(), places: new Set(['party']) } };
  assert.deepEqual(settlementOrder(list, s), ['4', '2', '3', '1']);
  assert.deepEqual(settlementOrder(list, nothingKnown()), [], 'nobody is anywhere known: the painter\'s own order');
});

test('the admin map list is never remembered: no listener hears of it, and the build order would not take it', async () => {
  const r = rig();
  const heard: string[] = [];
  const stop = onPageAnswer((route, data) => { heard.push(route); r.wishes.answer(route, data); });
  const body = (place: string) => ({ people: [{ id: 'x1', name: 'Test_Bo', position: { place: { id: place }, trip: { to: { id: PYRO } } } }] });
  const api = createPageApi({ base: 'http://test.invalid', token: async () => 'test-token', warn: () => undefined, fetch: (async (url: string) => Response.json(body(url.includes('scope=admin') ? TRESSLER : EVERUS))) as typeof fetch });
  try {
    const got = await api.get(EVERYONE_PATH);
    assert.equal(got?.body.people[0].position.place.id, TRESSLER, 'whoever asked gets it');
    await r.wishes.flush();
    assert.deepEqual([heard, existsSync(r.file)], [[], false]);
    r.wishes.answer(EVERYONE_PATH, body(TRESSLER));
    assert.deepEqual([...r.wishes.situation().others.places], []);

    // the lists this player shares in are heard as before
    await api.get('/starmap/people?scope=shared');
    await r.wishes.flush();
    assert.deepEqual(heard, ['/starmap/people?scope=shared']);
    const kept = readFileSync(r.file, 'utf8');
    assert.match(kept, /everus-harbor/);
    assert.doesNotMatch(kept, /port-tressler/);
  } finally {
    stop();
  }
});

test('the admin map list is not held with the boards the windows share', async () => {
  const asked: string[] = [];
  const shared = shareParty(async (path) => (asked.push(path), { status: 200, body: {} }), () => 1000);
  for (const path of [EVERYONE_PATH, EVERYONE_PATH, '/starmap/people?scope=shared', '/starmap/people?scope=shared']) await shared(path);
  assert.deepEqual(asked, [EVERYONE_PATH, EVERYONE_PATH, '/starmap/people?scope=shared']);
  assert.deepEqual(shared.kept(), ['/starmap/people?scope=shared']);
});
