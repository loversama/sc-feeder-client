/**
 * Where the goals of your missions are, from the game's log. One line per goal carries its position in the body's own
 * turning frame (metres from its centre), but not which body: that is only said when it is certain. Pure.
 *
 * Stays on this PC: nothing here is ever sent to the server, a party or an org.
 */
import { SURFACE_PLACES } from '../location/data';
import { bodyById, groundDistance, type Body } from '../location/geo';

export type MissionGoal = {
  key: string;
  /** The mission's name. */
  name: string;
  action: 'pickup' | 'dropoff' | null;
  system: string;
  bodyId: string;
  lat: number;
  lon: number;
  /** Metres above the body's radius. */
  height: number;
  /** Other goals on the same spot, shown as this one. */
  more: number;
};

/** A listed place this near a goal says which body it is on. */
const PLACE_M = 1500;
/** Ground lies this far under or over a body's radius. */
const UNDER_M = 3000;
const OVER_M = 8000;
/** Goals nearer to each other than this are one; those of one mission already farther apart. */
const SAME_SPOT_M = 50;
const SAME_MISSION_M = 200;
/** Ended missions remembered, so that a late line cannot bring a goal back. */
const ENDED_MAX = 500;

/** The contract's own name says the planet: Stanton1 to Stanton4 (its moons are written Stanton1a and so on). */
const STANTON = ['hurston', 'crusader', 'arccorp', 'microtech'];
const MOONS: Record<string, string[]> = {
  hurston: ['arial', 'aberdeen', 'magda', 'ita'],
  crusader: ['cellin', 'daymar', 'yela'],
  arccorp: ['lyria', 'wala'],
  microtech: ['calliope', 'clio', 'euterpe'],
};
const contractBody = (contract: string) => STANTON[Number(/Stanton([1-4])(?![0-9a-z])/i.exec(contract)?.[1]) - 1];

const fits = (body: Body, r: number) => r - body.radius >= -UNDER_M && r - body.radius <= OVER_M;

/** Why a goal has no place; goes into the log as it is. */
export type Miss = 'station' | 'no place near' | 'two places could be meant' | 'contradiction';

export type GoalSpot = { body: Body; lat: number; lon: number; height: number };

/**
 * Which body a goal is on, or why that is not certain. Listed places count in the player's system when the game has
 * named it, else in every system: two bodies that could be meant are no answer. A planet named by the contract must
 * agree: that planet or one of its moons.
 */
export function goalPlace(x: number, y: number, z: number, contract: string, system: string | null = null, places = SURFACE_PLACES): GoalSpot | Miss {
  const r = Math.hypot(x, y, z);
  if (!(r > 100_000)) return 'station';
  const at = { lat: (Math.asin(z / r) * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI };
  const found = new Set<string>();
  for (const [, , on, lat, lon, fromCentre] of places) {
    const body = bodyById(on);
    if (!body || (system && body.system !== system) || !(fromCentre ? Math.abs(r - fromCentre) <= PLACE_M : fits(body, r))) continue;
    if (groundDistance(at, { lat, lon }, fromCentre || body.radius) <= PLACE_M) found.add(on);
  }
  if (found.size > 1) return 'two places could be meant';
  const named = contractBody(contract);
  const [listed] = found;
  if (listed && named && listed !== named && !MOONS[named]?.includes(listed)) return 'contradiction';
  const planet = bodyById(named ?? '');
  const id = listed ?? (planet && fits(planet, r) ? planet.id : null);
  const body = id ? bodyById(id) : null;
  return body ? { body, ...at, height: Math.round(r - body.radius) } : 'no place near';
}

const MARKER = /<CLocalMissionPhaseMarker::CreateMarker>.*?missionId \[([^\]]+)\].*?contract \[([^\]]*)\].*?objectiveId \[([^\]]+)\].*?position \[x: ([-\d.e+]+), y: ([-\d.e+]+), z: ([-\d.e+]+)\]/i;
const TITLE = /Added notification "Contract (?:Accepted|Shared):\s+(.+?):\s*"\s*\[\d+\].*?MissionId:\s*\[([^\]]+)\]/;
const OBJECTIVE = /<(?:ObjectiveUpserted|ObjectiveComplete)>.*?mission_id (\S+) - objective_id (\S+) - state MISSION_OBJECTIVE_STATE_([A-Z]+)/;
const ENDED = /<EndMission>.*?MissionId\[([^\]]+)\]|<MissionEnded>.*?mission_id (\S+) - mission_state MISSION_STATE_(?!ACTIVE|INPROGRESS|IN_PROGRESS|PENDING)/;
/** A new game session, or the end of one: what the game showed before is gone. */
const SESSION = /^<[^>]*> Log started on |--system-trace-env-id='|<SystemQuit>|System Fast Shutdown|<Channel Disconnected>.*\bgamerules="SC_Default"/i;
const NIL = /^0{8}-0{4}-/;

type Held = { missionId: string; objectiveId: string; body: Body; lat: number; lon: number; height: number };

export class GoalBook {
  /** By mission, objective and spot: a goal can have more than one marker. */
  #goals = new Map<string, Held>();
  #titles = new Map<string, string>();
  #ended = new Set<string>();
  // this session, to learn whether the game writes the markers of running contracts again after a relog
  #lines = 0;
  #marked = new Set<string>();
  #accepted = new Set<string>();

  /**
   * `sessionOver`: two numbers about the session that just ended, nothing else. `missed`: a goal had no place, and why.
   * `system`: the player's, when the game has named it.
   */
  constructor(
    private sessionOver: (markerLines: number, notAcceptedInIt: number) => void = () => {},
    private missed: (why: Miss) => void = () => {},
    public system: () => string | null = () => null,
  ) {}

  /** One line of the log. True when the goals changed. */
  note(line: string): boolean {
    if (line.includes('<CLocalMissionPhaseMarker::CreateMarker>')) return this.#marker(line);
    if (line.includes('mission_id ') || line.includes('<EndMission>')) {
      const o = OBJECTIVE.exec(line);
      if (o) {
        const [, mission, objective, state] = o;
        if (state === 'INPROGRESS' || state === 'PENDING') return false;
        // a finished phase takes its own goals along: phase_<id> covers pickup_<id>_0 and dropoff_<id>_0
        const phase = objective.startsWith('phase_') ? objective.slice('phase_'.length) : null;
        return this.#drop((g) => g.missionId === mission && (phase ? g.objectiveId.includes(phase) : g.objectiveId === objective));
      }
      const e = ENDED.exec(line);
      if (!e) return false;
      const id = e[1] ?? e[2];
      this.#ended.add(id);
      if (this.#ended.size > ENDED_MAX) this.#ended.delete(this.#ended.values().next().value!);
      this.#titles.delete(id);
      return this.#drop((g) => g.missionId === id);
    }
    if (line.includes('Added notification "Contract ')) {
      const t = TITLE.exec(line);
      if (!t || NIL.test(t[2])) return false;
      this.#accepted.add(t[2]);
      const name = t[1].replace(/~mission\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
      if (!name) return false;
      this.#titles.set(t[2], name);
      return [...this.#goals.values()].some((g) => g.missionId === t[2]);
    }
    return SESSION.test(line) ? this.clear() : false;
  }

  clear(): boolean {
    const had = this.#goals.size > 0;
    this.#goals.clear();
    this.#titles.clear();
    this.#ended.clear();
    if (this.#lines) this.sessionOver(this.#lines, [...this.#marked].filter((id) => !this.#accepted.has(id)).length);
    this.#lines = 0;
    this.#marked.clear();
    this.#accepted.clear();
    return had;
  }

  goals(): MissionGoal[] {
    const out: (MissionGoal & { radius: number; missionId: string })[] = [];
    for (const [key, g] of this.#goals) {
      const near = out.find((o) => o.bodyId === g.body.id && groundDistance(o, g, o.radius) <= (o.missionId === g.missionId ? SAME_MISSION_M : SAME_SPOT_M));
      if (near) near.more += 1;
      else {
        const action = /^(pickup|dropoff)_/.exec(g.objectiveId)?.[1] as 'pickup' | 'dropoff' | undefined;
        out.push({ key, name: this.#titles.get(g.missionId) ?? 'Mission goal', action: action ?? null, system: g.body.system, bodyId: g.body.id, lat: g.lat, lon: g.lon, height: g.height, more: 0, radius: g.body.radius, missionId: g.missionId });
      }
    }
    return out.map(({ radius: _, missionId: __, ...g }) => g);
  }

  #marker(line: string): boolean {
    const m = MARKER.exec(line);
    if (!m) return false;
    const [, missionId, contract, objectiveId, x, y, z] = m;
    if (NIL.test(missionId)) return false;
    this.#lines += 1;
    this.#marked.add(missionId);
    if (this.#ended.has(missionId)) return false;
    const marker = /markerEntityId \[([^\]]+)\]/.exec(line)?.[1] ?? '';
    const key = `${missionId} ${objectiveId} ${marker}`;
    const place = goalPlace(Number(x), Number(y), Number(z), contract, this.system());
    // written again from somewhere we cannot place: the old place is not to be trusted either
    if (typeof place === 'string') {
      this.missed(place);
      return this.#goals.delete(key);
    }
    this.#goals.set(key, { missionId, objectiveId, ...place });
    return true;
  }

  #drop(which: (g: Held) => boolean): boolean {
    let changed = false;
    for (const [key, g] of this.#goals) if (which(g)) changed = this.#goals.delete(key) || changed;
    return changed;
  }
}
