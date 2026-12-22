import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentInjuries, INJURY_KEPT_MS, InjuryReader } from '../../shared/telemetry/injuries';

/** Invented lines in the game's shapes. */
const at = (min: number, sec = 0) => new Date(Date.parse('2031-03-04T10:00:00.000Z') + min * 60_000 + sec * 1000).toISOString();
const hud = (min: number, text: string) =>
  `<${at(min)}> [Notice] <SHUDEvent_OnNotification> Added notification "${text}" [7] to queue. New queue size: 1, MissionId: [0], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]`;
const hurt = (min: number, part: string, tier: number, word = 'Minor') => hud(min, `${word} Injury Detected - ${part} - Tier ${tier} Treatment Required : `);
const login = (min: number, geid = 1) =>
  `<${at(min)}> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid ${geid} - accountId 1 - name Test_Pilot - state STATE_CURRENT [Login]`;
const item = (min: number, port: string, status = 'persistent') =>
  `<${at(min)}> [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[test_1, test, 1] Status[${status}] Port[${port}] Elapsed[1.000000]`;
const bed = (min: number, actor: string, legL: boolean, armL = false) =>
  `<${at(min)}> [Notice] <MED BED HEAL> Actor: ${actor} (Non-Authoritative CLIENT: Test_Pilot) | [x] | -> Perform surgery event Success, med bed name: Test_Bed, vehicle name: none, head: false torso: false leftArm: ${armL} rightArm: false leftLeg: ${legL} rightLeg: false [Actor]`;

const read = (...lines: string[]) => {
  const r = new InjuryReader();
  lines.forEach((l) => r.line(l));
  return r.injuries;
};
const tiers = (lines: string[]) => Object.fromEntries(Object.entries(read(...lines)).map(([k, v]) => [k, v.tier]));
const start = [login(0), item(1, 'Armor_Torso')];

test('nothing reported: nothing, never "all clear"', () => {
  assert.deepEqual(read(...start), {});
});

test('each of the six parts, with tier and time', () => {
  const parts = ['Head', 'Torso', 'Left arm', 'Right arm', 'Left leg', 'Right leg'];
  const got = read(...start, ...parts.map((p, i) => hurt(2 + i, p, 3)));
  assert.deepEqual(Object.keys(got), ['head', 'torso', 'armL', 'armR', 'legL', 'legR']);
  assert.deepEqual(got.legR, { tier: 3, at: at(7) });
});

test('the worst tier of a part stands, a worse one replaces it', () => {
  assert.deepEqual(read(...start, hurt(2, 'Torso', 2, 'Moderate'), hurt(3, 'Torso', 3)).torso, { tier: 2, at: at(2) });
  assert.deepEqual(read(...start, hurt(2, 'Torso', 3), hurt(3, 'Torso', 1, 'Severe')).torso, { tier: 1, at: at(3) });
  assert.deepEqual(read(...start, hurt(2, 'Torso', 1, 'Severe'), hurt(70, 'Torso', 3)).torso, { tier: 3, at: at(70) });
});

test('quoted in a message, or cut short, it is not a report', () => {
  assert.deepEqual(read(...start, hud(2, 'Someone: Minor Injury Detected - Head - Tier 3 '), `<${at(3)}> [Notice] <Chat> Minor Injury Detected - Head - Tier 3 `), {});
});

test('the med bed line clears the parts it treated, only for the player', () => {
  const sore = [...start, hurt(2, 'Left leg', 3), hurt(2, 'Left arm', 3)];
  assert.deepEqual(tiers([...sore, bed(3, 'Test_Pilot', true)]), { armL: 3 });
  assert.deepEqual(tiers([...sore, bed(3, 'Test_Pilot', true, true)]), {});
  assert.deepEqual(tiers([...sore, bed(3, 'Other_Pilot', true, true)]), { legL: 3, armL: 3 });
});

test('the bed hint of 5.0 drops everything: the treatment itself writes nothing', () => {
  assert.deepEqual(tiers([...start, hurt(2, 'Head', 3), hud(3, 'Medical Bed: The bed has restored your health and reset your BDL.')]), {});
});

test('death, respawn, menu, a new session and another character clear; a menu placeholder does not', () => {
  const sore = [login(0), `<${at(0, 1)}> Loading GameModeRecord='SC_Default'`, item(1, 'Armor_Torso'), hurt(2, 'Head', 3)];
  const died = `<${at(3)}> [Notice] <[ActorState] Dead> [ACTOR STATE][x] Actor 'Test_Pilot' [1] ejected from zone 'a' [2] to zone 'b' [3] due to x.`;
  assert.deepEqual(tiers([...sore, died]), {});
  assert.deepEqual(tiers([...sore, died.replace('Test_Pilot', 'Other_Pilot')]), { head: 3 });
  assert.deepEqual(tiers([...sore, item(4, 'Body_ItemPort')]), {});
  assert.deepEqual(tiers([...sore, item(4, 'Body_ItemPort', 'local')]), { head: 3 });
  assert.deepEqual(tiers([...sore, `<${at(4)}> Loading GameModeRecord='SC_Frontend'`]), {});
  assert.deepEqual(tiers([...sore, `<${at(4)}>    [Cmdline  ] --system-trace-env-id='pub-sc-alpha-500-1234567'`]), {});
  assert.deepEqual(tiers([...sore, login(4, 2)]), {});
});

test('an old report runs out', () => {
  const all = read(...start, hurt(2, 'Head', 3), hurt(30, 'Torso', 3));
  const now = Date.parse(at(2)) + INJURY_KEPT_MS;
  assert.deepEqual(Object.keys(currentInjuries(all, now - 1)), ['head', 'torso']);
  assert.deepEqual(Object.keys(currentInjuries(all, now)), ['torso']);
});
