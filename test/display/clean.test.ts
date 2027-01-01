import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanBoard, cleanCams, cleanEveryone, cleanEvents, cleanLocal, cleanOrg, cleanPeople, cleanPlace, cleanSnapshot } from '../../shared/display/clean';
import { readMessage } from '../../shared/display/protocol';
import { sessionKeys } from '../../electron/modules/display/keys';
import { buildRow, eventText, type Live } from '../../shared/telemetry/live-model';

const key = sessionKeys(new Uint8Array(32));
/** Words that stand for what must never leave the app; each is put into every place a new field could come from. */
const SECRET = 'SECRET-do-not-send';
const ID = '877609015558';
/** The same object with an unknown field at every level. */
const salted = (v: any): any => (Array.isArray(v) ? v.map(salted) : v && typeof v === 'object' ? { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, salted(x)])), newField: SECRET, position: { x: SECRET, y: 22462085.5 } } : v);

const snapshot = {
  actor: {
    state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', seat_name: `RSI_Galaxy_SCItem_Seat_Pilot_${ID}`, crew_role: 'ACTOR_CREW_ROLE_PILOT', uec_balance: 7654321 },
    vitals: { health: { current: 80, max: 100 }, oxygen: { current: 50, max: 100 }, hunger: { current: 1, max: 2 }, heart_rate: '96.5', gravity: 1, body_temperature: { current: 37 } },
    environment: { external_temperature: 20, breathable_atmosphere: true },
  },
  vehicle: { state: {
    name: `RSI_Galaxy_${ID}`, class_name: 'RSI_Galaxy', health: 0.7, shields: { level: 0.5, faces: [1, 0.5, 0, 1] }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM', spooled: true },
    flight: { state: { gear: 'GEAR_STATE_DEPLOYED' }, instruments: { speed: 120, altitude: 900, heading: 90, quantum_fuel: 0.5, g_meter: { current: 1, max: 4 }, boost: { reserves: 0.9, engaged: true } }, settings: { ifcs_g_safe: { active: true } } },
    annunciators: { pwr: 'ANNUNCIATOR_STATE_NOMINAL', shld: 'ANNUNCIATOR_STATE_MAJOR' }, power: { engines: true, weapons: false }, doors: { open_state: 'DOOR_OPEN_STATE_CLOSED' }, lights_enabled: true,
  } },
  weapons: { preset_name: 'All', settings: { gimbals_locked: true }, weapons: [{ name: `KLWE_LaserRepeater_S5_${ID}`, ready_to_fire: true }], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 40 }] },
};
const at = new Date().toISOString();
const live = (snap: unknown): Live => ({ userId: 'me', clientId: 'c', username: 'Test_Ava', snapshot: snap as any, capturedAt: at, receivedAt: at });
const clear = (out: unknown) => {
  const s = JSON.stringify(out);
  for (const bad of [SECRET, ID, '22462085', '7654321', 'user-0001', 'user-0002', 'client-9', 'room-77']) assert.ok(!s.includes(bad), `${bad} in ${s.slice(0, 300)}`);
};

test('the page model reads the same from a cleaned snapshot, and nothing unknown gets through', () => {
  const now = Date.now();
  const full = buildRow(live(snapshot), { now, events: [] });
  const out = cleanSnapshot(salted(snapshot), key);
  const row = buildRow(live(out), { now, events: [], showBalance: true });
  assert.equal(row.balance, '');
  const less = (r: any) => ({ ...r, live: null, ship: { ...r.ship, vehicleKey: '' } });
  assert.deepEqual(less(row), less(full));
  assert.match(row.ship!.vehicleKey, /^RSI_Galaxy_\d{12}$/);
  clear(out);
});

test('two people in one ship still share it; another ship of the class is another', () => {
  const ship = (id: string, k = key) => cleanSnapshot({ vehicle: { state: { name: `RSI_Galaxy_${id}` } } }, k).vehicle.state.name;
  assert.equal(ship(ID), ship(ID));
  assert.notEqual(ship(ID), ship('877609015559'));
  assert.notEqual(ship(ID), ship(ID, sessionKeys()));
});

test('a place is the map\'s own id: no room codes, no coordinates', () => {
  assert.equal(cleanPlace({ id: 'microtech_22462085_37185745', name: 'microTech' })!.id, cleanPlace({ id: 'microtech', name: '' })!.id);
  const near = cleanPlace({ id: 'ab_mine_stanton4_med_006', name: '' })!;
  assert.equal(near.near, true);
  clear(near);
  assert.deepEqual(cleanPlace({ id: 'nowhere_22462085_1', name: `Hall_${ID}` }), { id: '', name: 'Hall_00000' });
});

test('own events: readable, without money, other players or ids', () => {
  const e = (type: string, summary: string, data = {}) => salted({ id: `${type}-${ID}`, type, at, summary, severity: 'info', data });
  const out = cleanEvents([e('vehicle_entered', `Entered RSI_Galaxy_${ID}`), e('balance_changed', '+7654321 aUEC'), e('log_kill', 'Test_Bo killed Test_Cy'), e('crew_role_changed', 'x', { to: 'PILOT', balance: 7654321 }), { type: 'BAD type', at }], key, true);
  assert.deepEqual(out.map((x) => x.type), ['vehicle_entered', 'crew_role_changed']);
  assert.equal(eventText(out[0]), 'Entered Galaxy');
  assert.deepEqual(out[1].data, { to: 'PILOT' });
  clear(out);
});

test('own place, jump, contract and last ship are kept, field by field', () => {
  const place = { id: 'microtech_22462085_37185745', name: 'microTech' };
  const local: any = {
    quantum: { phase: 'travelling', spool: 100, calibration: 100 }, trip: { stage: 'travelling', origin: place, target: place, charge: 1, progress: 0.5, eta: 10, distance: 5, speed: 2, joined: false, since: 3 },
    where: { path: [place], law: 'UEE', armistice: true }, operator: 'Flight', crime: 2, contract: { title: 'Haul', from: 'Covalex', step: 'Go', done: 1, total: 3, endsAt: null },
    game: { stage: 'In game', menu: false, mode: 'pu' }, lastShip: { vehicle: snapshot.vehicle.state, place: 'microTech', leftAt: 5, destroyedAt: null },
  };
  const out = cleanLocal(salted(local), key)!;
  assert.deepEqual({ ...out, trip: 0, where: 0, lastShip: 0 }, { ...local, trip: 0, where: 0, lastShip: 0 });
  assert.equal(out.trip!.progress, 0.5);
  assert.equal(out.where!.armistice, true);
  assert.equal((out.lastShip!.vehicle as any).class_name, 'RSI_Galaxy');
  clear(out);
});

test('gear, the ship somebody left and their contract go along by class and name, without ids', () => {
  const gear = salted({ slots: salted({ core: 'test_core_01', primary1: 'test_rifle_01', sidearm: `gun_${ID}`, legs: 5, pocket: 'test_rifle_02' }), helmetAt: 'belt', hand: 'primary1', injuries: { armL: 2, tail: 3, head: 9 }, body: 'f' });
  const lastShip = salted({ shipKey: ID, name: 'Galaxy', className: 'RSI_Galaxy', hull: 80, shields: null, faces: [1, 0.5], leftAt: at, lost: false, place: { id: 'microtech_22462085_37185745', name: 'microTech' } });
  const contract = salted({ name: 'Haul', organization: 'Covalex', objective: 'Load it' });
  const out = cleanBoard({ generatedAt: at, players: [{ userId: 'user-0001', username: 'Test_Ava', snapshot, gear, lastShip, contract }, { userId: 'user-0002', username: 'Test_Bo', snapshot, shipKey: ID, gear: { slots: {}, body: 'm' } }] }, key, true, (cls) => `Name of ${cls}`);
  clear(out);
  const [a, b] = out.players;
  assert.deepEqual(a.gear, { slots: { core: 'test_core_01', primary1: 'test_rifle_01' }, helmetAt: 'belt', hand: 'primary1', injuries: { armL: 2 }, body: 'f' });
  assert.deepEqual(out.names, { test_core_01: 'Name of test_core_01', test_rifle_01: 'Name of test_rifle_01' });
  assert.equal(a.lastShip.shipKey, b.shipKey, 'the ship left is the one somebody else is in');
  assert.match(b.shipKey, /^p[a-z0-9]{16}$/);
  assert.deepEqual([a.lastShip.className, a.lastShip.hull, a.lastShip.faces, a.lastShip.place.name, a.contract], ['RSI_Galaxy', 80, [1, 0.5], 'microTech', { name: 'Haul', organization: 'Covalex', objective: 'Load it' }]);
  assert.deepEqual([b.gear, b.lastShip, b.contract], [undefined, undefined, undefined]);
  assert.equal(out.generatedAt, at);
});

test('boards, rosters and cams name nobody by an account id, and stay consistent with each other', () => {
  const p = salted({ userId: 'user-0001', username: 'Test_Ava', clientId: 'client-9', gear: { a: SECRET }, snapshot, capturedAt: at, receivedAt: at, fps: 10, channel: 'LIVE', you: true });
  p.position = { source: 'telemetry', x: 22462085.5, room: 'room-77', place: { id: 'microtech_22462085_37185745', name: 'microTech' }, seenAt: at, trip: { phase: 'travelling', from: { id: 'room-77' }, to: { id: 'microtech' }, totalM: 5, remainingM: 1, pos: [SECRET] } };
  const board = cleanBoard({ players: [p, { username: 'no id' }], timeline: [{ id: 1, type: 'landed', at, summary: 'Landed', userId: 'user-0001', username: 'x', clientId: 'client-9' }], room: 'room-77' }, key);
  const party = cleanBoard({ players: [p] }, key, true);
  const org = cleanOrg({ selfId: 'user-0001', roster: { id: 'room-77', members: [salted({ userId: 'user-0001', name: 'Test_Ava', status: 'ship', health: 5, o2: 6, shipKey: ID })], ships: [salted({ key: ID, className: 'RSI_Galaxy', name: `RSI_Galaxy_${ID}`, hull: 5, shields: 6, faces: [1] })] }, layout: { updatedBy: 'user-0002', editors: ['user-0002'], entries: [{ kind: 'member', userId: 'user-0001' }] } }, key);
  const cams = cleanCams({ frames: [salted({ userId: 'user-0001', username: 'Test_Ava', at, ageMs: 5 })] }, key);
  for (const x of [board, party, org, cams]) clear(x);
  const me = board.players[0].userId;
  assert.match(me, /^p[a-z0-9]{16}$/);
  assert.deepEqual([board.timeline[0].userId, party.players[0].userId, org.selfId, org.roster.members[0].userId, org.layout.entries[0].userId, cams.frames[0].userId], [me, me, me, me, me, me]);
  assert.equal(org.roster.members[0].shipKey, org.roster.ships[0].key);
  assert.equal(board.players[0].position, undefined);
  assert.equal(party.players[0].position.place.id, cleanPlace({ id: 'microtech' })!.id);
  assert.equal(party.players[0].position.trip.remainingM, 1);
  // the party's timeline says what a board's does: no money, none of the log's own lines
  const event = (type: string) => ({ id: type, userId: 'user-0001', type, at, severity: 'alert', summary: 'said in full', data: { to: 'somewhere' } });
  const down = cleanBoard({ players: [], timeline: ['game_actor_downed', 'player_respawn', 'jump_started', 'balance_changed', 'log_line'].map(event) }, key, true) as { timeline: Array<Record<string, unknown>> };
  assert.deepEqual(down.timeline.map((e) => [e.type, e.summary, e.data, e.userId]), ['game_actor_downed', 'player_respawn', 'jump_started'].map((type) => [type, 'said in full', { to: 'somewhere' }, me]));
});

test('odd answers do not break it', () => {
  for (const bad of [null, 5, 'x', [], { players: 5, frames: {}, roster: [], timeline: [null, 3] }]) for (const f of [cleanBoard, cleanCams, cleanOrg]) f(bad, key);
  assert.deepEqual(cleanSnapshot({ vehicle: { state: null }, actor: 'x' }, key), { actor: {}, vehicle: { state: {} } });
});

test('a display can say three things and nothing else', () => {
  assert.deepEqual(readMessage('{"t":"ask","id":1,"what":"board","tag":"VOID"}'), { t: 'ask', id: 1, what: 'board', tag: 'VOID', who: '', file: '' });
  for (const bad of ['', '[]', 'null', '{"t":"post"}', '{"t":"ask","id":1,"what":"/auth/me"}', '{"t":"ask","id":1,"what":"board","tag":"../../auth"}', '{"t":"ask","id":1,"what":"gear","file":"../a.bin"}', '{"t":"ask","id":1,"what":"gear","file":"C:\\\\a.bin"}', '{"t":"ask","id":-1,"what":"orgs"}', '{"t":"ask","id":1,"what":"cam","who":"user-0001"}', '{"t":"hello","key":"short"}', '{"t":"hello","name":"<b>"}', '{"t":"show","on":1}'])
    assert.equal(readMessage(bad), null, bad);
});

test('people on the map: who, why and which place; no ids of the server, no exact spot, nobody without a sign-in', () => {
  const position = {
    source: 'telemetry', place: { id: 'microtech_22462085_37185745', name: 'microTech' }, placeAt: at, seenAt: at, placeWithin: [`zone_${ID}`],
    exact: { at, fixAt: at, system: 'stanton', body: 'microtech', lat: 22462085.5, lon: 1, space: { x: 22462085 } },
    trip: { id: `trip-${ID}`, phase: 'travelling', from: { id: 'room-77', name: '' }, to: { id: 'hurston', name: 'Hurston' }, startedAt: at, updatedAt: at, totalM: 100, remainingM: 40, etaSeconds: 9, secret: SECRET },
  };
  const person = { id: 'user-0001', name: 'Test_Ava', crew: 'client-9', via: ['party', 'VOID', 'admin', `a b ${SECRET}`], position, live: { status: 'ship', ship: 'Galaxy', heading: 22462085, vessel: { className: SECRET } }, recent: [{ other: SECRET }], newField: SECRET };
  const out = cleanPeople({ generatedAt: at, newField: SECRET, myLast: { place: { id: SECRET } }, people: [person, { ...person, id: 'user-0002', guest: true, name: 'Unknown' }, { name: SECRET }] }, key);
  clear(out);
  assert.equal(out.people.length, 1);
  const [p] = out.people;
  assert.deepEqual([p.name, p.you, p.via, p.live], ['Test_Ava', false, ['party', 'VOID'], { status: 'ship', ship: 'Galaxy' }]);
  assert.match(p.id, /^p[a-z0-9]{16}$/);
  assert.equal(p.position.place.id, cleanPlace({ id: 'microtech', name: '' })!.id);
  assert.deepEqual([p.position.trip.to.id, p.position.trip.remainingM, p.position.trip.etaSeconds, 'exact' in p.position], [cleanPlace({ id: 'hurston' })!.id, 40, 9, false]);
  assert.deepEqual(cleanPeople(null, key).people, []);
});

test('the admin list: a place and never where exactly; who has none, and an app that is not signed in, are there too', () => {
  const position = { source: 'telemetry', place: { id: 'microtech_22462085_37185745', name: 'microTech' }, seenAt: at, exact: { body: 'microtech', lat: 22462085.5, space: { x: 22462085 } } };
  const base = { id: 'user-0001', name: 'Test_Ava', via: ['VOID', 'admin'], position, crew: 'client-9', signal: 'live', signalAt: at, trouble: ['dead'], live: { status: 'ship', ship: 'Galaxy', vessel: { className: SECRET } }, newField: SECRET };
  const out = cleanEveryone({ generatedAt: at, total: 700, secret: SECRET, people: [base, { ...base, id: 'user-0002', name: 'Unknown', via: ['guest'], guest: true, signal: 'none' }, { ...base, id: 'x3', via: ['admin'], position: null, signal: SECRET }, { name: SECRET }] }, key);
  clear(out);
  const [a, b, c] = out.people;
  assert.deepEqual([out.total, out.people.length], [700, 3]);
  assert.deepEqual([a.via, a.signal, a.live, 'exact' in a.position, 'guest' in a], [['VOID'], 'live', { status: 'ship', ship: 'Galaxy' }, false, false]);
  assert.deepEqual([b.guest, b.via, b.signal], [true, [], 'none']);
  assert.deepEqual([c.position, c.via, c.signal], [null, [], 'none']);
  assert.equal(a.id, cleanPeople({ people: [base] }, key).people[0].id, 'the same person as in `people`');
  assert.deepEqual(cleanEveryone(null, key), { generatedAt: '', total: 0, people: [] });
  assert.equal(readMessage('{"t":"ask","id":1,"what":"everyone"}')?.t, 'ask');
});
