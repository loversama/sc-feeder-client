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
for await (const line of readline.createInterface({ input: fs.createReadStream(src) })) {
  const f = JSON.parse(line);
  const t = Number(f.header.game_time_unix_ms);
  t0 ||= t;
  const at = t - t0;
  const v = f.vehicle?.state;
  const key = [f.actor?.state?.locomotion, f.actor?.state?.crew_role, v?.class_name, v?.master_mode?.mode, v?.health, !!f.events, v?.flight?.state?.is_landed].join();
  const every = v ? 1500 : 15_000;
  if (key === lastKey && at - lastT < every) continue;
  lastKey = key;
  lastT = at;
  const next = anonymise(f);
  frames.push({ t: at, d: diff(prev, next) ?? {} });
  prev = next;
}
fs.writeFileSync(out, `{"note":"Anonymised, thinned game session (SC 5.0.205). Made by scripts/telemetry-fixture.mjs.","frames":[\n${frames.map((x) => JSON.stringify(x)).join(',\n')}\n]}\n`);
console.log(`${frames.length} frames, ${fs.statSync(out).size} bytes`);
