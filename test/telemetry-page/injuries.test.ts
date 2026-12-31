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

test('the bed hint clears nothing: the bed refills health, the injuries stay', () => {
  assert.deepEqual(tiers([...start, hurt(2, 'Head', 3), hud(3, 'Medical Bed: The bed has restored your health and reset your BDL. Use the Treatment tab to heal injuries')]), { head: 3 });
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

/** A reader with its own clock: `say` = a log line written at that minute, `max` = telemetry's maximum health then. */
function live() {
  let clock = 0;
  const reader = new InjuryReader(() => clock);
  const to = (min: number, s = 0) => (clock = Date.parse(at(min)) + s * 1000);
  return {
    reader,
    to,
    say: (min: number, line: string) => (to(min), reader.line(line)),
    max: (min: number, value: number, s = 0) => (to(min, s), reader.health(value)),
    shown: () => Object.entries(reader.current()).map(([part, i]) => `${part} ${i.tier}`),
  };
}
const bedHint = (min: number) => hud(min, 'Medical Bed: Heal your injuries here');
const next = (min: number, part: string, tier: number, word = 'Moderate') => `<${at(min)}> [Notice] <UpdateNotificationItem> Notification "${word} Injury Detected - ${part} - Tier ${tier} (Test hint): " [4], Action: Next [Team_Test][Missions][Comms]`;

test('while the maximum health stays low, an old report does not run out', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(0, 95.16, 1);
  m.say(70, hurt(70, 'Right leg', 2));
  m.max(70, 90.625, 1);
  assert.deepEqual(m.shown(), ['armL 2', 'legR 2']);
});

test('without a fresh maximum, age counts as before', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.to(70);
  m.say(70, hurt(70, 'Right leg', 2));
  assert.deepEqual(m.shown(), ['legR 2']);
});

test('arm, then the bed, then a leg: both are shown', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(0, 95.16, 1);
  m.say(1, bedHint(1));
  m.max(1, 95.16, 1);
  m.say(2, hurt(2, 'Right leg', 2));
  m.max(2, 90.625, 1);
  assert.deepEqual(m.shown(), ['armL 2', 'legR 2']);
});

test('a new body line alone clears nothing while the maximum is low', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.say(1, hurt(1, 'Right leg', 2));
  m.max(2, 90.625);
  m.say(2, item(2, 'Body_ItemPort'));
  assert.deepEqual(m.shown(), ['armL 2', 'legR 2']);
  // lines from long before the reading, as when the log is read from its start, do what they always did
  m.max(30, 90.625);
  m.reader.line(item(2, 'Body_ItemPort'));
  assert.deepEqual(m.shown(), []);
});

test('back to full for a few seconds = treated', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(0, 95.16, 1);
  m.max(5, 0);
  m.max(5, Number.NaN);
  m.max(5, 100);
  assert.deepEqual(m.shown(), ['armL 2'], 'one full reading is not enough');
  assert.equal(m.max(5, 100, 4), true);
  assert.deepEqual(m.shown(), []);
});

test('a full maximum that was never low clears nothing', () => {
  const m = live();
  m.max(0, 100);
  m.say(0, hurt(0, 'Left arm', 3));
  m.max(0, 100, 10);
  assert.deepEqual(m.shown(), ['armL 3']);
});

test('the notification shown later is a second source for the same report', () => {
  const m = live();
  m.say(0, next(0, 'Head', 2));
  m.say(1, hurt(1, 'Left leg', 2));
  m.say(3, next(3, 'Left leg', 2));
  assert.deepEqual(m.shown(), ['head 2', 'legL 2']);
  assert.equal(m.reader.injuries.legL?.at, at(1), 'the first time is kept');
  // whatever else carries the notice counts too, with a tag, without one, and without a time
  m.say(4, `<${at(4)}> [Notice] <UpdateNotificationItem> Notification "Minor Injury Detected - Torso - Tier 3 (Test hint): " [5], Action: StartFade`);
  m.say(4, `<${at(4)}> "Severe Injury Detected - Right arm - Tier 1 (Test hint): " [6]`);
  m.say(4, `"Moderate Injury Detected - Right leg - Tier 2 (Test hint): " [7]`);
  assert.deepEqual(m.shown(), ['head 2', 'legL 2', 'torso 3', 'armR 1', 'legR 2']);
});

test('a repeat of the notice right after a death brings nothing back', () => {
  const died = `<${at(1)}> [Notice] <[ActorState] Dead> [ACTOR STATE] Actor 'Test_Pilot' [1] ejected from zone`;
  const again = (min: number) => `<${at(min)}> [Notice] <UpdateNotificationItem> Notification "Moderate Injury Detected - Head - Tier 2 (Test hint): " [4], Action: Remove`;
  assert.deepEqual(tiers([...start, hurt(1, 'Head', 2), died, again(1)]), {});
});

test('a fall of the maximum with no report is noted once', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(0, 95.1613, 1);
  m.max(1, 95.1613);
  m.max(1, 90.625, 5);
  assert.equal(m.reader.unexplained(), null, 'the report may still come');
  m.to(2);
  assert.equal(m.reader.unexplained(), 'Health maximum fell from 95.2 to 90.6 with no injury report read (1 known)');
  assert.equal(m.reader.unexplained(), null);
});

test('a step up short of full keeps everything and is noted, unless the bed line names the part', () => {
  const m = live();
  m.say(0, login(0, 1));
  m.say(0, hurt(0, 'Left arm', 3));
  m.say(0, hurt(0, 'Left leg', 3));
  m.max(1, 90.625);
  m.max(1, 95.16, 5);
  m.to(2);
  assert.equal(m.reader.unexplained(), 'Health maximum rose from 90.6 to 95.2 without reaching full: which part was treated is not known, all kept (2 known)');
  assert.deepEqual(m.shown(), ['armL 3', 'legL 3']);
  m.max(3, 90.625);
  m.max(3, 95.16, 5);
  m.say(3, bed(3, 'Test_Pilot', true));
  m.to(4);
  assert.equal(m.reader.unexplained(), null);
  assert.deepEqual(m.shown(), ['armL 3'], 'the line names the left leg');
});

test('a fall with its report, before or after, is not noted', () => {
  const m = live();
  m.max(0, 100);
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(0, 95, 2);
  m.max(1, 95);
  m.max(1, 90, 1);
  m.say(1, hurt(1, 'Right leg', 2));
  m.to(3);
  assert.equal(m.reader.unexplained(), null);
});

/** The log read again from its start, 20 or 70 minutes later: the arm, the bed, then the leg, and telemetry says hurt. */
function readAgain(armAge: number) {
  const m = live();
  m.to(armAge);
  m.reader.line(hurt(0, 'Left arm', 2));
  m.reader.line(bedHint(0));
  m.reader.line(hurt(armAge - 1, 'Right leg', 2));
  m.max(armAge, 90.625);
  return m;
}

test('a bed hint read from earlier in the log: what came before it follows the hour, not the maximum', () => {
  assert.deepEqual(readAgain(20).shown(), ['armL 2', 'legR 2']);
  assert.deepEqual(readAgain(70).shown(), ['legR 2']);
});

test('a new report of the part takes the doubt away', () => {
  const m = readAgain(20);
  m.say(21, hurt(21, 'Left arm', 2));
  m.max(90, 90.625);
  assert.deepEqual(m.shown(), ['armL 2', 'legR 2']);
});

test('without telemetry the bed hint leaves the arm until its hour is over', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.say(1, bedHint(1));
  m.to(59);
  assert.deepEqual(m.shown(), ['armL 2']);
  m.to(60);
  assert.deepEqual(m.shown(), []);
});

test('a bed hint while the maximum is low changes nothing', () => {
  const m = live();
  m.say(0, hurt(0, 'Left arm', 2));
  m.max(1, 95.16);
  m.say(1, bedHint(1));
  m.max(90, 95.16);
  assert.deepEqual(m.shown(), ['armL 2']);
});
