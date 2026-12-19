/**
 * Turns a raw recording (frames.jsonl, one decoded game frame per line) into the small anonymised fixture
 * used by the tests and the page preview:
 *   node scripts/telemetry-fixture.mjs <frames.jsonl> test/telemetry/fixtures/session.json
 *
 * Never commit a raw recording: it holds the player's name and balance. Out of it we keep an allowlist of
 * sections and replace the balance, entity ids, contract ids and clock. Frames are thinned and
 * stored as differences from the one before ("null" = field gone).
 */
import fs from 'node:fs';
import readline from 'node:readline';

const [, , src, out] = process.argv;
const PASS = { actor: ['vitals', 'environment'], vehicle: ['state'], weapons: ['settings', 'preset_index', 'preset_name', 'weapons', 'countermeasures'], events: ['events'] };
const ACTOR_STATE = ['locomotion', 'crew_role', 'seat_name'];
const VEHICLE_STATE = ['class_name', 'manufacturer', 'type', 'lights_enabled', 'doors', 'annunciators', 'flight', 'power', 'shields', 'health', 'master_mode'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

const ids = new Map();
const fakeId = (real) => ids.get(real) ?? ids.set(real, String(700000000000 + ids.size)).get(real);
let firstBalance = null;

function clean(v) {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  if (typeof v === 'number') return Number.isInteger(v) ? v : Number(v.toPrecision(5));
  if (typeof v === 'string') return v.replace(/_(\d{6,})\b/g, (_m, id) => `_${fakeId(id)}`);
  return v;
}

function anonymise(f) {
  const o = {};
  for (const [name, keys] of Object.entries(PASS)) if (f[name]) o[name] = clean(pick(f[name], keys));
  if (f.actor?.state) {
    o.actor.state = clean(pick(f.actor.state, ACTOR_STATE));
    if (f.actor.state.uec_balance !== undefined) {
      firstBalance ??= Number(f.actor.state.uec_balance);
      // A made-up balance; only "it changed" survives.
      o.actor.state.uec_balance = String(250000 - (Number(f.actor.state.uec_balance) === firstBalance ? 0 : 1500));
    }
  }
  if (f.vehicle?.state) o.vehicle.state = clean(pick(f.vehicle.state, VEHICLE_STATE));
  return o;
}

/** The 5.0.205 fields, under the names of electron/modules/telemetry/local-schema.ts; contract wording is made up. */
const PHASES = ['UNSPECIFIED', 'OFF', 'IDLE', 'ALIGNING', 'TRAVELING', 'COOLDOWN'];
const OPERATOR = { FLIGHT: 2, COMBAT: 3, TURRET: 4, MISSILE: 5, SCANNING: 6, MINING: 7, QUANTUM_NAVIGATION: 8, REFUEL: 9, SALVAGE: 11 };
const place = (p) => p && { id: p.id, label: p.display_name };
const after = (s, prefix) => String(s ?? '').replace(prefix, '');
function localPart(f) {
  const o = {};
  const q = f.vehicle?.state?.quantum_travel;
  if (f.vehicle) o.vehicle = { state: q ? { quantum: { phase: PHASES.indexOf(after(q.state, 'QUANTUM_TRAVEL_STATE_')), spool: q.spool_ratio, calibration: q.calibration_ratio, target: place(q.destination), eta: q.eta_seconds, distance: q.remaining_distance_m && Math.round(q.remaining_distance_m) } } : {} };
  const s = f.actor?.state;
  if (s) {
    const c = s.tracked_contract;
    o.actor = { state: {
      operator: OPERATOR[after(s.operator_mode, 'ACTOR_OPERATOR_MODE_')],
      crime: s.crime_stat,
      whereabouts: s.location && { path: s.location.hierarchy?.map(place), law: place(s.location.jurisdiction), armistice: s.location.armistice_zone },
      contract: c && { revision: c.revision, details: c.details && { title: 'Trial Delivery Run', from: 'Sample Freight', step: { text: 'Go to the wreck site' }, done: c.details.objectives_completed, total: c.details.objectives_total } },
    } };
  }
  if (f.game) o.game = { stage: ['UNSPECIFIED', 'FRONT_END', 'LOADING', 'IN_GAME'].indexOf(after(f.game.state, 'GAME_STATE_')), menu: f.game.menu_open, mode: f.game.game_mode };
  return clean(JSON.parse(JSON.stringify(o)));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function diff(prev, next) {
  if (same(prev, next)) return undefined;
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object' || Array.isArray(next) || Array.isArray(prev)) return next;
  const d = {};
  for (const k of Object.keys(next)) {
    const x = diff(prev[k], next[k]);
    if (x !== undefined) d[k] = x;
  }
  for (const k of Object.keys(prev)) if (next[k] === undefined) d[k] = null;
  return d;
}

const frames = [];
let t0 = 0;
let prev = {};
let lastT = -1e9;
let lastKey = '';
let lastEta;
for await (const line of readline.createInterface({ input: fs.createReadStream(src) })) {
  const f = JSON.parse(line);
  const t = Number(f.header.game_time_unix_ms);
  t0 ||= t;
  const at = t - t0;
  const v = f.vehicle?.state;
  const q = v?.quantum_travel;
  const loc = f.actor?.state?.location;
  const key = [q?.state, !!q?.destination, loc?.armistice_zone, loc?.hierarchy?.length, f.actor?.state?.operator_mode, !!f.actor?.state?.tracked_contract?.details, f.actor?.state?.locomotion, f.actor?.state?.crew_role, v?.class_name, v?.master_mode?.mode, v?.health, !!f.events, v?.flight?.state?.is_landed].join();
  // Jumps last from a third of a second to minutes: keep the first and last moments in full.
  const eta = q?.eta_seconds;
  const every = eta !== undefined ? (eta < 1.5 || !lastEta ? 35 : 500) : v ? 1500 : 15_000;
  lastEta = eta;
  if (key === lastKey && at - lastT < every) continue;
  lastKey = key;
  lastT = at;
  const next = { ...anonymise(f), local: localPart(f) };
  frames.push({ t: at, d: diff(prev, next) ?? {} });
  prev = next;
}
fs.writeFileSync(out, `{"note":"Anonymised, thinned game session (SC 5.0.205). Made by scripts/telemetry-fixture.mjs.","frames":[\n${frames.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
console.log(`${frames.length} frames, ${fs.statSync(out).size} bytes`);
