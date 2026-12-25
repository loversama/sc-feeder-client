/**
 * The overlay's effects on a script, for films (film.cjs): ?scene=nav|hits|foot  &effects=on|calm|off
 * &compact=1  &self=1 shows the telemetry overlay's card of yourself instead of the party panel.
 * &as=both plays the same script through a party section (left) and an org section (right), for the films and
 * test/overlay-parity. ?scene=move: boarding, leaving, telemetry going and coming.
 */
import { createApp, h, ref, shallowRef } from 'vue';
import PartyOverlay from '../../src/components/party-overlay/PartyOverlay.vue';
import SelfCard from '../../src/components/party-overlay/SelfCard.vue';
import type { PartyOverlayState } from '../../src/components/party-overlay/types';
import type { OverlayLive, OwnNow } from '../../shared/overlay/overlay-own';
import type { OverlayMember, OverlayShip } from '../../shared/overlay/overlay-resolve';
import type { Trip } from '../../shared/telemetry/trip';
import { partyView } from '../../shared/overlay/party-view';

const q = new URLSearchParams(location.search);
const scene = q.get('scene') ?? 'nav';
const effects = (q.get('effects') ?? 'on') as 'on' | 'calm' | 'off';
const both = q.get('as') === 'both';

const ships: OverlayShip[] = [
  { key: '1', className: 'DRAK_Cutlass_Black', name: 'DRAK_Cutlass_Black', hull: 100, shields: 90, faces: [90, 90, 90, 90] },
  { key: '2', className: 'ANVL_Arrow', name: 'ANVL_Arrow', hull: 100, shields: 100, faces: [100, 100] },
];
const members: OverlayMember[] = [
  { userId: 'kit', name: 'KitVance', status: 'ship', health: 100, o2: 100, shipKey: '1', crewRole: 'PILOT' },
  { userId: 'ava', name: 'AvaNightjar', status: 'ship', health: 100, o2: 100, shipKey: '2', crewRole: 'PILOT' },
  { userId: 'bo', name: 'Bo_Kestrel', status: 'foot', health: 100, o2: 100, shipKey: null },
];
const own: OwnNow = { mode: 'scm', shieldPower: true, trip: null, spool: 0, calibration: 0, ship: { className: ships[0].className, hull: 100, shields: 90, faces: [90, 90, 90, 90] }, status: 'ship', health: 100, o2: 100 };
if (scene === 'foot') Object.assign(members[0], { status: 'foot', shipKey: null }), Object.assign(own, { ship: null, status: 'foot' });
let trips: OverlayLive['trips'] = {};

const state = shallowRef<PartyOverlayState>(null as never);
const asParty = shallowRef<PartyOverlayState>(null as never);
const asOrg = shallowRef<PartyOverlayState>(null as never);
const live = shallowRef<OverlayLive | null>(null);
const self = ref<OwnNow>(own);
function push() {
  if (own.ship) Object.assign(own.ship, { hull: ships[0].hull, shields: ships[0].shields, faces: [...ships[0].faces] });
  const roster = { scope: 'party' as const, id: 'p', generatedAt: '', ships: ships.map((s) => ({ ...s, faces: [...s.faces] })), members: members.map((m) => ({ ...m })) };
  state.value = { status: 'live', effects, compact: q.get('compact') === '1', source: { scope: 'party', id: 'p', label: 'Night flight' }, roster, layout: null, selfId: 'kit', sections: [{ source: { scope: 'party', id: 'p', label: 'Night flight' }, roster, layout: null, selfId: 'kit' }] };
  if (both) {
    // as the app gets them: the party's room lists everybody, an org's only those online
    const server = { source: { scope: 'party' as const, id: 'p', label: 'Party' }, roster, layout: null, selfId: 'kit' };
    const org = { source: { scope: 'org' as const, id: 'VOID', label: '[VOID]' }, roster: { ...roster, scope: 'org' as const, id: 'VOID', members: roster.members.filter((m) => m.status !== 'offline') }, layout: null, selfId: 'kit' };
    const base = { status: 'live', effects, compact: q.get('compact') === '1', source: null, roster: null, layout: null };
    asParty.value = { ...base, orgOn: false, sections: [], partySection: server, view: partyView(server, null, [], Date.now()) };
    asOrg.value = { ...base, sections: [org] };
  }
  self.value = { ...own, ship: own.ship ? { ...own.ship } : null };
  live.value = { own: self.value, trips: { ...trips } };
}

const T = (stage: Trip['stage'], over: Partial<Trip> = {}): Trip => ({ stage, origin: null, target: { id: 'a', name: 'Port Tressler' }, charge: 0, progress: null, eta: null, distance: null, speed: null, joined: false, since: 0, ...over });
/** Ava's shared jump, as either room would give it. */
const shared = (t: Trip): OverlayLive['trips'] => ({ 'party:p:2': t, 'org:VOID:2': t });
const say = (text: string) => (document.getElementById('caption')!.textContent = text);
// &up=1: the shields stay up through NAV and the jump
const faces = (n: number, ...f: number[]) => q.get('up') !== '1' && Object.assign(ships[n], { faces: f, shields: Math.round(f.reduce((a, b) => a + b, 0) / f.length) });

/** [seconds, what happens] */
const script: Array<[number, () => void]> = [];
const at = (t: number, text: string | null, fn: () => void) => script.push([t, () => (text !== null && say(text), fn(), push())]);

if (scene === 'nav') {
  at(0.2, 'Cruising', () => {});
  at(1.5, 'You switch to NAV (your shields drain: no hit)', () => ((own.mode = 'navigation'), (own.trip = T('idle', { target: null })), faces(0, 66, 66, 66, 66)));
  at(2.2, null, () => faces(0, 33, 33, 33, 33));
  at(2.9, null, () => faces(0, 0, 0, 0, 0));
  for (let i = 0; i <= 8; i++) at(3.6 + i * 0.45, i === 0 ? 'Spooling' : null, () => ((own.spool = i * 12.5), (own.trip = T('charging', { target: null, charge: (i * 12.5) / 200 }))));
  for (let i = 1; i <= 4; i++) at(7.2 + i * 0.4, i === 1 ? 'Calibrating' : null, () => ((own.calibration = i * 25), (own.trip = T('charging', { charge: 0.5 + i * 0.125 }))));
  at(9.6, 'Ready', () => (own.trip = T('ready', { charge: 1 })));
  at(11.4, 'Lining up (Ava: state only, from the map)', () => ((own.trip = T('aligning', { charge: 1 })), (trips = shared(T('aligning', { charge: 1, target: { id: 'b', name: 'Everus Harbor' } })))));
  const jump = (t: number, i: number, n: number) => {
    const done = i / n;
    own.trip = T('travelling', { charge: 1, progress: done, eta: n - i, distance: 41e9 * (1 - done) + 1e8, speed: 5.4e7 });
    if (t) trips = shared(T('travelling', { charge: 1, target: { id: 'b', name: 'Everus Harbor' }, progress: Math.floor(done * 3) / 3, eta: 20 - i, distance: 22e9 * (1 - done), speed: 6.1e7 }));
  };
  for (let i = 0; i <= 9; i++) at(14 + i, i === 0 ? 'Jumping: counts down each second' : null, () => jump(i === 0 || i === 5 ? 1 : 0, i, 10));
  at(24, 'Arrived', () => ((own.trip = T('arrived', { progress: 1, distance: 0 })), (trips = shared(T('interrupted', { target: { id: 'b', name: 'Everus Harbor' }, progress: 0.66, distance: 7.4e9 })))));
  at(31, 'Back to the ship', () => ((own.mode = 'scm'), (own.trip = null), (trips = {})));
  at(33, null, () => faces(0, 90, 90, 90, 90));
  at(35, null, () => {});
} else if (scene === 'move') {
  const bo = members[2];
  at(0.2, 'Bo on foot', () => {});
  at(1.5, 'Bo boards your ship', () => Object.assign(bo, { status: 'ship', shipKey: '1', crewRole: 'TURRET' }));
  at(4, 'Hit: everybody aboard sees it', () => faces(0, 40, 90, 90, 90));
  at(6, 'Bo leaves the ship', () => Object.assign(bo, { status: 'foot', shipKey: null, crewRole: undefined }));
  at(8, "Ava's telemetry stops", () => Object.assign(members[1], { status: 'offline', shipKey: null, health: null }));
  at(11, 'and is back', () => Object.assign(members[1], { status: 'ship', shipKey: '2', health: 100 }));
  at(13, 'Bo is down', () => Object.assign(bo, { status: 'downed', health: null }));
  at(16, null, () => {});
} else if (scene === 'join') {
  // as the app has it: the party above, the org below; Ava and Bo move up into the party and back
  const all = members.map((m) => ({ ...m }));
  const show = (inParty: string[]) => {
    const org = { source: { scope: 'org' as const, id: 'VOID', label: '[VOID]' }, roster: { scope: 'org' as const, id: 'VOID', generatedAt: '', ships, members: all }, layout: null, selfId: 'kit' };
    const server = inParty.length ? { source: { scope: 'party' as const, id: 'p', label: 'Party' }, roster: { scope: 'party' as const, id: 'p', generatedAt: '', ships, members: all.filter((m) => m.userId === 'kit' || inParty.includes(m.userId)) }, layout: null, selfId: 'kit' } : null;
    state.value = { status: 'live', effects, compact: false, source: null, roster: null, layout: null, sections: [org], partySection: server, view: partyView(server, null, [org], Date.now()) };
  };
  script.push([0.2, () => (say('No party: the org lists everybody'), show([]))]);
  script.push([2, () => (say('Bo joins your party'), show(['bo']))]);
  script.push([4.5, () => (say('Ava joins too: the org has nobody left'), show(['bo', 'ava']))]);
  script.push([7, () => (say('Ava leaves the party'), show(['bo']))]);
  script.push([9.5, () => (say('Party ends'), show([]))]);
  script.push([12, () => {}]);
} else if (scene === 'hits') {
  at(0.2, 'Quiet', () => {});
  at(1.5, 'Front shield hit', () => faces(0, 70, 90, 90, 90));
  at(2.6, 'Right side hit', () => faces(0, 70, 55, 90, 90));
  at(3.7, 'Front hit again, Ava too', () => (faces(0, 34, 55, 90, 90), faces(1, 40, 100)));
  at(5, 'Front shield down', () => faces(0, 0, 55, 90, 90));
  at(7, 'Hull hit (yours)', () => (ships[0].hull = 94));
  at(9, 'Hard hull hit', () => (ships[0].hull = 62));
  at(11, 'Three hits in a second', () => (ships[0].hull = 55));
  at(11.3, null, () => (ships[0].hull = 48));
  at(11.6, null, () => (ships[0].hull = 40));
  at(13.5, 'Hull low: slow red pulse', () => (ships[0].hull = 18));
  at(18, 'Repaired: nothing flashes', () => (ships[0].hull = 100));
  at(20, null, () => {});
} else {
  const me = members[0];
  const bo = members[2];
  const hp = (m: OverlayMember, v: number) => ((m.health = v), m === me && (own.health = v));
  at(0.2, 'On foot', () => {});
  at(1.5, 'Bo is shot', () => hp(bo, 82));
  at(2.8, 'Shot again', () => hp(bo, 66));
  at(4, 'You are hit too', () => hp(me, 74));
  at(5.2, 'Hard hit', () => hp(bo, 35));
  at(7, 'Healing: nothing flashes', () => hp(me, 100));
  at(8.5, 'Low health: slow pulse', () => hp(bo, 18));
  at(13.5, 'Down', () => Object.assign(bo, { status: 'downed', health: null }));
  at(17, 'Revived', () => Object.assign(bo, { status: 'foot', health: 40 }));
  at(19, null, () => {});
}

push();
const app = q.get('self') === '1'
  ? { render: () => h(SelfCard, { own: self.value, effects }) }
  : both
    ? { render: () => h('div', { class: 'pair' }, [asParty.value, asOrg.value].map((s) => h('div', { class: 'col' }, [h(PartyOverlay, { state: s, live: live.value })]))) }
    : { render: () => h(PartyOverlay, { state: state.value, live: live.value }) };
createApp(app).mount('#stage');
const t0 = performance.now();
let next = 0;
const run = () => {
  while (next < script.length && (performance.now() - t0) / 1000 >= script[next][0]) script[next++][1]();
  if (next < script.length) setTimeout(run, 50);
  else (window as any).done = true;
};
run();
