/** Synthetic game sessions for the page preview: the anonymised recording plus a few made-up states. */
import { TelemetryState } from '../../electron/modules/telemetry/telemetry-state';
import { LocalTelemetry } from '../../electron/modules/telemetry/local-telemetry';
import { TelemetryPageFeed, type FeedSource } from '../../electron/modules/telemetry/page-feed';
import { LogMoments } from '../../electron/modules/telemetry/log-moments';
import type { KillEvent } from '../../shared/types';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import type { Obj } from '../../shared/telemetry/live-model';
import type { PageSetup } from '../../shared/telemetry/page-types';
import session from '../../test/telemetry/fixtures/session.json';

export const frames = expandSession(session as unknown as SessionFixture);
const at = (s: number) => frames.reduce((m, f) => (f.t <= s * 1000 ? f : m), frames[0]);

type Scene = { status?: string; setup?: Partial<PageSetup>; /** Seconds into the recording: start listening here / show this moment. */ from?: number; until?: number; edit?: (f: Obj) => Obj; /** The last minute of an approach: [metres under the gear, sink rate] so many seconds ago. */ land?: (ago: number) => [number, number]; local?: Obj; /** Made-up start and goal of the jump. */ names?: [string, string]; extra?: Obj[]; /** Made-up local readings after the moment shown, oldest first: `ago` ms before now. */ then?: Array<{ ago: number; local: Obj }> };
const N = 'ANNUNCIATOR_STATE_NOMINAL';
const damaged = (f: Obj): Obj => ({
  ...f,
  actor: { ...f.actor, state: { ...f.actor.state, seat_name: 'RSI_Constellation_GS_Pilot_SCItem_SeatDashboard_700000000012' }, vitals: { ...f.actor.vitals, health: { current: 46, max: 100 }, heart_rate: 131, hunger: { current: 31, max: 100 }, thirst: { current: 12, max: 100 } } },
  vehicle: {
    state: {
      ...f.vehicle.state,
      class_name: 'RSI_Constellation_Andromeda',
      manufacturer: 'Roberts Space Industries',
      health: 0.27,
      shields: { level: 0.38, faces: [0.82, 0.41, 0, 0.18] },
      power: { ...f.vehicle.state.power, shield_emitters: undefined, coolers: undefined },
      annunciators: { pwr: N, wpn: N, thr: 'ANNUNCIATOR_STATE_MINOR_ON', shld: 'ANNUNCIATOR_STATE_MAJOR_ON', cool: 'ANNUNCIATOR_STATE_MINOR_ON', qdrv: 'ANNUNCIATOR_STATE_OFF', radr: N, prox: N, hit: 'ANNUNCIATOR_STATE_MAJOR_FLASHING', misl: 'ANNUNCIATOR_STATE_MAJOR_ON' },
      flight: { ...f.vehicle.state.flight, instruments: { ...f.vehicle.state.flight.instruments, speed: 412, heading: 47, radar_altitude: 2380, vertical_speed_indicator: -38, g_meter: { current: 6.2, max: 9.1 }, hydrogen_fuel: 0.22, quantum_fuel: 0.07, boost: { engaged: true, reserves: 0.34, output: 1 } } },
    },
  },
  weapons: { ...f.weapons, countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 4 }, { type: 'COUNTERMEASURE_TYPE_NOISE' }] },
});
const idris = (f: Obj): Obj => ({ ...f, actor: { ...f.actor, state: { ...f.actor.state, crew_role: 'ACTOR_CREW_ROLE_CREW', seat_name: 'AEGS_Idris_SCItem_Seat_Tactical_700000000009' } }, vehicle: { state: { ...f.vehicle.state, class_name: 'AEGS_Idris_P', manufacturer: 'Aegis Dynamics', shields: { level: 0.91, faces: [1, 0.86, 0.78, 1] }, flight: undefined } } });

// ---- the five states of the Flight sheet, with the values drawn there ----
const GEAR = 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_';
const sheet = (nav: boolean, gear: 'DEPLOYED' | 'RETRACTED', ins: Obj, o: { vtol?: 'DEPLOYED' | 'RETRACTED'; landed?: boolean } = {}) => (f: Obj): Obj => ({
  ...f,
  vehicle: {
    state: {
      ...f.vehicle.state,
      master_mode: { mode: nav ? 'VEHICLE_MASTER_MODE_NAVIGATION' : 'VEHICLE_MASTER_MODE_SCM' },
      lights_enabled: undefined,
      // in NAV mode and in a jump shields are always down
      ...(nav ? { shields: { level: 0, faces: [0, 0, 0, 0] } } : {}),
      flight: {
        ...f.vehicle.state.flight,
        state: { gear: GEAR + gear, is_landed: !!o.landed, ...(o.vtol ? { vtol: GEAR + o.vtol } : {}) },
        instruments: { hydrogen_fuel: 0.58, quantum_fuel: 0.74, g_meter: { current: 1, max: 9 }, boost: { engaged: false, reserves: 1 }, ...ins },
      },
    },
  },
});
const POINT = { id: 'baijini', label: 'Baijini Point' };
const HERE = { actor: { state: { whereabouts: { path: [{ label: 'Stanton System' }, { id: 'microtech', label: 'microTech' }] } } } };
const LAND_CLASS = new URLSearchParams(globalThis.location?.search ?? '').get('class') ?? 'RSI_Constellation_Andromeda';
const MAKERS: Record<string, string> = { RSI: 'Roberts Space Industries', AEGS: 'Aegis Dynamics', DRAK: 'Drake Interplanetary', CRUS: 'Crusader Industries', MISC: 'MISC' };
const STANDS = 8.36;
const landFrame = (f: Obj, [h, sink]: [number, number]): Obj => sheet(false, 'DEPLOYED', { speed: h ? Math.hypot(sink || 5, (sink || 5) * 0.7) * (sink === 0 ? 0 : 1) : 0, heading: 173, radar_altitude: h + STANDS, vertical_speed_indicator: Number.isNaN(sink) ? undefined : -sink }, { vtol: 'DEPLOYED', landed: !h })({ ...f, vehicle: { state: { ...f.vehicle.state, class_name: LAND_CLASS, manufacturer: MAKERS[LAND_CLASS.split('_')[0]] ?? '', health: 1, shields: { level: 1, faces: [1, 1, 1, 1] }, quantum: undefined } } });
const drive = (q: Obj): Obj => ({ ...HERE, vehicle: { state: { quantum: q } } });
const LEFT = 42.6e9;
const LIGHT = 209_855_721;
const gun = (name: string, more: Obj) => ({ name, ...more });
const weaponsDown = (f: Obj): Obj => {
  const d = damaged(f);
  return {
    ...d,
    vehicle: { state: { ...d.vehicle.state, annunciators: { ...d.vehicle.state.annunciators, wpn: 'ANNUNCIATOR_STATE_MINOR_ON', hit: 'ANNUNCIATOR_STATE_NOMINAL', shld: 'ANNUNCIATOR_STATE_NOMINAL' } } },
    weapons: { ...d.weapons, weapons: [gun('KLWE_LaserRepeater_S3', {}), gun('KLWE_LaserRepeater_S3', {}), gun('BEHR_LaserCannon_S4', {}), gun('GATS_BallisticGatling_S2', { is_powered: true })] },
  };
};
/** The moment on the picked theme pictures: rear shield down and hit, everything else in order. */
const picked = (f: Obj): Obj => {
  const d = damaged(f);
  // &ship=ANVL_Hornet_F7C: the same moment in another ship
  const other = new URLSearchParams(globalThis.location?.search ?? '').get('ship');
  if (other) Object.assign(d.vehicle.state, { class_name: other, name: other, manufacturer: undefined });
  return {
    ...d,
    actor: { ...f.actor, state: d.actor.state },
    vehicle: { state: { ...d.vehicle.state, health: 0.72, power: f.vehicle.state.power, annunciators: { ...d.vehicle.state.annunciators, thr: N, cool: N, qdrv: N, misl: N }, flight: { ...d.vehicle.state.flight, instruments: { ...d.vehicle.state.flight.instruments, hydrogen_fuel: 0.58, quantum_fuel: 0.74, g_meter: { current: 6.2, max: 7.4 } } } } },
    weapons: { ...d.weapons, countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 24 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 6 }] },
  };
};
/** Much of everything: five kinds of guns in three states, four countermeasure kinds, a ship with many turret seats. */
const much = (f: Obj): Obj => ({
  ...damaged(f),
  vehicle: { state: { ...damaged(f).vehicle.state, class_name: 'AEGS_Hammerhead', manufacturer: 'Aegis Dynamics' } },
  weapons: {
    ...f.weapons,
    weapons: [
      ...[1, 2, 3, 4].map(() => gun('KLWE_LaserRepeater_S4', { ready_to_fire: true })), gun('BEHR_LaserCannon_S5', { is_powered: true }), gun('BEHR_LaserCannon_S5', {}),
      gun('GATS_BallisticGatling_S3', { ready_to_fire: true }), gun('AMRS_LaserCannon_S2', { ready_to_fire: true }), gun('APAR_MassDriver_S2', {}),
    ],
    countermeasures: ['DECOY', 'NOISE', 'FLARE', 'CHAFF'].map((t, i) => ({ type: `COUNTERMEASURE_TYPE_${t}`, amount: 24 - i * 7 })),
  },
});
/** A ship without guns or a quantum drive. */
const bare = (f: Obj): Obj => {
  const d = damaged(f);
  const { quantum_fuel: _q, ...instruments } = d.vehicle.state.flight.instruments;
  return { ...d, weapons: { weapons: [], countermeasures: [] }, vehicle: { state: { ...d.vehicle.state, flight: { ...d.vehicle.state.flight, instruments } } } };
};
/** Some readings of the body not sent. */
const unknown = (f: Obj): Obj => ({ ...damaged(f), actor: { ...damaged(f).actor, vitals: { health: { current: 46, max: 100 } } } });

export const SCENES: Record<string, Scene> = {
  'sheet-scm': { until: 690, edit: sheet(false, 'RETRACTED', { speed: 412, heading: 47, radar_altitude: 2380, vertical_speed_indicator: -38 }, { vtol: 'RETRACTED' }), then: [{ ago: 0, local: drive({ phase: 5, spool: 0.4 }) }] },
  'sheet-nav': { until: 690, edit: sheet(true, 'RETRACTED', { speed: 214, heading: 197, altitude: 84_000, vertical_speed_indicator: 0 }), then: [{ ago: 0, local: drive({ phase: 2, spool: 1, calibration: 0.42, target: POINT, distance: LEFT }) }] },
  // out in space: no height, so the heading the game still sends is no compass
  'sheet-space': { until: 690, edit: sheet(true, 'RETRACTED', { speed: 214, heading: 197, vertical_speed_indicator: 0 }), then: [{ ago: 0, local: drive({ phase: 2, spool: 1, calibration: 0.42, target: POINT, distance: LEFT }) }] },
  'sheet-jump': {
    until: 690,
    edit: sheet(true, 'RETRACTED', { speed: 0, heading: 197, vertical_speed_indicator: 0 }),
    then: [
      { ago: 3000, local: drive({ phase: 3, spool: 1, calibration: 1, target: POINT }) },
      { ago: 2000, local: drive({ phase: 4, target: POINT, eta: 226, distance: LEFT / 0.45 }) },
      { ago: 1000, local: drive({ phase: 4, target: POINT, eta: 225, distance: LEFT + LIGHT }) },
      { ago: 0, local: drive({ phase: 4, target: POINT, eta: 224, distance: LEFT }) },
    ],
  },
  // the longest a jump's numbers get: 999,999 km, and hours to go
  'sheet-far': { until: 690, edit: sheet(true, 'RETRACTED', { speed: 0, heading: 197, vertical_speed_indicator: 0 }), then: [{ ago: 1000, local: drive({ phase: 4, target: POINT, eta: 10_800, distance: 999_999_000 + LIGHT }) }, { ago: 0, local: drive({ phase: 4, target: POINT, eta: 10_799, distance: 999_999_000 }) }] },
  'sheet-gear': { until: 690, edit: sheet(false, 'DEPLOYED', { speed: 14, heading: 173, radar_altitude: 46, vertical_speed_indicator: -3 }, { vtol: 'DEPLOYED' }), then: [{ ago: 0, local: drive({ phase: 2 }) }] },
  'sheet-landed': { until: 690, edit: sheet(false, 'DEPLOYED', { speed: 0, heading: 173, radar_altitude: 0, vertical_speed_indicator: 0 }, { landed: true }), then: [{ ago: 0, local: drive({ phase: 2 }) }] },

  // the four moments of a landing (made up): from high, calm, quick, hovering, too fast, just down
  'land-600': { until: 690, land: (a) => [600 + 40 * a + 0.3 * a * a, 40 + 0.6 * a] },
  'land-60': { until: 690, land: (a) => [60 + 5 * a + 0.28 * a * a, 5 + 0.56 * a] },
  'land-40': { until: 690, land: (a) => [40 + 20 * a + 0.4 * a * a, 20 + 0.8 * a] },
  'land-nosink': { until: 690, land: (a) => [40 + 5 * a, NaN] },
  'land-hover': { until: 690, land: (a) => (a <= 6 ? [18, 0] : [18 + 0.4 * (a - 6) ** 2, 0.8 * (a - 6)]) },
  'land-25': { until: 690, land: (a) => [25 + 24 * a + 0.2 * a * a, 24 + 0.4 * a] },
  'land-0': { until: 690, land: (a) => (a <= 5 ? [0, 0] : [0.5 * (a - 5) + 0.13 * (a - 5) ** 2, 0.5 + 0.26 * (a - 5)]) },

  flight: { until: 690 },
  picked: { until: 690, edit: picked },
  // weapons down with their light lit: outside, and in an armistice zone
  wpnlit: { until: 690, edit: weaponsDown, local: { actor: { state: { whereabouts: { path: [{ label: 'Stanton System' }, { id: 'microtech', label: 'microTech' }] } } } } },
  armistice: { until: 690, edit: weaponsDown, local: { actor: { state: { whereabouts: { path: [{ label: 'Stanton System' }, { id: 'microtech', label: 'microTech' }], armistice: true } } } } },
  quantum: { until: 566 },
  // the app was started in the middle of the jump
  joined: { from: 560, until: 566 },
  // a jump between places with long names
  longjump: { until: 566, names: ['Sample Station Above Somewhere', 'Another Rather Long Gateway'] },
  approach: { until: 690, edit: (f) => ({ ...f, vehicle: { state: { ...f.vehicle.state, flight: { ...f.vehicle.state.flight, state: { ...f.vehicle.state.flight.state, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED' }, instruments: { ...f.vehicle.state.flight.instruments, speed: 14, radar_altitude: 46, vertical_speed_indicator: -3 } } } } }) },
  landed: { until: 470 },
  lowering: { until: 690, edit: (f) => ({ ...f, vehicle: { state: { ...f.vehicle.state, flight: { ...f.vehicle.state.flight, state: { ...f.vehicle.state.flight.state, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYING' }, instruments: { ...f.vehicle.state.flight.instruments, speed: 62, radar_altitude: 210, vertical_speed_indicator: -8 } } } } }) },
  foot: { until: 430 },
  damaged: { until: 690, edit: damaged },
  much: { until: 690, edit: much },
  // the ships with the most seats
  ...Object.fromEntries(['AEGS_Idris_P', 'AEGS_Idris_M', 'VNCL_Mauler', 'AEGS_Javelin', 'ANVL_Carrack'].map((c) => [`seats-${c.split('_')[1].toLowerCase()}${c.endsWith('_M') ? 'm' : ''}`, { until: 690, edit: (f: Obj): Obj => ({ ...damaged(f), vehicle: { state: { ...damaged(f).vehicle.state, class_name: c, manufacturer: c.startsWith('AEGS') ? 'Aegis Dynamics' : c.startsWith('ANVL') ? 'Anvil Aerospace' : 'Vanduul' } } }) }])),
  // countermeasures, no guns
  noguns: { until: 690, edit: (f) => ({ ...damaged(f), weapons: { ...damaged(f).weapons, weapons: [] } }) },
  bare: { until: 690, edit: bare, local: { vehicle: {} } },
  unknown: { until: 690, edit: unknown },
  // in the left co-pilot seat of a Constellation
  seated: { until: 690, edit: (f) => ({ ...f, actor: { ...f.actor, state: { ...f.actor.state, seat_name: 'RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard_700000000001' } }, vehicle: { state: { ...f.vehicle.state, class_name: 'RSI_Constellation_Andromeda', manufacturer: 'Roberts Space Industries' } } }) },
  crew: { until: 690, edit: idris },
  // alone in a ship whose other seats are not known
  syulen: { until: 690, edit: (f) => ({ ...f, vehicle: { state: { ...f.vehicle.state, class_name: 'GAMA_Syulen', manufacturer: 'Gatac Manufacture' } } }) },
  calibrating: { until: 518 },
  arrived: { until: 525 },
  navidle: { until: 505 },
  contract: { until: 960 },
  wanted: { until: 960, local: { actor: { state: { operator: 3, crime: 4, whereabouts: { path: [{ label: 'Stanton System' }, { label: 'Stanton' }, { label: 'Hurston' }, { label: 'Lorville' }], law: { label: 'Hurston Dynamics' } }, contract: { revision: 9, details: { title: 'Clear the bunker', from: 'Sample Security', step: { text: 'Neutralise the hostiles on the lower level' }, done: 2, total: 5, ends: Date.now() + 240_000 } } } } } },
  rover: { until: 430, edit: (f) => ({ ...f, actor: { ...f.actor, state: { ...f.actor.state, locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', seat_name: 'TMBL_Nova_SCItem_Seat_CoDriver_700000000011' } }, vehicle: undefined }) },
  downed: { until: 716, edit: (f) => ({ ...f, actor: { ...f.actor, vitals: { ...f.actor.vitals, health: { max: 100 } } }, vehicle: undefined, weapons: undefined, events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DOWNED' }] } }) },
  dead: { until: 716, edit: (f) => ({ ...f, actor: { ...f.actor, vitals: { ...f.actor.vitals, health: { max: 100 } } }, events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DEAD' }] } }) },
  nogame: { status: 'waiting_for_game', until: 740 },
  nogamefresh: { status: 'waiting_for_game' },
  cfgoff: { status: 'waiting_for_game', setup: { cfgEnabled: false } },
  passphrase: { status: 'passphrase_needed', setup: { gameRunning: true, error: 'Star Citizen refused the telemetry passphrase. In the game, open Options > Comms and check that a telemetry passphrase is shown; VOIDLOG.GG picks it up automatically.' } },
  nofolder: { status: 'passphrase_needed', setup: { gameRunning: true, folderFound: false } },
  spawning: { status: 'connected', setup: { gameRunning: true } },
};

/** Made-up Game.log moments a few minutes back, and the payout the telemetry saw a second after the contract. */
function addLogMoments(source: FeedSource, now: number): void {
  const iso = (ms: number) => new Date(now - ms).toISOString();
  const row = (id: string, ms: number, over: Partial<KillEvent>) => ({ id, timestamp: iso(ms), killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: true, metadata: { source: { local: true, server: false, external: false } }, ...over }) as KillEvent;
  const log = source.log as LogMoments;
  log.add(row('a', 900_000, { eventType: 'mission_accepted', missionName: 'Sample Cargo Run' }));
  log.add(row('q', 600_000, { eventType: 'quantum_travel', eventData: { phase: 'arrived', from: 'Sample Station', durationSec: 228 } }));
  log.add(row('o', 400_000, { eventType: 'objective_update', objectiveText: 'Deliver the crates', eventData: { completed: true } }));
  log.add(row('c', 300_000, { eventType: 'mission_complete', missionName: 'Sample Cargo Run', missionDuration: 600 }));
  log.add(row('r', 298_000, { eventType: 'reward_earned', eventData: { reward: 'Sample Rifle Battery', kind: 'blueprint' } }));
  source.recentEvents.unshift({ id: 'bal', type: 'balance_changed', at: iso(299_000), severity: 'info', summary: 'aUEC +12,000', data: { delta: 12000, localOnly: true } });
  source.recentEvents.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** The real state and feed classes, driven by a scene instead of a game. */
export function startScene(name: string, o: { play?: number } = {}) {
  const scene = { ...(SCENES[name] ?? SCENES.flight) };
  if (scene.land) {
    const land = scene.land;
    scene.edit = (f) => landFrame(f, land(0));
    scene.then = [{ ago: 0, local: drive({ phase: 2 }) }];
  }
  const state = new TelemetryState();
  const local = new LocalTelemetry();
  const listeners = new Map<string, Set<(...a: any[]) => void>>();
  const emit = (e: string, ...a: any[]) => listeners.get(e)?.forEach((f) => f(...a));
  const source: FeedSource & { status: string } = {
    status: scene.status ?? 'streaming',
    state,
    recentEvents: [],
    local,
    log: new LogMoments(),
    on: (e, f) => (listeners.get(e) ?? listeners.set(e, new Set()).get(e)!).add(f),
    off: (e, f) => listeners.get(e)?.delete(f),
  };
  let clock = Date.now();
  const feed = new TelemetryPageFeed({
    source,
    now: () => (o.play ? Date.now() : clock),
    channel: () => 'LIVE',
    setup: () => ({ gameRunning: source.status === 'streaming', cfgEnabled: true, error: null, ...scene.setup }),
  });
  const apply = (f: Obj, now: number, l?: Obj) => {
    if (l && scene.names) {
      const [a, b] = scene.names.map((label) => ({ id: label, label }));
      const q = l.vehicle?.state?.quantum;
      l = { ...l, ...(l.actor?.state?.whereabouts ? { actor: { ...l.actor, state: { ...l.actor.state, whereabouts: { ...l.actor.state.whereabouts, path: [a] } } } } : {}), ...(q ? { vehicle: { ...l.vehicle, state: { ...l.vehicle.state, quantum: { ...q, target: b } } } } : {}) };
    }
    if (l) local.apply({ ...l, ...scene.local }, now, { nav: f.vehicle?.state?.master_mode?.mode === 'VEHICLE_MASTER_MODE_NAVIGATION' });
    for (const e of state.applyFrame(f, now)) {
      source.recentEvents.unshift(e);
      emit('event', e);
    }
    emit('frame', f);
  };
  // Run the recording up to the moment of the scene on a made-up clock that ends now.
  const until = (scene.until ?? 0) * 1000;
  if (scene.until) {
    const t0 = Date.now() - until;
    let lastSample = 0;
    let prev: { frame: Obj; local: Obj } | null = null;
    let prevT = 0;
    for (const { t, frame, local: l } of frames) {
      if (t < (scene.from ?? 0) * 1000) continue;
      if (t > until - (scene.land ? 62_000 : 0)) break;
      // The fixture is thinned; hold each frame so sections do not go stale in between.
      if (prev) for (let h = Math.max(lastSample, prevT) + 1000; h < t; h += 1000) apply({ ...prev.frame, events: undefined }, (clock = t0 + h), prev.local), feed.sample(clock), (lastSample = h);
      apply(frame, (clock = t0 + t), l);
      prev = { frame, local: l };
      prevT = t;
    }
    if (scene.land) for (let ago = 61; ago >= 1; ago--) apply({ ...landFrame(at(scene.until).frame, scene.land(ago)), events: undefined }, (clock = Date.now() - ago * 1000)), feed.sample(clock);
    clock = Date.now();
    if (source.status === 'streaming') {
      const { frame: last, local: l } = at(scene.until);
      apply(scene.edit ? scene.edit(last) : { ...last, events: undefined }, clock, l);
      feed.sample(clock);
      if (scene.edit) apply({ ...scene.edit(last), events: undefined }, clock, l);
      for (const step of scene.then ?? []) local.apply(step.local, clock - step.ago, { nav: scene.edit?.(last).vehicle?.state?.master_mode?.mode === 'VEHICLE_MASTER_MODE_NAVIGATION' });
      if (scene.then) emit('frame', scene.edit ? scene.edit(last) : last);
      addLogMoments(source, clock);
    } else state.reset();
  }
  if (o.play) {
    // Continuous playback at the game's rate, for the CPU measurement: the flight part, over and over.
    const loop = frames.filter((f) => f.t > 457_000 && f.t < 716_000);
    let i = 0;
    let n = 0;
    setInterval(() => {
      const { frame: f, local: l } = loop[i % loop.length];
      const ins = f.vehicle.state.flight.instruments;
      n++;
      // the panel tests set the gear: low over the ground in SCM, no jump
      const gear = (globalThis as { __gear?: 'down' | 'up' }).__gear;
      if (gear) {
        apply({ ...f, events: undefined, vehicle: { state: { ...f.vehicle.state, quantum: undefined, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, flight: { state: { gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${gear === 'down' ? 'DEPLOYED' : 'RETRACTED'}` }, instruments: { ...ins, speed: 20 + (n % 7), radar_altitude: 40 + (n % 5) } } } } }, Date.now(), {});
        return;
      }
      apply({ ...f, events: undefined, actor: { ...f.actor, vitals: { ...f.actor.vitals, heart_rate: 64 + 4 * Math.sin(n / 30) } }, vehicle: { state: { ...f.vehicle.state, flight: { ...f.vehicle.state.flight, instruments: { ...ins, speed: (ins.speed ?? 0) + Math.sin(n / 9) * 12, heading: (n * 0.6) % 360, vertical_speed_indicator: 20 * Math.sin(n / 40) } } } } }, Date.now(), l);
      if (n % 12 === 0) i++;
    }, 1000 / o.play);
  }
  return { feed, source };
}
