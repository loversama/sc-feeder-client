/**
 * Browser preview of the in-game party overlay with fixture data over a game-like backdrop, at the
 * size it has in game (right side of a 1920x1080 screen).
 *   ?compact=1   compact variant      ?scale=1.25  size setting
 *   ?mode=party  party with offline members      ?status=no-access|connecting  status header
 *   ?bg=light    bright backdrop (readability check)   ?self=<userId>  'you' marker (default u-kit)
 * Build: npx vite build --config scripts/overlay-preview/vite.config.ts
 */
import { createApp, h, shallowRef } from 'vue';
import PartyOverlay from '../../src/components/party-overlay/PartyOverlay.vue';
import type { PartyOverlayState } from '../../src/components/party-overlay/types';
import { previewLayout, previewParty, previewRoster } from './fixtures';
import { partyView } from '../../shared/overlay/party-view';

const q = new URLSearchParams(location.search);
const compact = q.get('compact') === '1';
const scale = Number(q.get('scale') || 1);
const party = q.get('mode') === 'party';
const status = q.get('status') || 'live';
const selfId = q.get('self') ?? 'u-kit';
if (q.get('bg') === 'light') document.documentElement.classList.add('light');

// ?mode=multi: two org sections (VOID, then TRDR; Fen is in both and is listed once, under VOID).
// ?game=<ms>: ms since Star Citizen was detected (status cards).  ?message=<text>: card detail.
const trdr: PartyOverlayState['roster'] = {
  scope: 'org',
  id: 'TRDR',
  generatedAt: previewRoster.generatedAt,
  ships: [{ key: '777000222333', className: 'CRUS_Starlifter_C2', name: 'CRUS_Starlifter_C2_777000222333', hull: 81, shields: 70, faces: [70, 66, 0, 72] }],
  members: [
    { userId: 't-mo', name: 'MoTrader', status: 'ship', health: 100, o2: 100, shipKey: '777000222333', crewRole: 'PILOT' },
    { userId: 't-fen', name: 'Fen', status: 'ship', health: 100, o2: 100, shipKey: null },
    { userId: 't-pia', name: 'PiaCargo', status: 'ship', health: 93, o2: 100, shipKey: '777000222333', crewRole: 'COPILOT' },
    { userId: 't-rex', name: 'RexHauler', status: 'foot', health: 70, o2: 100, shipKey: null },
    { userId: 't-sol', name: 'SolBarter', status: 'offline', health: null, o2: null, shipKey: null },
  ],
};
// ?mode=big: three orgs that overflow a 1080p / 1440p screen (auto-fit). ?screen=1080|1440: available height
// as in game (screen minus 18 % top offset minus margin) and a frame of that height.
const names = ['Ash', 'Bree', 'Cato', 'Dax', 'Ember', 'Flint', 'Gale', 'Hex', 'Iris', 'Jett', 'Kai', 'Lux', 'Moss', 'Nyx', 'Onyx', 'Pike'];
const mine: PartyOverlayState['roster'] = {
  scope: 'org',
  id: 'MINE',
  generatedAt: previewRoster.generatedAt,
  ships: [],
  members: names.map((n, i) => ({ userId: `m-${i}`, name: `${n}Miner`, status: i % 5 === 4 ? 'offline' : 'foot', health: 100 - i * 4, o2: 100, shipKey: null })),
};
const screenH = q.has('screen') ? Number(q.get('screen')) : null;
const maxHeight = screenH ? Math.floor(screenH - Math.round(screenH * 0.18) - 16) - 2 : null;
const multi = q.get('mode') === 'multi' || q.get('mode') === 'big';
const gameSinceMs = q.has('game') ? Number(q.get('game')) : null;
const message = q.get('message') ?? undefined;
const voidSection = { source: { scope: 'org' as const, id: 'VOID', label: '[VOID] Voidrunners' }, roster: status === 'live' ? previewRoster : null, layout: previewLayout, selfId, vids: undefined as Record<string, string> | undefined };
// vids: Fen is the same person in VOID and TRDR (viewer-scoped id), so TRDR lists Fen only under VOID.
const voidVids = Object.fromEntries(previewRoster.members.map((m) => [m.userId, `v-${m.name}`]));
const trdrSection = { source: { scope: 'org' as const, id: 'TRDR', label: '[TRDR] Night Traders' }, roster: status === 'live' ? trdr : null, layout: null, selfId: null, vids: Object.fromEntries(trdr!.members.map((m) => [m.userId, `v-${m.name}`])) };
voidSection.vids = voidVids;
const mineSection = { source: { scope: 'org' as const, id: 'MINE', label: '[MINE] Deep Core Mining' }, roster: status === 'live' ? mine : null, layout: null, selfId: null, vids: {} };

// ?mode=orgs: three ticked orgs with the player in each (main org VOID, then TRDR, then WING), for the
// "main org always, other orgs only with someone online" rule. ?scene=alone|trdr|shared  ?showEmpty=1
//   alone:  nobody else online anywhere -> only VOID, with the player
//   trdr:   a TRDR member online -> VOID + TRDR (WING still hidden)
//   shared: WING's only online member is also in VOID -> listed once under VOID, WING stays hidden
// The player (KitVance) is listed in every org shown.
const scene = q.get('scene') ?? 'alone';
const roomOf = (id: string, label: string, list: Array<[string, string, string, 'foot' | 'ship' | 'offline']>) => ({
  source: { scope: 'org' as const, id, label },
  selfId: `${id}-me`,
  layout: null,
  vids: Object.fromEntries(list.map(([uid, , vid]) => [uid, vid])),
  roster: {
    scope: 'org' as const,
    id,
    generatedAt: previewRoster.generatedAt,
    ships: [],
    members: list.map(([userId, name, , st]) => ({ userId, name, status: st, health: st === 'offline' ? null : 90, o2: st === 'offline' ? null : 100, shipKey: null })),
  } as PartyOverlayState['roster'],
});
const orgsSections = [
  roomOf('VOID', '[VOID] Voidrunners', [['VOID-me', 'KitVance', 'v-me', 'foot'], ['VOID-ava', 'AvaNightjar', 'v-ava', scene === 'shared' ? 'foot' : 'offline'], ['VOID-bo', 'Bo_Kestrel', 'v-bo', 'offline']]),
  roomOf('TRDR', '[TRDR] Night Traders', [['TRDR-me', 'KitVance', 'v-me', 'foot'], ['TRDR-mo', 'MoTrader', 'v-mo', scene === 'trdr' ? 'foot' : 'offline'], ['TRDR-sol', 'SolBarter', 'v-sol', 'offline']]),
  roomOf('WING', '[WING] Wingmen', [['WING-me', 'KitVance', 'v-me', 'foot'], ['WING-ava', 'AvaNightjar', 'v-ava', scene === 'shared' ? 'foot' : 'offline'], ['WING-rex', 'RexHauler', 'v-rex', 'offline']]),
];

const state: PartyOverlayState = q.get('mode') === 'orgs'
  ? { status, message, gameSinceMs, maxHeight, ...orgsSections[0], sections: orgsSections, compact, showEmptyOrgs: q.get('showEmpty') === '1' }
  : party
  ? { status, message, gameSinceMs, source: { scope: 'party', id: 'p1', label: "Bo_Kestrel's party" }, roster: previewParty, layout: null, compact, selfId: 'u-bo' }
  : { status, message, gameSinceMs, maxHeight, ...voidSection, sections: q.get('mode') === 'big' ? [voidSection, trdrSection, mineSection] : multi ? [voidSection, trdrSection] : [voidSection], compact };

// ?p=<scene>: the party section as the app builds it. none, two (both with telemetry), quiet (one without), ship (two in a
// ship), org (party above an org), joined, left, more (1 more), log (nobody else uses VOIDLOG).
const p = q.get('p');
if (p) {
  const man = (userId: string, name: string, status: 'foot' | 'ship' | 'offline', health: number | null = 90, shipKey: string | null = null, crewRole?: string) => ({ userId, name, status, health, o2: health === null ? null : 100, shipKey, crewRole });
  const me = man('me', 'KitVance', 'foot', 100);
  const ava = man('a', 'AvaNightjar', 'foot', 62);
  const bo = man('b', 'Bo_Kestrel', 'offline', null);
  const members = p === 'quiet' ? [me, bo] : p === 'ship' ? [{ ...me, status: 'ship' as const, shipKey: '1', crewRole: 'PILOT' }, { ...ava, status: 'ship' as const, shipKey: '1', crewRole: 'TURRET' }] : p === 'log' || p === 'more' ? [me, ava] : [me, ava];
  let server: any = p === 'none' || p === 'log' ? null : { source: { scope: 'party' as const, id: 'g1', label: 'Party' }, selfId: 'me', layout: null, roster: { scope: 'party' as const, id: 'g1', generatedAt: previewRoster.generatedAt, ships: p === 'ship' ? previewRoster.ships.slice(0, 1).map((x) => ({ ...x, key: '1' })) : [], members } };
  const event = (kind: 'joined' | 'left', name: string) => ({ id: 1, kind, name, at: Date.now() });
  const log = p === 'none' ? null : {
    names: p === 'joined' ? ['AvaNightjar', 'HalBrenner'] : p === 'log' ? ['HalBrenner'] : p === 'more' ? ['HalBrenner'] : p === 'org' ? ['HalBrenner'] : [],
    left: p === 'left' ? ['cy-runner'] : [],
    marked: p === 'more' ? 3 : p === 'log' ? 2 : 0,
    events: p === 'joined' ? [event('joined', 'HalBrenner')] : p === 'left' ? [event('left', 'cy-runner')] : [],
  };
  const orgOn = p === 'org' || p === 'none';
  // ?p=missile: eight people, five of them aboard two ships; ?m=1 a missile is coming at the first ship (you are on it),
  // ?calm=1 as with the effects calmed.
  // ?p=five (org of five, three of them in your party), all (the whole org is in the party), shared (one ship)
  const nobody = p === 'five' || p === 'all' || p === 'shared';
  const aboard = (userId: string, name: string, role: string) => man(userId, name, 'ship', 90, '1', role);
  const ship = previewRoster.ships.slice(0, 1).map((x) => ({ ...x, key: '1' }));
  const cy = man('c', 'Cy_Runner', 'foot', 80);
  const dee = man('d', 'DeeHollow', 'foot', 71);
  const inParty = p === 'shared' ? [aboard('me', 'KitVance', 'PILOT'), ava] : [me, ava, { ...bo, status: 'foot' as const, health: 88, o2: 100 }];
  const orgList = p === 'all' ? inParty : p === 'shared' ? [aboard('me', 'KitVance', 'PILOT'), ava, aboard('c', 'Cy_Runner', 'TURRET'), dee] : [...inParty, cy, dee];
  const vids = (list: { userId: string; name: string }[]) => Object.fromEntries(list.map((m) => [m.userId, `v-${m.name}`]));
  const org = { source: { scope: 'org' as const, id: 'VOID', label: '[VOID] Voidrunners' }, selfId: 'me', layout: null, vids: vids(orgList), roster: { scope: 'org' as const, id: 'VOID', generatedAt: previewRoster.generatedAt, ships: p === 'shared' ? ship : [], members: orgList } };
  const party3 = nobody ? { source: { scope: 'party' as const, id: 'g1', label: 'Party' }, selfId: 'me', layout: null, vids: vids(inParty), roster: { scope: 'party' as const, id: 'g1', generatedAt: previewRoster.generatedAt, ships: p === 'shared' ? ship : [], members: inParty } } : null;
  const orgs = nobody ? [org] : orgOn ? [voidSection] : [];
  if (p === 'missile') {
    const coming = q.get('m') ? { missile: 'flashing' as const } : {};
    const seat = (userId: string, name: string, key: string, role: string, health = 90) => ({ ...man(userId, name, 'ship', health, key, role), ...(key === '1' ? coming : {}) });
    const members = [seat('me', 'KitVance', '1', 'PILOT'), seat('a', 'AvaNightjar', '1', 'COPILOT', 62), seat('b', 'Bo_Kestrel_Of_The_Long_Name', '1', 'ENGINEER'),
      seat('c', 'Cy_Runner', '2', 'PILOT'), seat('d', 'DeeHollow', '2', 'TURRET'), man('e', 'EliMarsh', 'foot', 80), man('f', 'FenWard', 'foot', 33), man('g', 'GusPike', 'offline', null)];
    const ships = [{ ...previewRoster.ships[0], key: '1' }, { ...previewRoster.ships[0], key: '2', className: 'CRUS_Starlifter_C2', name: 'CRUS_Starlifter_C2_2' }];
    server = { source: { scope: 'party' as const, id: 'g1', label: 'Party' }, selfId: 'me', layout: q.get('folded') ? { ...previewLayout, entries: [], shipsExpandedByDefault: false } : null, roster: { scope: 'party' as const, id: 'g1', generatedAt: previewRoster.generatedAt, members, ships } };
  }
  const view = partyView(party3 ?? server, nobody ? null : log, orgs, Date.now());
  Object.assign(state, { status: 'live', partySection: party3 ?? server, view, orgOn: orgOn || nobody, selfId: 'u-kit', sections: orgs, source: null, roster: null, layout: null });
  if (p === 'missile') state.effects = q.get('calm') ? 'calm' : 'on';
}

// ?w=<scene>: "Joined" / "Left" by the name. The row is drawn first, then the log says it, as in game.
//   card (joined, on foot), ship (joined, aboard), name (joined, no telemetry), left, leftship, leftorg (now in the org below)
const w = q.get('w');
const shownState = shallowRef<PartyOverlayState>(state);
if (w) {
  const man = (userId: string, name: string, status: 'foot' | 'ship' | 'offline', shipKey: string | null = null, crewRole?: string) => ({ userId, name, status, health: status === 'offline' ? null : 62, o2: status === 'offline' ? null : 100, shipKey, crewRole });
  const aboard = w === 'ship' || w === 'leftship';
  const me = aboard ? man('me', 'KitVance', 'ship', '1', 'PILOT') : man('me', 'KitVance', 'foot');
  const ava = aboard ? man('a', 'AvaNightjar', 'ship', '1', 'TURRET') : w === 'name' ? man('a', 'AvaNightjar', 'offline') : man('a', 'AvaNightjar', 'foot');
  const cy = man('c', 'Cy_Runner', 'foot');
  const vids = { me: 'v-me', a: 'v-a', c: 'v-c' };
  const at = (members: (typeof me)[]) => ({ source: { scope: 'party' as const, id: 'g1', label: 'Party' }, selfId: 'me', layout: null, vids, roster: { scope: 'party' as const, id: 'g1', generatedAt: '', ships: previewRoster.ships.slice(0, 1).map((x) => ({ ...x, key: '1' })), members } });
  const org = { source: { scope: 'org' as const, id: 'VOID', label: '[VOID] Voidrunners' }, selfId: 'me', layout: null, vids, roster: { scope: 'org' as const, id: 'VOID', generatedAt: '', ships: [], members: [me, ava, man('d', 'DeeHollow', 'foot')] } };
  const orgs = w === 'leftorg' ? [org] : [];
  const make = (members: (typeof me)[], log: Parameters<typeof partyView>[1]): PartyOverlayState => ({ status: 'live', partySection: at(members), view: partyView(at(members), log, orgs, Date.now()), orgOn: orgs.length > 0, sections: orgs, compact, source: null, roster: null, layout: null, selfId: 'me' });
  const leaving = w.startsWith('left');
  shownState.value = make([me, ava, cy], null);
  setTimeout(() => {
    const event = { id: 1, kind: leaving ? ('left' as const) : ('joined' as const), name: 'AvaNightjar', at: Date.now() };
    shownState.value = make(leaving ? [me, cy] : [me, ava, cy], { names: [], left: leaving ? ['avanightjar'] : [], marked: 0, events: [event] });
  }, 300);
}

createApp({
  render: () =>
    h('div', { class: 'stage', style: screenH ? { width: `${Math.round((screenH * 16) / 9)}px`, height: `${screenH}px` } : {} }, [
      h('div', { class: 'overlay-frame', style: { width: `${300 * scale}px`, ...(maxHeight ? { top: `${Math.round(screenH! * 0.18)}px`, height: `${maxHeight * scale}px`, outline: '1px dashed rgba(251,191,36,.6)', overflow: 'hidden' } : {}) } }, [
        h('div', { style: { width: '300px', transform: `scale(${scale})`, transformOrigin: 'top left' } }, [h(PartyOverlay, { state: shownState.value })]),
      ]),
    ]),
}).mount('#app');
