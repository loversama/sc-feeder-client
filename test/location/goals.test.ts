/** Made-up lines: the positions are worked out from listed places, never taken from anybody's log. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GoalBook, goalPlace } from '../../shared/missions/goals';
import { SURFACE_PLACES } from '../../shared/location/data';
import { bodyById } from '../../shared/location/geo';

const at = (lat: number, lon: number, r: number) => {
  const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return [r * Math.cos(a) * Math.cos(o), r * Math.cos(a) * Math.sin(o), r * Math.sin(a)] as const;
};
const place = (id: string) => {
  const [, , on, lat, lon, d] = SURFACE_PLACES.find((p) => p[0] === id)!;
  return { on, lat, lon, r: d ?? bodyById(on)!.radius + 100 };
};
const lorville = place('lorville');
const MISSION = '11111111-1111-1111-1111-111111111111';
const PHASE = 'aaaaaaaa-0000-0000-0000-000000000001';
const marker = (objective: string, pos: readonly number[], contract = 'Test_Haul_Stanton1_Small', mission = MISSION, id = 7) =>
  `<2030-01-01T10:00:00.000Z> [Notice] <CLocalMissionPhaseMarker::CreateMarker> Creating objective marker: missionId [${mission}], generator name [Test], contract [${contract}], contractDefinitionId[d], objectiveId [${objective}], markerEntityId [${id}], zoneHostId [1], position [x: ${pos[0].toFixed(3)}, y: ${pos[1].toFixed(3)}, z: ${pos[2].toFixed(3)}] [Team_X][Missions]`;
const accepted = `<2030-01-01T10:00:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Contract Accepted:  Practice ~mission(Cargo) Haul: " [3] to queue. New queue size: 1, MissionId: [${MISSION}], ObjectiveId: [] [Team_X]`;
const upsert = (objective: string, state: string) => `<2030-01-01T10:05:00.000Z> [Notice] <ObjectiveUpserted> Received ObjectiveUpserted push message for: mission_id ${MISSION} - objective_id ${objective} - state MISSION_OBJECTIVE_STATE_${state} - created 0 [Team_X]`;
const ended = `<2030-01-01T10:09:00.000Z> [Notice] <EndMission> Ending mission for player. MissionId[${MISSION}] Player[TestPilot] PlayerId[1] CompletionType[Abandon] Reason[x] [Team_X]`;

const two = () => {
  const book = new GoalBook();
  book.note(marker(`pickup_${PHASE}_0`, at(lorville.lat, lorville.lon, lorville.r)));
  book.note(marker(`dropoff_${PHASE}_0`, at(10, 20, 1_000_200), undefined, undefined, 8));
  book.note(accepted);
  return book;
};

test('a goal at a listed place or with the planet in the contract is placed; the mission names it', () => {
  const goals = two().goals();
  assert.deepEqual(goals.map((g) => [g.action, g.bodyId, g.name, g.more]), [['pickup', 'hurston', 'Practice Haul', 0], ['dropoff', 'hurston', 'Practice Haul', 0]]);
  assert.ok(Math.abs(goals[1].lat - 10) < 1e-6 && Math.abs(goals[1].lon - 20) < 1e-6 && goals[1].height === 200);
});

test('a body that is not certain gives no goal', () => {
  // 1000 km fits more than one planet, and nothing says which
  assert.equal(goalPlace(...at(10, 20, 1_000_200), 'Test_Delivery'), 'no place near');
  // the contract's planet does not fit the distance from the centre
  assert.equal(goalPlace(...at(10, 20, 1_200_000), 'Test_Haul_Stanton1'), 'no place near');
  // a moon's contract is not the planet's; inside a station or hangar the numbers are small
  assert.equal(goalPlace(...at(10, 20, 1_000_200), 'Test_Haul_Stanton1a'), 'no place near');
  assert.equal(goalPlace(12, -4, 3, 'Test_Haul_Stanton1'), 'station');
});

test('done, abandoned and new session: gone at once', () => {
  let book = two();
  assert.equal(book.note(upsert(`pickup_${PHASE}_0`, 'INPROGRESS')), false);
  assert.equal(book.note(upsert(`pickup_${PHASE}_0`, 'COMPLETED')), true);
  assert.deepEqual(book.goals().map((g) => g.action), ['dropoff']);
  book = two();
  book.note(`<t> <ObjectiveComplete> Received ObjectiveComplete push message for: mission_id ${MISSION} - objective_id phase_${PHASE} - state MISSION_OBJECTIVE_STATE_COMPLETED [x]`);
  assert.deepEqual(book.goals(), []);
  book = two();
  assert.equal(book.note(ended), true);
  assert.deepEqual(book.goals(), []);
  book.note(marker(`pickup_${PHASE}_0`, at(lorville.lat, lorville.lon, lorville.r)));
  assert.deepEqual(book.goals(), [], 'a late line does not bring it back');
  for (const line of ['<2030-01-02T00:00:00.000Z> Log started on x', '<t> [Notice] <SystemQuit> x', '<t> <Channel Disconnected> cause=1 gamerules="SC_Default"']) {
    book = two();
    assert.equal(book.note(line), true, line);
    assert.deepEqual(book.goals(), []);
  }
});

test('several on one spot are one', () => {
  const book = two();
  book.note(marker(`pickup_bbbbbbbb_0`, at(lorville.lat, lorville.lon, lorville.r), undefined, '22222222-2222-2222-2222-222222222222', 9));
  assert.deepEqual(book.goals().map((g) => g.more), [1, 0]);
});

const spot = (result: ReturnType<typeof goalPlace>) => (typeof result === 'string' ? result : result.body.id);

test('two listed places on different bodies could be meant: no goal', () => {
  const rows: typeof SURFACE_PLACES = [['a', 'A', 'hurston', 10, 20], ['b', 'B', 'microtech', 10, 20]];
  const pos = at(10, 20, 1_000_100);
  assert.equal(spot(goalPlace(...pos, 'Test_Delivery', null, rows)), 'two places could be meant');
  assert.equal(spot(goalPlace(...pos, 'Test_Delivery', null, rows.slice(1))), 'microtech');
  // the contract does not break the tie
  assert.equal(spot(goalPlace(...pos, 'Test_Haul_Stanton1', null, rows)), 'two places could be meant');
});

test('the contract names another planet than the listed place: a contradiction; its moon is fine', () => {
  const pos = at(10, 20, 1_000_100);
  assert.equal(spot(goalPlace(...pos, 'Test_Haul_Stanton4', null, [['a', 'A', 'hurston', 10, 20]])), 'contradiction');
  const moon = at(10, 20, bodyById('daymar')!.radius + 100);
  assert.equal(spot(goalPlace(...moon, 'Test_Haul_Stanton2', null, [['d', 'D', 'daymar', 10, 20]])), 'daymar');
  assert.equal(spot(goalPlace(...moon, 'Test_Haul_Stanton1', null, [['d', 'D', 'daymar', 10, 20]])), 'contradiction');
});

test("with the player's system named, a place in another system does not count", () => {
  const rows: typeof SURFACE_PLACES = [['a', 'A', 'hurston', 10, 20], ['n', 'N', 'nyx-i', 10, 20]];
  const pos = at(10, 20, 1_000_100);
  assert.equal(spot(goalPlace(...pos, 'Test_Delivery', 'stanton', rows)), 'hurston');
  assert.equal(spot(goalPlace(...pos, 'Test_Delivery', 'pyro', rows)), 'no place near');
});

test('a goal without a place says why, and one mission close together is one mark', () => {
  const why: string[] = [];
  const book = new GoalBook(undefined, (w) => why.push(w));
  book.note(marker(`pickup_${PHASE}_0`, [1, 2, 3]));
  assert.deepEqual(why, ['station']);
  book.note(marker(`pickup_${PHASE}_1`, at(lorville.lat, lorville.lon, lorville.r), undefined, undefined, 8));
  book.note(marker(`dropoff_${PHASE}_1`, at(lorville.lat + 0.005, lorville.lon, lorville.r), undefined, undefined, 9));
  assert.deepEqual(book.goals().map((g) => g.more), [1]);
});

test('at the end of a session: how many marker lines, and how many contracts were not accepted in it', () => {
  const said: [number, number][] = [];
  const book = new GoalBook((lines, again) => said.push([lines, again]));
  const pos = at(lorville.lat, lorville.lon, lorville.r);
  book.note(marker(`pickup_${PHASE}_0`, pos));
  book.note(accepted);
  book.note('<t> [Notice] <SystemQuit> x');
  book.note('<t> Log started on x');
  // written again, with no new accept
  book.note(marker(`pickup_${PHASE}_0`, pos));
  book.note('<t> [Notice] <SystemQuit> x');
  assert.deepEqual(said, [[1, 0], [1, 1]]);
});
