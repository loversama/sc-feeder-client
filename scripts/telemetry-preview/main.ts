/**
 * ?scene=flight|quantum|foot|damaged|dead|nogame|…  &view=pilot|crew|…  &play=20 (frames a second)
 * Body cams (view=cams): &cams=ready|empty|signed-out|disabled|no-orgs|offline &n=1|4|10 &dead=1 &downed=1
 *   &camlive=live|stall|ended|connecting
 * Org / Party (view=org|party): &roster=ready|empty|signed-out|no-orgs|no-access|no-party|offline|server-error|stale|one-down
 *   &orgs=1..3 &n=1..20 people &org=WINGS one org picked &nokey=1 the server does not say who shares a ship
 *   The real TelemetryRoster runs here against made-up answers.
 *   &tap=<css selector[|selector...]> clicks after the start, one after the other, e.g. to open a party member; &gone: they stop sharing a second later
 *   &bodies=fm a party of you and one other: your figure's body, then theirs (their app sends it). `&bodies=f-`: theirs sends none
 *   &vit=hr:110,o2:12,water:8,food:30,hp:20,temp:41  &vit=dead  &vit=hr:0 (no reading); window.__vitals changes them live
 * (made-up players; the pictures are drawn here, never real ones)
 */
import itemNames from '../../shared/data/item-names.json';
import { itemName, type ItemNames } from '../../shared/item-names';
import { kitFromGear, type LiveGear } from '../../shared/telemetry/live-gear';
import { gearSet, wantedClasses } from '../../shared/telemetry/gear-set';
import { createApp, h } from 'vue';
import './preview.css';
import type { VoidlogTelemetryApi } from '../../src/types/telemetry-page';
import { PageCrew } from '../../electron/modules/telemetry/page-crew';
import { TelemetryRoster } from '../../electron/modules/telemetry/page-roster';
import { startScene } from './scenes';
import { SETS, SHIP_GUNS, type Member } from './people';

const q = new URLSearchParams(location.search);
// &keep=1: what was chosen stays over a reload
if (!new URLSearchParams(location.search).has('keep')) localStorage.clear();
// landing scenes (&class=AEGS_Gladius): the ship has stood before, so its standing height is known; &new: it has not
if (!q.has('new')) localStorage.setItem('telemetry.standing', JSON.stringify({ [q.get('class') ?? 'RSI_Constellation_Andromeda']: 8.36 }));
if (q.get('view')) localStorage.setItem('telemetry.view', q.get('view')!);
// &gear=down|up with &play: the gear as set, also changeable as window.__gear
if (q.get('gear')) (window as any).__gear = q.get('gear');
const { feed } = startScene(q.get('scene') ?? 'flight', { play: Number(q.get('play')) || undefined });
let onFrame: Parameters<VoidlogTelemetryApi['onFrame']>[0] = () => {};
let onCams: (w: any) => void = () => {};
// ---- own vitals (made-up), for the Vitals panel ----
const vitals: Record<string, number> | null = q.get('vit') ? Object.fromEntries(q.get('vit')!.split(',').map((p) => [p.split(':')[0], Number(p.split(':')[1] ?? 1)])) : null;
(window as any).__vitals = vitals;
const diedAt = new Date().toISOString();
const withVitals = <T extends { snapshot?: any; events?: any[] } | null>(f: T): T => {
  const v = (window as any).__vitals as Record<string, number> | null;
  if (!v || !f) return f;
  const gauge = (n: number | undefined) => ({ current: n ?? 100, max: 100 });
  const snapshot = { ...f.snapshot, actor: { ...f.snapshot?.actor, vitals: { health: gauge(v.dead ? 0 : v.hp), oxygen: gauge(v.o2), thirst: gauge(v.water), hunger: gauge(v.food), heart_rate: v.hr ?? 60, body_temperature: { current: v.temp ?? 36.5 }, gravity: 1, pressure: 1 } }, vehicle: undefined, weapons: undefined };
  // stamped fresh: the preview does not stream, and an old frame reads as a lost signal
  return { ...f, lastFrameAt: Date.now(), snapshot, ...(v.dead ? { events: [{ id: 'dead', type: 'player_dead', at: diedAt, severity: 'alert', summary: 'Died' }] } : {}) };
};
// a landing scene counts as fresh and is sent again every second, as the app does, unless &quiet asks for a silent game
const fresh = <T,>(f: T): T => (q.get('scene')?.startsWith('land-') && f && !q.has('quiet') ? { ...f, at: Date.now(), lastFrameAt: Date.now() } : f);
const previewName = (c: string) => itemName(c, itemNames as ItemNames);
// &long: weapons with the longest names there are, to see that they fit
const longNames = <T extends { slots: Record<string, any> }>(kit: T): T => {
  if (q.has('long')) for (const [slot, name] of [['primary1', 'Demeco "Red Alert" LMG'], ['primary2', 'MaxLift AA Support Tractor Beam'], ['sidearm', 'ParaMed Medical Device']]) if (kit.slots[slot]) kit.slots[slot].name = name;
  return kit;
};
const PREVIEW_GEAR: LiveGear = {
  slots: {
    helmet: 'cds_combat_medium_helmet_01_02_01', core: 'cds_combat_medium_core_01_02_01', arms: 'ccc_medium_armor_arms_01_01_shrike', legs: 'ccc_medium_armor_legs_01_01_shrike',
    undersuit: 'cds_undersuit_01_02_02', backpack: 'cds_combat_medium_backpack_02_01_01', primary1: 'behr_rifle_ballistic_01', sidearm: 'klwe_pistol_energy_01',
  },
};
// &mix: armour of all three weights, for the weight tags (the undersuit has none)
if (q.has('mix')) Object.assign(PREVIEW_GEAR.slots, { helmet: 'basl_combat_heavy_helmet_01_01_01', core: 'cds_combat_medium_core_01_02_01', arms: 'kap_combat_light_arms_01_01_01', legs: 'basl_combat_heavy_legs_01_01_01', backpack: 'cds_combat_light_backpack_01_01_01' });
// &lastship: a ship you left, on the On foot page (with &kit); &mate: a friend is still in it and shares it
const LEFT = { class_name: 'RSI_Constellation_Andromeda', name: 'Constellation', health: 0.82, shields: { level: 0.6, faces: [1, 0.7, 0.15, 0.55] }, flight: { state: { is_landed: true }, instruments: {} } };
const withLast = <T extends { local?: any } | null>(f: T): T =>
  f && q.has('lastship') ? { ...f, local: { ...f.local, lastShip: { vehicle: LEFT, place: 'New Babbage', leftAt: Date.now() - 3 * 60_000, destroyedAt: null } } } : f;
const MATE = {
  vehicle: { ...LEFT, health: 0.64, flight: { state: { is_landed: false }, instruments: { speed: 214, hydrogen_fuel: 0.71, quantum_fuel: 0.4 } }, annunciators: { shld: 'ANNUNCIATOR_STATE_MAJOR_ON', hit: 'ANNUNCIATOR_STATE_MINOR_ON' } },
  crew: [{ name: 'Test_Ava', seat: 'Pilot seat', role: 'Pilot' }, { name: 'Test_Cy', seat: '', role: 'Turret' }],
  person: { userId: 'Test_Ava', username: 'Test_Ava', org: 'TESTORG', ship: '', receivedAt: new Date().toISOString() },
};
const people = q.get('people') ? [{ userId: 'Test_Ava', username: 'Test_Ava', org: 'TESTORG', ship: 'Cutlass Black', receivedAt: new Date().toISOString() }] : [];
// ---- body cams (made-up) ----
const shot = (label: string, hue: number) => {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 180;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 320, 180);
  grd.addColorStop(0, `hsl(${hue} 45% 22%)`);
  grd.addColorStop(1, `hsl(${hue + 40} 40% 8%)`);
  g.fillStyle = grd;
  g.fillRect(0, 0, 320, 180);
  // a made-up cockpit-ish scene: horizon, a frame and a few lights (no text: the card burns in its own)
  g.fillStyle = 'rgba(255,255,255,.08)';
  g.fillRect(0, 110 + (label.length % 5) * 4, 320, 70);
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, 180); g.lineTo(70, 95); g.lineTo(250, 95); g.lineTo(320, 180);
  g.stroke();
  g.fillStyle = 'rgba(255,220,160,.8)';
  for (let i = 0; i < 4; i++) g.fillRect(120 + i * 22, 140, 8, 4);
  return c.toDataURL('image/jpeg', 0.7);
};
const camMode = q.get('cams') ?? 'ready';
const at = Date.now();
// ?n=1|4|10 cams (default 4); ?dead=1 / ?downed=1 put Test_Bo / Test_Cy in that state; Test_Dee shares no vitals
const camN = Number(q.get('n')) || 4;
const NAMES = ['Test_Ava', 'Test_Bo', 'Test_Cy', 'Test_Dee', 'Test_Eli', 'Test_Fen', 'Test_Gus', 'Test_Hal', 'Test_Ivy', 'Test_Jo', 'Test_Kit', 'Test_Lux'];
const SHIPS = ['Cutlass Black', '', 'Gladius', 'Prospector', 'Arrow', '', 'Vulture', 'C2 Hercules', '', 'Cutlass Black', 'Avenger Titan', ''];
const vit = (i: number) => {
  if (i === 3) return null;
  const condition = q.get('dead') && i === 1 ? 'dead' : q.get('downed') && i === 2 ? 'downed' : 'ok';
  return {
    condition, conditionAt: null, health: condition === 'dead' ? 0 : condition === 'downed' ? 14 : 100 - i * 7, oxygen: 100 - i * 3,
    heartRate: condition === 'dead' ? null : condition === 'downed' ? 148 : 68 + i * 6, status: SHIPS[i] ? 'In ship' : 'On foot', ship: SHIPS[i], role: SHIPS[i] ? (i % 2 ? 'Turret' : 'Pilot') : '', signal: 'ok',
  } as any;
};
const camPeople =
  camMode === 'ready'
    ? Array.from({ length: camN }, (_, i) => ({
        userId: `c${i + 1}`, org: i % 3 ? 'WINGS' : 'TESTORG', username: NAMES[i % NAMES.length], ship: SHIPS[i % SHIPS.length], ageMs: 3000 + i * 4000, listedAt: at,
        image: i === 3 && camN === 4 ? null : shot(`TEST CAM ${i + 1}`, (i * 47) % 360), canLive: i !== 1, vitals: vit(i),
      }))
    : [];
// the crew's cams: the pilot's shares a picture, the gunner's has none
if (q.get('aboard')) camPeople.push(...['Test_Ava', 'Test_Cy', 'Test_Dee'].map((n, i) => ({ userId: n, org: 'TESTORG', username: n, ship: '', ageMs: 3000, listedAt: at, image: i === 1 ? null : shot('CREW', 210 + i * 40), canLive: !i, vitals: null })));
const camWall = { status: (camMode === 'empty' ? 'ready' : camMode) as any, people: camPeople, self: { sharing: true, live: q.get('selflive') === '1', viewers: 2, stoppedOnWebsite: false }, stale: false };
const camLiveMode = q.get('camlive');
let sendLive: (l: any) => void = () => {};
let liveTimer: ReturnType<typeof setInterval> | null = null;
const startLive = (userId: string) => {
  if (liveTimer) clearInterval(liveTimer);
  if (camLiveMode === 'connecting') return sendLive({ userId, status: 'connecting', image: null, lastFrameAt: null, message: '' });
  if (camLiveMode === 'ended') return sendLive({ userId, status: 'ended', image: null, lastFrameAt: null, message: 'They stopped sharing.' });
  let n = 0;
  const push = () => sendLive({ userId, status: 'live', image: shot(`LIVE ${++n}`, 260), lastFrameAt: camLiveMode === 'stall' ? Date.now() - 10_000 : Date.now(), message: '' });
  push();
  if (camLiveMode !== 'stall') liveTimer = setInterval(push, 500);
};
// ---- org / party (made-up) ----
const rosterMode = q.get('roster') ?? 'ready';
if (q.get('org')) localStorage.setItem('telemetry.orgShown', q.get('org')!);
// ?scroll=600: the list opens that far down, for pictures of what stands below
if (q.get('scroll')) for (const k of ['org', 'party']) sessionStorage.setItem(`telemetry.overview.scroll.${k}`, q.get('scroll')!);
const ORGS = [{ tag: 'TESTORG', name: 'Test Organization' }, { tag: 'WINGS', name: 'Made-up Wings' }, { tag: 'HAULERS', name: 'Invented Haulers' }].slice(0, Number(q.get('orgs')) || 2);
type Who = Member;
// &set=p5: a named party or org of ./people.ts, on the Org and Party tabs
// &bodies=fm: you (first letter) and one other (second letter, '-': their app says none)
const bodies = q.get('bodies');
if (bodies) localStorage.setItem('telemetry.body', bodies[0]);
const PAIR: Who[] | undefined = bodies
  ? [
      { name: 'Me_Test', hp: 100, o2: 100, orgs: [0], gear: { ...PREVIEW_GEAR, body: bodies[0] as 'm' | 'f' } },
      { name: 'Test_Bo', hp: 92, o2: 98, orgs: [0], gear: { ...PREVIEW_GEAR, ...(bodies[1] === '-' ? {} : { body: bodies[1] as 'm' | 'f' }) } },
    ]
  : undefined;
const made = PAIR ?? SETS[q.get('set') ?? ''];
const CREW: Who[] = [
  { name: 'Test_Ava', seat: 'RSI_Constellation_GS_Pilot_SCItem_SeatDashboard', ship: 'RSI_Constellation_Andromeda', key: 'a', role: 'PILOT', hp: 100, o2: 98, hull: 0.82, faces: [1, 0.7, 0.15, 0.55], orgs: [0, 1] },
  { name: 'Test_Bo', hp: null, o2: 61, state: 'downed', orgs: [0] },
  { name: 'Test_Cy', seat: 'RSI_Constellation_GS_SCItem_Turret_Upper', ship: 'RSI_Constellation_Andromeda', key: 'a', role: 'TURRET', hp: 46, o2: 90, hull: 0.82, faces: [1, 0.7, 0.15, 0.55], orgs: [1] },
  { name: 'Test_Dee', hp: 88, o2: 84, late: 15_000, orgs: [1] },
  { name: 'Test_Eli', ship: 'AEGS_Gladius', key: 'b', role: 'PILOT', hp: 21, o2: 77, hull: 0.19, faces: [0], orgs: [0] },
  { name: 'Test_Fen', hp: 0, o2: 0, state: 'dead', orgs: [2] },
  { name: 'Test_Gus', ship: 'RSI_Constellation_Andromeda', key: 'a', role: 'COPILOT', hp: null, o2: 12, state: 'downed', hull: 0.82, faces: [1, 0.7, 0.15, 0.55], orgs: [0, 1, 2] },
  { name: 'Test_Hal_With_A_Very_Long_Name', ship: 'MISC_Prospector', key: 'c', role: 'PILOT', hp: 93, o2: 99, hull: 1, faces: [0.9], late: 40_000, orgs: [0, 1, 2] },
  ...['Ivy', 'Jo', 'Kit', 'Lux', 'Moe', 'Nia', 'Oz', 'Pip', 'Quin', 'Rae', 'Sol', 'Tam'].map((n, i): Who => (i % 3 ? { name: `Test_${n}`, hp: 100 - i * 6, o2: 100 - i * 3, orgs: [i % 3] } : { name: `Test_${n}`, ship: ['DRAK_Cutlass_Black', 'ANVL_Carrack', 'CRUS_Starlifter_C2', 'MISC_Freelancer'][i / 3], key: `k${i}`, role: 'PILOT', hp: 97 - i, o2: 96, hull: 0.9 - i * 0.05, faces: [0.9, 0.8, 0.6, 0.3], orgs: [0] })),
].slice(0, Number(q.get('n')) || 8);
// ?aboard=1&mates=8: you and seven others in your ship, nobody else
if (q.get('mates')) {
  const SEATS = ['Pilot_SCItem_SeatDashboard', 'Copilot_Right_SCItem_SeatDashboard', 'SCItem_Turret_Upper', 'SCItem_Turret_Lower'];
  CREW.splice(0, CREW.length, ...['Ava', 'Cy', 'Gus', 'Bo', 'Dee', 'Eli', 'Fen', 'Hal_With_A_Very_Long_Name'].slice(0, Number(q.get('mates')) - 1).map((n, i): Who => ({
    name: `Test_${n}`, ship: 'RSI_Constellation_Andromeda', key: 'a', role: i ? 'TURRET' : 'PILOT', seat: SEATS[i] ? `RSI_Constellation_GS_${SEATS[i]}` : undefined,
    hp: [100, 46, 0, 88, 97, 21, 100][i], o2: [98, 90, 12, 84, 99, 77, 100][i], ...(i === 2 ? { state: 'downed' as const } : {}), hull: 0.82, faces: [1, 0.7, 0.15, 0.55], orgs: [0],
  })));
}
const me: Who = { name: 'Me_Test', ...(q.get('aboard') ? { ship: 'RSI_Constellation_Andromeda', key: 'a', role: 'ENGINEER', hp: 100, o2: 100, hull: 0.82, faces: [1, 0.7, 0.15, 0.55] } : { hp: 100, o2: 100 }), orgs: [0, 1, 2] };
// &hurt=1 the usual two, &hurt=legL,legR these parts (tier 2)
function hurtParts(): Record<string, number> {
  const list = q.get('hurt') ?? '1';
  return list === '1' ? { armL: 1, torso: 2 } : Object.fromEntries(list.split(',').map((p) => [p, 2]));
}
// &sheet=cards: one card for every state of the Org and Party tabs (needs &view=org&rich=1)
function cardSheet(): Who[] {
  const guns = PREVIEW_GEAR;
  const hurt: LiveGear = { ...PREVIEW_GEAR, injuries: q.get('hurt') ? hurtParts() : { armL: 2, legR: 1 } };
  const vit = { hp: 100, o2: 98, orgs: [0] };
  const ship = (key: string, cls: string, names: string[], cam: boolean): Who[] =>
    names.map((name, i): Who => ({ ...vit, name, ship: cls, key, role: ['PILOT', 'COPILOT', 'TURRET', 'TURRET', 'ENGINEER', 'TURRET'][i], hp: i === 1 ? 46 : 100 - i, hull: 0.82, faces: [1, 0.7, 0.15, 0.55], cam: cam && !i, ...(key === 's3' && !i ? { job: 'Made-up bounty' } : {}) }));
  return [
    ...ship('s1', 'RSI_Constellation_Andromeda', ['Test_Ava'], true),
    ...ship('s2', 'AEGS_Gladius', ['Test_Bo'], false),
    ...ship('s3', 'DRAK_Cutlass_Black', ['Test_Cy', 'Test_Dee'], true),
    ...ship('s4', 'ANVL_Carrack', ['Test_Eli', 'Test_Fen', 'Test_Gus', 'Test_Hal'], false),
    ...ship('s5', 'CRUS_Starlifter_C2', ['Test_Ivy', 'Test_Jo', 'Test_Kit', 'Test_Lux', 'Test_Moe', 'Test_Nia'], true),
    ...ship('s6', 'MISC_Prospector', ['Test_Pilot_With_A_Very_Long_Name_Indeed', 'Test_Copilot_Also_Very_Long'], false).map((w): Who => ({ ...w, place: 'Klescher Rehabilitation Facility', jump: 'New Babbage Interstellar Spaceport', said: 'Now under the law of a very long made-up jurisdiction' })),
    { ...vit, name: 'Test_Cam_Guns_Ship', cam: true, gear: { ...guns, hand: 'sidearm', slots: { ...guns.slots, primary2: 'behr_rifle_ballistic_01' } }, left: 'Cutlass Black' },
    { ...vit, name: 'Test_Cam_Only', cam: true, silent: true },
    { ...vit, name: 'Test_Figure_Guns', gear: guns },
    { ...vit, name: 'Test_No_Gear' },
    { ...vit, name: 'Test_Injured', hp: 46, gear: hurt },
    { ...vit, name: 'Test_No_Signal', gear: guns, late: 35_000 },
    { ...vit, name: 'Test_Dead', hp: 0, o2: 0, state: 'dead', gear: guns },
    { ...vit, name: 'Test_Contract', gear: guns, left: 'Cutlass Black', job: 'Made-up delivery with a long name to Area18' },
    { ...vit, name: 'Test_Person_With_A_Very_Long_Name_Indeed', gear: guns, left: 'Constellation Andromeda', place: 'Klescher Rehabilitation Facility', said: 'Now under the law of a very long made-up jurisdiction' },
  ];
}
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const everyone = made ?? (q.get('sheet') === 'cards' ? cardSheet().filter((w) => !q.get('only') || w.name === q.get('only')) : [me, ...CREW]);
const board = (i: number) => {
  // i < 0: the party's
  const here = rosterMode === 'empty' ? [] : everyone.filter((w) => (i < 0 ? !w.noParty : w.orgs!.some((o) => o % ORGS.length === i)));
  return {
    players: here.map((w) => ({
      userId: w.name, username: w.name, clientId: '', // three guns, the pistol drawn; one gun without a model; armour only
      ...(w.name === 'Me_Test' && !bodies ? { gear: { ...PREVIEW_GEAR, hand: 'sidearm', slots: { ...PREVIEW_GEAR.slots, primary2: 'behr_rifle_ballistic_01' } } } : {}),
      ...(w.name === 'Test_Bo' && !bodies ? { gear: { ...PREVIEW_GEAR, injuries: q.get('hurt') ? hurtParts() : { armL: 2, legR: 1 }, slots: { ...PREVIEW_GEAR.slots, primary1: 'made_up_rifle_01', sidearm: undefined } } } : {}),
      ...(w.name === 'Test_Fen' && !q.get('sheet') ? { gear: { slots: { ...PREVIEW_GEAR.slots, primary1: undefined, sidearm: undefined } } } : {}), ...(w.name === 'Test_Dee' || w.name === 'Me_Test' ? { lastShip: { shipKey: w.name === 'Test_Dee' ? 'a' : 'gone', name: 'Cutlass Black', className: 'DRAK_Cutlass_Black', hull: 64, shields: 48, faces: [0.5, 0.5, 0.4, 0.5], leftAt: ago(240_000) } } : {}), capturedAt: ago(w.late ?? 0), receivedAt: ago(w.late ?? 0), ...(w.gear ? { gear: w.gear } : {}), ...(w.job ? { contract: { name: w.job, objective: 'Made-up objective' } } : {}), ...(w.left ? { lastShip: { shipKey: 'gone', name: w.left, className: 'DRAK_Cutlass_Black', hull: 64, shields: 48, faces: [0.5, 0.5, 0.4, 0.5], leftAt: ago(240_000) } } : {}), ...(w.key && !q.get('nokey') ? { shipKey: w.key } : {}),
      // ?little=1: one shares only the camera, and one ship has no shields
      snapshot: w.silent || (q.get('little') && w.name === 'Test_Ivy') ? {} : {
        actor: { vitals: { health: { max: 100, ...(w.hp === null ? {} : { current: w.hp }) }, oxygen: { max: 100, current: w.o2 }, heart_rate: w.bpm ?? 78, ...(w.water === null ? {} : { thirst: { max: 100, current: w.water ?? 71 } }), ...(w.food === null ? {} : { hunger: { max: 100, current: w.food ?? 64 } }) }, state: { seat_name: w.seat ? `${w.seat}_700000000001` : undefined, crew_role: w.role ? `ACTOR_CREW_ROLE_${w.role}` : undefined, locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } },
        ...(w.vehicle ? { vehicle: w.vehicle, weapons: SHIP_GUNS } : w.ship ? { vehicle: { state: { class_name: w.ship, name: w.ship, health: w.hull, ...(q.get('little') && w.name === 'Test_Eli' ? {} : { shields: { level: w.faces!.reduce((a, b) => a + b, 0) / w.faces!.length, faces: w.faces } }), master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, flight: { state: {}, instruments: { speed: 214, heading: 72, altitude: 5184 } } } } } : {}),
      },
    })),
    timeline: [...here.flatMap((w) => (w.events ?? []).map((summary, i) => ({ id: `${w.name}-${i}`, type: 'note', at: ago(24_000 + i * 90_000), severity: made ? (/^(Health|No air)/.test(summary) ? 'warn' : 'info') : i ? 'info' : 'alert', summary, userId: w.name }))), ...here.filter((w) => w.said).map((w) => ({ id: `said-${w.name}`, type: 'note', at: ago(30_000), summary: w.said!, userId: w.name })), ...here.filter((w) => w.state).map((w) => ({ id: w.name, type: w.state === 'dead' ? 'player_dead' : 'player_downed', at: ago(20_000), summary: w.state === 'dead' ? 'Died' : 'Downed', userId: w.name }))],
  };
};
// &pids=1: a party has its own ids, like the server's
const pid = (name: string) => (q.has('pids') ? `pid-${name}` : name);
const partyBody = () => {
  const who = rosterMode === 'empty' ? [me] : [...everyone.filter((w) => !w.noParty), ...(q.get('n') || made ? [] : [{ name: 'Test_Away' } as Who])];
  return {
    selfId: me.name, party: { id: 'p', name: 'Test party', source: 'game' },
    roster: {
      members: who.map((w) => ({ userId: pid(w.name), name: w.name, status: w.name === 'Test_Away' ? 'offline' : w.state ?? (w.ship ? 'ship' : 'foot'), health: w.hp ?? null, o2: w.o2 ?? null, shipKey: w.state === 'dead' ? null : w.key ?? null, crewRole: w.role })),
      ships: [...new Map(who.filter((w) => w.key).map((w) => [w.key, { key: w.key, className: w.ship, name: w.ship, hull: w.hull! * 100, shields: (w.faces!.reduce((a, b) => a + b, 0) / w.faces!.length) * 100, faces: w.faces!.map((f) => f * 100) }])).values()],
    },
  };
};
let asked = 0;
const rosterDeps: ConstructorParameters<typeof TelemetryRoster>[0] = {
  isSignedIn: () => rosterMode !== 'signed-out',
  selfId: () => me.name,
  setTimer: (fn) => setTimeout(fn, rosterMode === 'stale' ? 200 : 5000),
  get: async (path) => {
    await new Promise((r) => setTimeout(r, 20));
    if (path === '/overlay/my-orgs') return { status: 200, body: { orgs: rosterMode === 'no-orgs' ? [] : ORGS } };
    if (rosterMode === 'offline' || (rosterMode === 'stale' && asked++ >= ORGS.length)) return null;
    if (rosterMode === 'server-error') return { status: 503, body: null };
    if (path === '/overlay/party/me') return { status: 200, body: rosterMode === 'no-party' ? { party: null } : partyBody() };
    if (rosterMode === 'no-access') return { status: 403, body: null };
    const i = ORGS.findIndex((o) => path.endsWith(`/${o.tag}`));
    return rosterMode === 'one-down' && i === 1 ? { status: 503, body: null } : { status: 200, body: board(i) };
  },
};
const roster = new TelemetryRoster(rosterDeps);
// ?aboard=1: the made-up people in ship 'a' share it with you
const crewSource = new PageCrew({ isSignedIn: rosterDeps.isSignedIn, selfId: rosterDeps.selfId, get: rosterDeps.get });
let onCrew: (c: any) => void = () => {};
let onRoster: (r: any) => void = () => {};
(window as any).__camCalls = [] as string[];

// after changing window.__vitals: send the page a frame now
(window as any).__push = () => onFrame(withVitals(structuredClone(feed.snapshot())));
// &rear=1: the rear shield falls a moment after the start, as in a fight
// &calm=1: every lamp nominal, every face up
if (q.has('rear') || q.has('calm')) {
  const send = (rear: number) => {
    const f: any = structuredClone(feed.snapshot());
    const s = f.snapshot.vehicle.state;
    const ok = 'ANNUNCIATOR_STATE_NOMINAL';
    s.shields = { level: rear ? 1 : 0.6, faces: [1, 0.9, rear, 0.8] };
    s.annunciators = Object.fromEntries(['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].map((k) => [k, !rear && (k === 'shld' || k === 'hit') ? 'ANNUNCIATOR_STATE_MAJOR_ON' : ok]));
    onFrame(f);
  };
  setTimeout(() => send(1), 500);
  if (q.has('rear')) setTimeout(() => send(0), 1100);
}
// the damaged scene starts with its rear side up and lets it fall, so the page knows it was shot down
if (q.get('scene') === 'damaged' && !q.has('rear') && !q.has('calm')) {
  const f: any = structuredClone(feed.snapshot());
  f.snapshot.vehicle.state.shields.faces[2] = 0.35;
  setTimeout(() => onFrame(f), 400);
  setTimeout(() => onFrame(structuredClone(feed.snapshot())), 1000);
}
let onMate: (s: any) => void = () => {};
// &watch=1: the page opens on another player in the middle of a jump (&jump=unknown: to a place nobody named)
const FRIEND = { userId: 'Test_Ava', username: 'Test_Ava', org: 'TESTORG', ship: 'Constellation Andromeda', receivedAt: new Date().toISOString() };
function friendJumps() {
  const start = Date.now();
  const send = () => {
    const at = new Date().toISOString();
    const gone = (Date.now() - start) / 1000;
    const snapshot = { vehicle: { state: { ...LEFT, health: 1, master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' }, shields: { level: 0, faces: [0, 0, 0, 0] }, power: { shield_generators: true }, ...(q.has('wpnlit') ? { annunciators: { wpn: 'ANNUNCIATOR_STATE_MINOR_ON' } } : {}), flight: { state: {}, instruments: { speed: 0, heading: 197, hydrogen_fuel: 0.71, quantum_fuel: 0.4 } } } } };
    // &end=interrupted|arrived: the jump has just ended
    const end = q.get('end') as 'interrupted' | 'arrived' | null;
    const trip = { stage: end ?? ('travelling' as const), origin: { id: 'Baijini Point', name: 'Baijini Point' }, target: q.get('jump') === 'unknown' ? null : { id: 'Hurston', name: 'Hurston' }, near: true as const, charge: 1, progress: 0.29 + gone / 800, eta: 224 - gone, distance: 4.26e10 - gone * 2.1e8, speed: 2.1e8, joined: false, since: 0 };
    onPerson({ ok: true, person: FRIEND, live: { userId: 'Test_Ava', clientId: '', capturedAt: at, receivedAt: at, snapshot }, events: [], trip, ...(q.has('mix') ? { kit: kitFromGear(PREVIEW_GEAR, previewName) } : {}) });
  };
  setTimeout(send, 50);
  setInterval(send, 1000);
}
let onPerson: Parameters<VoidlogTelemetryApi['onPerson']>[0] = () => {};
// ---- the body cam wall (made-up): the same bridge as the app, answered here ----
// ?n=1|2|4 people, ?room=party|org, ?wall=no-party|offline|signed-out
let tellWall: (event: string, data: unknown) => void = () => {};
const wallMode = q.get('wall') ?? 'ready';
const WALL = NAMES.slice(0, camN).map((name, i) => ({ userId: `c${i + 1}`, username: name, shipKey: i < 2 && camN > 2 ? 'a' : null }));
/** The named set, as the wall's own boards say it. */
const madeBoard = (i = 0) => {
  const b = board(i);
  // a party's board says where its members are, and the jump they are on
  const at = new Date().toISOString();
  // &noplace=1: nobody's place is known. &moving=1: the ships' speed changes from one message to the next
  // (copies: the made-up vehicles are the same objects every time)
  if (q.has('moving')) b.players = b.players.map((p: any) => { const c = structuredClone(p); const i = c.snapshot.vehicle?.state.flight.instruments; if (i?.speed) i.speed = Math.round(i.speed * (0.75 + 0.25 * Math.sin(Date.now() / 7000))); return c; });
  const where = (w: Member) => ({ source: 'telemetry', seenAt: at, ...(q.has('noplace') ? {} : { place: { id: w.place ?? 'Daymar', name: w.place ?? 'Daymar' } }), ...(w.jump ? { trip: { id: w.name, phase: 'travelling', to: { id: w.jump, name: w.jump }, startedAt: new Date(Date.now() - 140_000).toISOString(), updatedAt: at, etaSeconds: 80, remainingM: 1.68e10 } } : {}) });
  return { generatedAt: at, ...b, players: b.players.map((p) => ({ ...p, position: where(made!.find((w) => w.name === p.userId)!) })) };
};
const wallBoard = () => {
  const iso = new Date().toISOString();
  const frame: any = feed.snapshot();
  const onFoot = { actor: frame?.snapshot?.actor };
  return { generatedAt: iso, players: WALL.map((p, i) => ({ ...p, clientId: '', snapshot: p.shipKey || i === 0 ? frame?.snapshot : onFoot, capturedAt: iso, receivedAt: iso })), timeline: [] };
};
const jpegBytes = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
let partyOff = wallMode === 'no-party';
const wallFake = {
  open: async () => ({ connected: true, selfId: q.get('rich') ? me.name : 'me' }),
  close: () => {},
  get: async (path: string) => {
    (window as any).__camCalls.push(`get:${path}`);
    if (wallMode === 'offline') return null;
    if (wallMode === 'signed-out') return { status: 401, body: null };
    if (path.startsWith('/starmap/people') && q.get('rich')) return { status: 200, body: { generatedAt: new Date().toISOString(), people: everyone.map((w) => ({ id: w.name, name: w.name, via: [], position: { seenAt: new Date().toISOString(), ...(q.has('noplace') ? {} : { place: { id: w.place ?? 'Daymar', name: w.place ?? 'Daymar' } }), ...(w.jump ? { trip: { id: w.name, phase: 'travelling', to: { id: w.jump, name: w.jump }, startedAt: new Date(Date.now() - 140_000).toISOString(), updatedAt: new Date().toISOString(), etaSeconds: made ? 80 : 720, ...(made ? { remainingM: 1.68e10 } : {}) } } : {}) } })) } };
    if (path === '/overlay/my-orgs') return { status: 200, body: { orgs: ORGS } };
    if (made && path === '/telemetry/board/party') {
      const b = madeBoard(-1);
      return { status: 200, body: { ...b, players: b.players.map((p: any) => ({ ...p, userId: pid(p.userId) })), timeline: b.timeline.map((e: any) => ({ ...e, userId: e.userId && pid(e.userId) })), ...(q.has('quiet') ? { quiet: [{ userId: 'q1', name: 'Rell Ambrin' }, { userId: 'q2', name: 'Juno Sable' }] } : {}) } };
    }
    if (partyOff && path.startsWith('/telemetry/bodycam/party')) return { status: 404, body: null };
    if (made && path.startsWith('/telemetry/bodycam/')) return { status: 200, body: { frames: (q.has('nocam') ? [] : made.filter((w) => w.cam && (path.endsWith('/party') ? !w.noParty : w.orgs!.some((o) => path.endsWith(`/${ORGS[o % ORGS.length].tag}`))))).map((w) => ({ userId: path.endsWith('/party') ? pid(w.name) : w.name, username: w.name, ageMs: 3000, live: true })) } };
    if (path.startsWith('/telemetry/bodycam/') && q.get('rich') && !path.includes('party')) return { status: 200, body: { frames: (q.get('sheet') ? everyone.filter((w) => w.cam).map((w) => w.name) : ['Test_Ava', 'Test_Dee', 'Test_Ivy']).map((n) => ({ userId: n, username: n, ageMs: 3000, live: true })) } };
    if (path.startsWith('/telemetry/bodycam/')) return { status: 200, body: { frames: WALL.filter((_, i) => i !== 3).map((p) => ({ userId: p.userId, username: p.username, ageMs: 3000, live: true })) } };
    return { status: 404, body: null };
  },
  bytes: async (path: string) => {
    (window as any).__camCalls.push(`bytes:${path}`);
    const at = made?.findIndex((w) => path.endsWith(`/${encodeURIComponent(w.name)}/frame`)) ?? -1;
    const i = at >= 0 ? at + 1 : Number(/c(\d+)\/frame$/.exec(path)?.[1] ?? 1);
    return { status: 200, bytes: jpegBytes(shot(`TEST CAM ${i}`, (i * 47) % 360)) };
  },
  emit: async (event: string, payload: any) => {
    (window as any).__camCalls.push(`emit:${event}`);
    if (event === 'subscribe_telemetry_board') setTimeout(() => tellWall('telemetryBoard', { ok: true, scope: 'org', tag: payload.tag, board: q.get('rich') ? { generatedAt: new Date().toISOString(), ...board(Math.max(0, ORGS.findIndex((o) => o.tag === payload.tag))) } : wallBoard() }), 30);
    if (event === 'subscribe_party_board') {
      if (partyOff) return { ok: false, error: 'no-party' };
      if (made) return { ok: true, selfId: 'me', roster: partyBody().roster };
      return { ok: true, selfId: 'me', roster: { id: 'p', members: WALL.map((p) => ({ userId: p.userId, name: p.username, status: 'foot', health: 90, o2: 100, shipKey: null, heartRate: 77 })), ships: [] } };
    }
    return { ok: true };
  },
  self: async () => camWall.self,
  onEvent: (cb: (event: string, data: unknown) => void) => ((tellWall = cb), () => {}),
};
if (q.get('room') === 'org') localStorage.setItem('telemetry.cams.room', 'org:TESTORG');
// &layout=large|small|table: chosen; &layout=auto: nothing chosen yet
if (q.get('layout') !== 'auto') localStorage.setItem('telemetry.overview.layout', q.get('layout') ?? 'cards');
// for the tests: what was asked for, and a way to send the org's board again, changed
(window as any).__wall = {
  calls: (window as any).__camCalls,
  made: made as Member[] | undefined,
  // the party begins or ends while the page is open
  party: (on: boolean) => ((partyOff = !on), tellWall(on ? 'overlay_party_available' : 'overlay_party', on ? {} : null)),
  push: () => tellWall('telemetryBoard', { ok: true, scope: 'org', tag: q.get('org') ?? 'TESTORG', board: madeBoard() }),
};
// a board is only as fresh as its last message: the made-up org sends its board again, unless a test does it (&still=1)
if (made && !q.has('still')) setInterval(() => (window as any).__wall.push(), 3000);
window.voidlogTelemetry = {
  wall: wallFake,
  // signed in, as the app is wherever these pages show anybody: choices are kept per account
  accountId: async () => 'me',
  cams: (v: boolean) => {
    (window as any).__camCalls.push(`cams:${v}`);
    if (v) setTimeout(() => onCams(camWall as any), 50);
    if (v && camLiveMode) setTimeout(() => startLive('c1'), 80);
  },
  roster: (kind, tag) => (kind ? roster.show(1, kind, tag, (r) => onRoster(structuredClone(r))) : roster.hide(1)),
  crew: (on: boolean) => (on && q.get('aboard') ? crewSource.show(1, (c) => onCrew(structuredClone(c))) : crewSource.hide(1)),
  onCrew: (cb: any) => ((onCrew = cb), () => {}),
  onRoster: (cb: any) => ((onRoster = cb), () => {}),
  onCams: (cb: any) => ((onCams = cb), () => {}),
  onCamLive: (cb: any) => ((sendLive = cb), () => {}),
  camWatch: async (userId: string) => startLive(userId),
  camUnwatch: async () => {
    if (liveTimer) clearInterval(liveTimer);
    sendLive(null);
  },
  get: async () => fresh(withLast(withVitals(structuredClone(feed.snapshot())))),
  subscribe: (v) => feed.subscribe(1, (f) => onFrame(fresh(withLast(withVitals(structuredClone(f))))), v),
  lastShipLive: (on) => on && q.has('mate') && setTimeout(() => onMate(MATE), 50),
  onLastShipLive: (cb) => ((onMate = cb), () => {}),
  unsubscribe: () => feed.unsubscribe(1),
  onFrame: (cb) => {
    onFrame = cb;
    if (q.get('scene')?.startsWith('land-') && !q.has('quiet')) {
      const t0 = Date.now();
      setInterval(() => {
        const f = fresh(withLast(withVitals(structuredClone(feed.snapshot()))));
        // no sink rate: the height itself goes down, 5 m/s
        const ins = f?.snapshot?.vehicle?.state?.flight?.instruments as Record<string, number> | undefined;
        if (ins && q.get('scene') === 'land-nosink') ins.radar_altitude -= Math.min(30, ((Date.now() - t0) / 1000) * 5);
        onFrame(f);
      }, 250);
    }
    return () => {};
  },
  open: async () => true,
  takePending: async () => null,
  onShow: () => () => {},
  live: async () => true,
  onLive: () => () => {},
  people: async () => people,
  watch: async (p) => {
    if (!p) return;
    if (q.has('watch')) return void friendJumps();
    const live = board(0).players.find((x) => x.userId === p.userId) ?? board(1).players.find((x) => x.userId === p.userId);
    const answer = live ? { ok: true, person: p, live: { ...live, clientId: '', ...(q.has('theirship') ? { snapshot: { ...(live as any).snapshot, vehicle: null } } : {}) }, events: [], lastShip: q.has('theirship') ? { shipKey: 'k', name: 'Cutlass Black', className: 'DRAK_Cutlass_Black', hull: 72, shields: 0, faces: [0, 0, 0, 0], leftAt: Date.now() - 14 * 60_000, lost: false, place: null, live: q.get('theirship') === 'live' } : undefined, kit: q.has('hurtonly') ? kitFromGear({ slots: {}, injuries: { armL: 2 } }, previewName) : q.has('nogear') ? undefined : q.has('gear') ? kitFromGear({ ...PREVIEW_GEAR, injuries: { armL: 2 } }, previewName) : kitFromGear((live as { gear?: unknown }).gear, previewName) } : { ok: false, reason: 'not-live', person: p };
    // &place: where they are, as the map knows it
    if (answer.ok && q.has('place')) Object.assign(answer, { place: { id: 'Daymar', name: 'Daymar' } });
    setTimeout(() => onPerson(answer), 50);
    // &trends: a few more readings follow, so that their graphs have something to draw
    if (answer.ok && q.has('trends')) for (let i = 1; i < 6; i++) setTimeout(() => { const at = new Date().toISOString(); onPerson({ ...answer, live: { ...answer.live, capturedAt: at, receivedAt: at } }); }, 50 + i * 700);
    if (q.has('gone')) setTimeout(() => onPerson({ ok: false, reason: 'not-live', person: p }), 1000);
  },
  onPerson: (cb) => ((onPerson = cb), () => {}),
  // ?kit: made-up gear, so that the On foot page takes its own layout
  kit: async () => (q.get('kit') === 'real' ? longNames(kitFromGear({ ...PREVIEW_GEAR, ...(q.has('hurt') ? { injuries: hurtParts() } : {}), ...(q.has('full') ? { slots: { ...PREVIEW_GEAR.slots, primary2: 'behr_rifle_ballistic_01' } } : {}), ...(q.get('hand') ? { hand: q.get('hand') as any } : {}) }, previewName)!) : q.has('kit') ? { slots: Object.fromEntries(['helmet', 'core', 'arms', 'legs'].map((k) => [k, { cls: `made_up_${k}`, name: `Sample ${k}`, lost: false }])), helmetAt: 'head', handFrom: null, lost: false, fullAt: null } : null),
  // &full: two primaries, as for &kit=real
  lastWorn: async () => (q.has('lastworn') ? { at: Date.now() - 3 * 3600_000, kit: kitFromGear(q.has('full') ? { slots: { ...PREVIEW_GEAR.slots, primary2: 'behr_rifle_ballistic_01' } } : PREVIEW_GEAR, previewName)! } : null),
  gear: async (classes: string[]) => {
    const models = q.get('models');
    if (!models) return { items: {}, bodies: {} };
    const r = await fetch(`${models}/api/gear-models?classes=${wantedClasses(classes).join(',')}`);
    return gearSet(new Map(Object.entries((await r.json()).items)) as Parameters<typeof gearSet>[0]);
  },
  gearFile: async (name: string) => new Uint8Array(await (await fetch(`${q.get('models')}/api/gear-models/f/${name}`)).arrayBuffer()),
  popout: async () => true,
  // &popped=1: the page's content is in a window of its own
  popoutState: async () => ({ open: q.has('popped'), onTop: false }),
  setOnTop: async (on) => on,
  onPopoutChanged: () => () => {},
};
// user.cfg set by hand (&scene=cfgoff, then the button): write-protected, &cfg=refused, or &cfg=found
const CFG_FILES = ['LIVE', 'PTU'].map((channel) => ({ channel, active: channel === 'LIVE', path: `C:\\Program Files\\Roberts Space Industries\\StarCitizen\\${channel}\\user.cfg`, exists: channel === 'LIVE' || q.get('cfg') === 'found', readOnly: channel === 'LIVE', enabled: q.get('cfg') === 'found', triggerEnabled: false }));
(window as any).logMonitorApi = {
  invoke: async (ch: string) => {
    if (ch === 'telemetry:cfg-manual') return CFG_FILES;
    if (ch === 'telemetry:enable-user-cfg') return { ok: true, results: CFG_FILES.map((f) => ({ ...f, changed: false, byHand: 'server.game.telemetry.enabled=1', why: q.get('cfg') ?? 'read-only' })) };
    return { ok: true };
  },
};
(window as any).__feed = feed;

// &flat=1: 2D, as on a PC that has not switched 3D on
if (q.has('flat')) (window as any).voidlogLocal3d = { state: async () => ({ on: false }), onState: () => () => {} };
const { default: TelemetryPage } = await import('../../src/telemetry/TelemetryPage.vue');
// &tile=320x170: the Vitals panel alone in a box of that size, as a small widget.
const tile = q.get('tile')?.split('x').map(Number);
if (tile) {
  await import('../../src/telemetry/theme.css');
  // &panel=systems|power|weapons|fuel|ship|flight|lastship|vitals puts another panel in the box instead
  const PANELS = import.meta.glob('../../src/telemetry/widgets/{Vitals,FootVitals,Systems,Power,Weapons,Fuel,Ship,Flight,LastShip}Widget.vue', { eager: true, import: 'default' }) as Record<string, any>;
  const Vitals = PANELS[`../../src/telemetry/widgets/${{ systems: 'Systems', power: 'Power', weapons: 'Weapons', fuel: 'Fuel', ship: 'Ship', flight: 'Flight', lastship: 'LastShip', vitals: 'Vitals' }[q.get('panel') ?? ''] ?? 'FootVitals'}Widget.vue`];
  const { provideTelemetry } = await import('../../src/telemetry/useTelemetry');
  const { ref } = await import('vue');
  createApp({ setup: () => (q.has('watch') ? provideTelemetry(ref(true)).openPerson(FRIEND) : provideTelemetry(ref(true)), () => h('div', { class: 'tl', style: `width:${tile[0]}px;height:${tile[1]}px;margin:8px` }, [h(Vitals)])) }).mount('#app');
} else createApp({ render: () => h('div', { style: 'height:100vh' }, [h(TelemetryPage, { active: true, openPlayer: q.has('watch') ? FRIEND : null })]) }).mount('#app');
// &open=2: the second card of the crew panel is clicked
// waits for the person: on a busy PC the crew may not be drawn yet
if (q.get('open')) {
  const open = (tries: number) => { const el = document.querySelectorAll<HTMLElement>('[data-test=crew-mate]')[Number(q.get('open')) - 1]; if (el) el.click(); else if (tries) setTimeout(open, 100, tries - 1); };
  setTimeout(open, 700, 150);
}
document.documentElement.dataset.ready = '1';
// &turn=N: the figure turned by N presses of the left arrow
if (q.has('turn')) setTimeout(() => { const c = document.querySelector('.figure canvas'); for (let i = 0; i < Number(q.get('turn')); i++) c?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); }, 4000);
void (async () => {
  // each click waits for what it clicks: on a busy PC the page before it may not be drawn yet
  for (const s of q.get('tap')?.split('|') ?? []) {
    await new Promise((r) => setTimeout(r, 800));
    let el = document.querySelector<HTMLElement>(s);
    for (let i = 0; !el && i < 100; i++) {
      await new Promise((r) => setTimeout(r, 100));
      el = document.querySelector<HTMLElement>(s);
    }
    el?.click();
  }
})();
