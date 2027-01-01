/**
 * What a feed event IS, in one place: the server → client mapping, when two events are the same moment,
 * and which sound (if any) it makes. Pure (no Electron, no Vue), used by the main process and the feed UI.
 *
 * Why: the client reads Game.log itself, and the server sends its own copy of the same moment back under
 * a UUID. Both must end up as ONE row, and an event that is not a death must never take a death's shape.
 */
import { shipLabel, shipWords } from './kill-words';
import type { GameEventType, KillEvent, SoundPreferences } from './types';
import { tidyItemCode } from './item-names';
import { shownPlace } from './game-names';

export const DEATH_TYPES = ['Soft', 'Hard', 'Combat', 'Collision', 'Crash', 'BleedOut', 'Suffocation', 'Unknown'] as const;

/** Event types that are a death / kill / ship loss. Everything else is an activity row. */
const COMBAT_TYPES = new Set<string>(['kill', 'vehicle_destruction', 'death']);

const known = (names: readonly string[] | undefined) =>
  (names ?? []).filter((n) => n && n.toLowerCase() !== 'unknown').map((n) => n.toLowerCase());

/** A row without an eventType is a kill / destruction from the parser, provided somebody is named in it. */
export function isCombatEvent(e: Pick<KillEvent, 'eventType' | 'killers' | 'victims'>): boolean {
  if (e.eventType) return COMBAT_TYPES.has(e.eventType);
  return known(e.victims).length > 0 || known(e.killers).length > 0;
}

/** News or history: anything older than this (a re-read Game.log, a late server copy) makes no sound and no notification. */
export const NEWS_MAX_AGE_MS = 5 * 60_000;
export const justHappened = (e: Pick<KillEvent, 'timestamp'>, now = Date.now()): boolean => now - Date.parse(e.timestamp) < NEWS_MAX_AGE_MS;

const isKnown = (v: string | undefined | null): v is string => !!v && !/^unknown/i.test(v);

/** "Stanton4 NewBabbage" -> "New Babbage". Nothing for a missing or unknown place. */
export function plainPlace(raw: string | undefined | null): string | undefined {
  const s = (shownPlace((raw ?? '').replace(/^OOC_/i, '')) ?? '').replace(/^(?:Stanton|Pyro|Nyx) ?\d[a-f]? +(?=\S)/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\bmicro Tech\b/g, 'microTech').replace(/(['’])S\b/g, '$1s').trim();
  return isKnown(s) && !/^\d+$/.test(s) && !/^RR /.test(s) ? s : undefined; // "RR MIC LEO" is a code, not a name
}

/** Whose law applies, not where it is: any real place says more. */
const isJurisdiction = (raw: string | undefined) => /\bjurisdiction$/i.test((raw ?? '').trim());

/**
 * The one quiet line for somebody else's death we know next to nothing about: "<name> died", "Death near New
 * Babbage". undefined = it has enough to be worth a card (the player's own deaths always do).
 */
export function quietDeathLine(e: KillEvent): string | undefined {
  if (e.isPlayerInvolved || !isDeathType(e) || e.killers.some(isKnown)) return undefined;
  if (e.deathType !== 'Unknown') return undefined;
  const who = e.victims.filter(isKnown).join(', ');
  const where = plainPlace(e.location);
  return who ? `${who} died${where ? ` near ${where}` : ''}` : where ? `Death near ${where}` : undefined;
}
const isDeathType = (e: KillEvent) => !e.eventType || COMBAT_TYPES.has(e.eventType);

/** "Collision Death", and simply "Death" when the game gives no cause. */
export function deathLabel(deathType: string | undefined): string {
  return deathType && deathType !== 'Unknown' ? `${deathType} Death` : 'Death';
}

// ------------------------------------------------------------------------------------------------
// Server event → client event
// ------------------------------------------------------------------------------------------------
type Data = Record<string, any>;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const sameName = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const humanize = (s: string) => {
  const t = s.replace(/[_.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : t;
};

function handles(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((p) => (typeof p === 'string' ? p : p?.handle)).filter((h): h is string => typeof h === 'string' && !!h);
}

type Activity = { eventType: GameEventType; description: string; fields?: Partial<KillEvent>; eventData?: Data };

/** Text and typed fields for a server event that is not a death. null = not a feed row for this client. */
function mapActivity(type: string, d: Data): Activity | null {
  const place = str(d.destination) ?? str(d.location);
  switch (type) {
    case 'shop_transaction': {
      const item = str(d.itemDisplayName) ?? (str(d.item) ? tidyItemCode(String(d.item)) : 'an item');
      const qty = (num(d.quantity) ?? 1) > 1 ? `${d.quantity} × ` : '';
      const shop = str(d.shopDisplayName) ?? str(d.shopName);
      const price = num(d.price);
      return {
        eventType: 'shop_transaction',
        description: `${d.action === 'rent' ? 'Rented' : 'Bought'} ${qty}${item}${shop ? ` at ${shop}` : ''}${price !== undefined ? ` for ${Math.round(price).toLocaleString('en-US')} ${str(d.currency) ?? 'UEC'}` : ''}`,
      };
    }
    case 'location_change': {
      const leave = d.action === 'leave';
      const zone = d.zoneType === 'monitored_space' ? 'monitored space' : place;
      return { eventType: 'location_change', description: `${leave ? 'Left' : 'Entered'} ${zone ?? 'a new area'}`, fields: { destination: str(d.destination) } };
    }
    case 'quantum_travel': {
      // Arrivals of other ships streamed nearby are sightings, not the player's travel.
      if (d.nearby === true || d.self === false) return null;
      const to = str(d.destination) && !/^\d+$/.test(String(d.destination)) ? ` to ${d.destination}` : '';
      const from = str(d.from) ? ` from ${d.from}` : '';
      const text =
        d.phase === 'arrived' ? `Quantum travel complete${from}${to}`
        : d.phase === 'obstructed' ? `Quantum travel blocked${to}: destination obstructed`
        : `Quantum route${from}${to}${from || to ? '' : ' planned'}`;
      return { eventType: 'quantum_travel', description: text, fields: { destination: to ? String(d.destination) : undefined } };
    }
    case 'mission_accepted':
    case 'mission_complete':
    case 'mission_failed':
    case 'mission_shared': {
      const verb = { mission_accepted: 'Accepted', mission_complete: 'Complete', mission_failed: 'Failed', mission_shared: 'Shared' }[type];
      const name = cleanTemplate(str(d.missionName) ?? '');
      return {
        eventType: type,
        description: name ? `Contract ${verb}: ${name}` : `Contract ${verb}`,
        fields: { missionName: name || undefined, missionNote: str(d.missionNote), missionId: str(d.missionId), missionOrganization: str(d.missionOrganization), missionType: str(d.missionType), missionDuration: num(d.duration) },
      };
    }
    case 'mission_ended': {
      // Since 5.0.205 this is the only record of a contract's end (the game dropped the "Contract Complete:" banner).
      // Where a complete / failed row exists too, the two share the MissionId and become one row (isSameMoment).
      const ended = d.missionState === 'completed' ? 'mission_complete' : d.missionState === 'failed' ? 'mission_failed' : null;
      return ended ? mapActivity(ended, d) : null;
    }
    case 'mission_objective': {
      const text = cleanTemplate(str(d.text) ?? '');
      const label = { new: 'New Objective', complete: 'Objective Complete', withdrawn: 'Objective Withdrawn' }[String(d.state)] ?? 'Objective';
      if (!text) return null;
      return {
        eventType: 'objective_update',
        description: `${label}: ${text}`,
        fields: { objectiveText: text, objectiveId: str(d.objectiveId), missionId: str(d.missionId) },
        eventData: { ...d, progress: d.state === 'active' || undefined, completed: d.state === 'complete' || undefined, withdrawn: d.state === 'withdrawn' || undefined },
      };
    }
    case 'party_event': {
      const who = str(d.partyMember);
      const fields = { partyMember: who };
      switch (d.action) {
        case 'invite': return { eventType: 'party_invite', description: `Party invite${who ? ` from ${who}` : ''}`, fields };
        case 'leave': return { eventType: 'party_leave', description: `${who ?? 'A member'} left the party`, fields };
        case 'disband': return { eventType: 'party_disband', description: 'Party disbanded' };
        case 'join': return { eventType: 'party_join', description: `${who ?? 'A member'} connected to party`, fields };
        default: return { eventType: 'session_event', description: d.action === 'created' ? 'Party created' : d.action === 'launch' ? 'Party launch' : 'Party update' };
      }
    }
    case 'voip_event': {
      const who = d.self === true ? 'You' : str(d.partyMember) ?? 'Someone';
      const ch = str(d.channelName);
      return { eventType: 'voip_channel', description: `${who} ${d.action === 'joined' ? 'joined' : 'left'} VOIP channel${ch ? ` "${ch}"` : ''}`, fields: { partyMember: str(d.partyMember), channelName: ch } };
    }
    case 'respawn': return { eventType: 'respawn', description: 'Respawned' };
    case 'player_login': return { eventType: 'session_event', description: 'Logged in' };
    case 'player_logout': return { eventType: 'session_event', description: 'Logged out' };
    case 'status_effect': return { eventType: 'status_effect', description: `Status effect: ${str(d.effect) ?? 'unknown'}` };
    case 'reward_earned': return { eventType: 'reward_earned', description: `Earned: ${str(d.reward) ?? 'a reward'}` };
    case 'emergency_services': return { eventType: 'emergency_services', description: 'Local Emergency Services are en route' };
    case 'hangar_event': {
      const text = d.action === 'ship_retrieved' ? `Ship delivered${str(d.hangar) ? ` to ${d.hangar}` : ''}` : d.action === 'queued' ? 'Joined the hangar queue' : 'ATC request completed';
      return { eventType: 'hangar', description: text };
    }
    case 'health_event': return { eventType: 'medical', description: 'Healed at a medical bed' };
    case 'telemetry_event': {
      if (d.telemetryType === 'player_downed') return { eventType: 'incapacitated', description: 'You were incapacitated' };
      const text = str(d.summary) ?? (str(d.telemetryType) ? humanize(d.telemetryType) : undefined);
      return text ? { eventType: 'activity', description: text } : null;
    }
    default:
      // A type added to the server after this client shipped: say what it is, never guess a death.
      return { eventType: 'activity', description: str(d.summary) ?? str(d.message) ?? (type ? humanize(type) : 'Activity') };
  }
}

function cleanTemplate(s: string): string {
  return s.replace(/~mission\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
}

/**
 * A server GameEvent as a feed event, or null when it has no row of its own. `username` is the signed-in
 * player: activity reported by somebody else (an org mate) names them.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function serverEventToClient(se: any, username: string | null): KillEvent | null {
  if (!se || typeof se !== 'object') return null;
  const d: Data = se.data && typeof se.data === 'object' ? se.data : {};
  const type = String(se.type ?? '').toLowerCase();
  const ts = se.timestamp ? new Date(se.timestamp) : new Date();
  const owner = str(d.playerHandle);
  const gameMode = d.gameMode === 'PU' || d.gameMode === 'AC' ? d.gameMode : 'Unknown';
  const base = {
    id: String(se.id || se.correlationId || `server_${Date.now()}`),
    ...(UUID.test(String(se.id)) ? { serverId: String(se.id) } : {}),
    timestamp: (Number.isNaN(ts.getTime()) ? new Date() : ts).toISOString(),
    location: str(d.location) ?? '',
    gameMode: gameMode as KillEvent['gameMode'],
    gameVersion: str(d.gameVersion),
    playerShip: str(d.playerShip),
    playerHandle: owner,
    isPlayerInvolved: false,
    data: d,
    metadata: se.category
      ? { category: { id: se.category.id || 'unknown', name: se.category.name || 'Unknown Category', icon: se.category.icon, color: se.category.color, priority: se.category.priority } }
      : {},
  };

  const isDeath = ['player_kill', 'vehicle_destruction', 'environmental_death', 'death'].includes(type);
  if (isDeath) {
    const killers = handles(d.killers);
    const victims = handles(d.victims);
    if (!known(killers).length && !known(victims).length && !plainPlace(d.location)) return null; // nobody, nowhere: nothing to say
    const specific = d.specificDeathType;
    const deathType = (DEATH_TYPES as readonly string[]).includes(specific)
      ? (specific as KillEvent['deathType'])
      : specific ? 'Unknown' : type === 'player_kill' ? 'Combat' : type === 'vehicle_destruction' ? 'Hard' : 'Unknown';
    const vehicle = str(d.vehicle);
    return {
      ...base,
      killers: killers.length ? killers : ['Unknown'],
      victims: victims.length ? victims : ['Unknown'],
      deathType,
      eventType: type === 'vehicle_destruction' ? 'vehicle_destruction' : type === 'player_kill' ? 'kill' : 'death',
      vehicleType: vehicle ?? 'Player',
      vehicleModel: vehicle ?? 'Player',
      weapon: str(d.weapon) ?? str(d.reason) ?? '',
      damageType: str(d.damageType) ?? str(d.reason) ?? '',
      eventDescription: '', // formatted by the event processor from the participants
      eventData: {
        correlationId: str(se.correlationId), vehicleId: str(d.vehicleId), reason: str(d.reason),
        ...Object.fromEntries(['aboard', 'collision', 'collisionWith', 'deathDetails', 'killedBy', 'pilotDied', 'deathContext', 'shipOwner', 'isNpcTarget', 'vehicleClass', 'driverName'].filter((k) => d[k]).map((k) => [k, d[k]])),
        // the owner was in the pilot seat: only a matching number is proof of it
        ...(d.driverGeid && d.driverGeid !== '0' && d.driverGeid === d.ownerGeid ? { ownerFlew: true } : {}),
      },
    };
  }

  const a = mapActivity(type, d);
  if (!a) return null;
  const mine = !owner || !username || sameName(owner, username);
  return {
    ...base,
    killers: [],
    victims: [],
    deathType: 'Unknown',
    eventType: a.eventType,
    visibility: d.visibility === 'public' ? 'public' : 'private',
    eventDescription: mine ? a.description : `${owner}: ${a.description}`,
    ...a.fields,
    eventData: { ...(a.eventData ?? d), correlationId: str(se.correlationId) },
  };
}

// ------------------------------------------------------------------------------------------------
// Same moment?
// ------------------------------------------------------------------------------------------------
/** How far apart two records of one moment may be. The server keeps the Game.log time, so this is small. */
export const MATCH_WINDOW_MS = 10_000;

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const actorOf = (e: KillEvent) => e.playerHandle || e.playerName;

/** Equal, or one side does not know. */
const agree = (a: unknown, b: unknown) => !norm(a) || !norm(b) || norm(a) === norm(b);

function objectiveState(e: KillEvent): string {
  const x = e.eventData ?? {};
  if (x.completed) return 'complete';
  if (x.withdrawn) return 'withdrawn';
  return 'open';
}

/** Same words. On the very same log line one side may have dropped a template ("Go to" / "Go to Location"). */
function sameObjectiveText(a: KillEvent, b: KillEvent, dt: number): boolean {
  if (norm(a.objectiveText) === norm(b.objectiveText)) return true;
  if (dt > 5) return false;
  const words = (e: KillEvent) => (e.objectiveText ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const [short, long] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  return short.length > 0 && short.every((w) => long.includes(w));
}

const qtPhase = (e: KillEvent) => {
  const p = String(e.eventData?.phase ?? '');
  return p === 'arrived' || p === 'obstructed' || p === 'calibration' || p === 'cancelled' ? p : 'plan';
};

const hangarAction = (e: KillEvent) => String(e.eventData?.action ?? '').replace('ship_retrieved', 'retrieved');

/** The ship's number: of the wreck itself, or of the destroyed ship a death line says somebody was thrown out of. */
function wreckOf(e: KillEvent): string | undefined {
  const own = e.eventData?.vehicleId ?? e.data?.vehicleId;
  if (own) return String(own);
  const d = e.eventData?.deathDetails ?? e.data?.deathDetails;
  return /destroyed vehicle/i.test(d?.reason ?? '') ? /_(\d{6,})$/.exec(d?.fromZone ?? '')?.[1] : undefined;
}

const deathDetailsOf = (e: KillEvent) => e.eventData?.deathDetails ?? e.data?.deathDetails;
/** The destroyed ship itself (its line, or a server copy of it), not a death line about somebody who was in it. */
const isWreck = (e: KillEvent) => !!e.eventData?.reason && e.eventType !== 'death' && e.eventType !== 'kill';
export const aboutWreck = (e: KillEvent) => isWreck(e) || /destroyed vehicle/i.test(deathDetailsOf(e)?.reason ?? '');
const shipClassOf = (e: KillEvent) =>
  norm(String(e.eventData?.vehicleClass ?? e.data?.vehicleClass ?? (isWreck(e) ? e.vehicleModel : deathDetailsOf(e)?.fromZone) ?? '').replace(/_\d{6,}$/, '')).replace(/^(player|unknown|npc)$/, '');
const isPilotName = (n: string | undefined): n is string => !!n && !/^(unknown( pilot)?|environment)$/i.test(n);
/** A wreck's victims are its owner (an NPC ship has none to name). */
const ownersIn = (e: KillEvent) => (e.eventData?.isNpcTarget ? [] : (e.victims ?? []).filter((n) => isPilotName(n) && n !== e.vehicleModel));
const ownerOf = (e: KillEvent) => norm((isWreck(e) ? ownersIn(e)[0] : undefined) ?? e.eventData?.shipOwner);
const peopleOf = (e: KillEvent) =>
  [...(e.eventData?.aboard ?? []).map((a: any) => a?.name), ...(e.eventData?.isNpcTarget ? [] : e.victims ?? []), e.eventData?.shipOwner].filter(isPilotName).map(norm);

/** Copies of other people's lines come without the ship's number: the ship's class, its owner and who was in it decide. */
function sameShip(a: KillEvent, b: KillEvent): boolean {
  if (shipClassOf(a) !== shipClassOf(b)) return false;
  const [oa, ob] = [ownerOf(a), ownerOf(b)];
  if (oa && ob) return oa === ob;
  if (a.eventData?.isNpcTarget || b.eventData?.isNpcTarget) return false;
  const inB = peopleOf(b);
  if (peopleOf(a).some((n) => inB.includes(n))) return true;
  const rodeIn = (e: KillEvent) => !!e.playerName && peopleOf(e).includes(norm(e.playerName));
  return (!oa && rodeIn(a)) || (!ob && rodeIn(b));
}

/** Everybody either copy puts aboard; a death known to one of them is known. */
function bothAboard(a: any[] = [], b: any[] = []) {
  const all = new Map<string, boolean>();
  for (const p of [...a, ...b]) if (p?.name) all.set(p.name, !!p.died || !!all.get(p.name));
  return [...all].map(([name, died]) => ({ name, died }));
}

const correlationIds = (e: KillEvent) => [e.id, e.eventData?.correlationId].filter((v): v is string => typeof v === 'string' && !!v);

/**
 * True when `a` and `b` describe the same moment of the same player. Two different things that happen in
 * the same second (an armistice zone and monitored space, two purchases) are NOT the same.
 */
export function isSameMoment(a: KillEvent, b: KillEvent): boolean {
  const idsB = correlationIds(b);
  if (correlationIds(a).some((id) => idsB.includes(id))) return true;

  const dt = Math.abs(Date.parse(a.timestamp) - Date.parse(b.timestamp));
  if (!(dt <= MATCH_WINDOW_MS)) return false;

  const combatA = isCombatEvent(a);
  if (combatA !== isCombatEvent(b)) return false;
  if (combatA) {
    const va = wreckOf(a);
    const vb = wreckOf(b);
    if (va && vb) return va === vb;
    if (aboutWreck(a) && aboutWreck(b) && shipClassOf(a) && shipClassOf(b)) return dt <= 5000 && sameShip(a, b);
    const victims = (e: KillEvent) => known(e.victims).sort().join('|');
    const killers = (e: KillEvent) => known(e.killers).filter((k) => k !== 'environment').sort().join('|');
    return victims(a) !== '' && victims(a) === victims(b) && agree(killers(a), killers(b))
      && (a.deathType === b.deathType || a.deathType === 'Unknown' || b.deathType === 'Unknown');
  }

  if (!a.eventType || a.eventType !== b.eventType) return false;
  if (!agree(actorOf(a), actorOf(b))) return false;
  const x = a.eventData ?? {};
  const y = b.eventData ?? {};
  switch (a.eventType) {
    case 'shop_transaction': // the request line's own time: buying the same thing twice stays two rows
      return dt <= 50 && norm(x.item) === norm(y.item) && Number(x.price) === Number(y.price) && agree(x.quantity, y.quantity);
    case 'location_change':
      return dt <= 1000 && agree(x.zoneType, y.zoneType) && agree(x.action, y.action) && agree(a.destination, b.destination);
    case 'quantum_travel':
      return qtPhase(a) === qtPhase(b) && dt <= (qtPhase(a) === 'plan' ? 2500 : 1000) && agree(qtTarget(a), qtTarget(b));
    case 'mission_accepted':
    case 'mission_complete':
    case 'mission_failed':
    case 'mission_shared':
      return dt <= 2000 && (a.missionId && b.missionId && !isNilUuid(a.missionId) ? a.missionId === b.missionId : agree(a.missionName, b.missionName));
    case 'objective_update':
      // "New Objective: X" and the tracker's "Objective: X" a moment later are one objective appearing.
      return objectiveState(a) === objectiveState(b) && dt <= 2000 && sameObjectiveText(a, b, dt);
    case 'party_join':
    case 'party_leave':
    case 'party_invite':
    case 'party_disband':
      return dt <= 2000 && agree(a.partyMember, b.partyMember);
    case 'voip_channel':
      return dt <= 2000 && agree(x.action, y.action) && agree(a.channelName, b.channelName) && agree(a.partyMember, b.partyMember);
    case 'hangar':
      return dt <= 1000 && hangarAction(a) === hangarAction(b) && agree(x.vehicleId, y.vehicleId);
    case 'status_effect': return dt <= 1000 && agree(x.effect, y.effect);
    case 'reward_earned': return dt <= 1000 && agree(x.reward, y.reward);
    case 'incapacitated': return dt <= 5000; // the server may keep the telemetry copy, a moment apart
    case 'medical':
    case 'emergency_services':
    case 'respawn':
      return dt <= 1000;
    default:
      return dt <= 1000 && a.eventDescription === b.eventDescription;
  }
}

const isNilUuid = (s: string) => /^0{8}-0{4}-/.test(s);
const qtTarget = (e: KillEvent) => e.eventData?.destinationId ?? e.eventData?.destinationRaw;

/** The feed event with everything both copies know. The row keeps `existing.id`, so the UI updates in place. */
export function mergeSameMoment(existing: KillEvent, incoming: KillEvent): KillEvent {
  const isLocal = (e: KillEvent) => !!e.metadata?.source?.local;
  // The local parse is the richer record of the player's own moment; the server's location can be stale.
  // The parser reporting the same event again knows more than it did the first time (where the pilot died).
  const newer = isLocal(incoming) && (!isLocal(existing) || existing.id === incoming.id);
  const [main, other] = newer ? [incoming, existing] : [existing, incoming];
  const out: any = { ...other };
  for (const [k, v] of Object.entries(main)) if (v !== undefined && v !== '' && v !== '-') out[k] = v;
  const people = (a: string[] = [], b: string[] = []) => {
    const all = [...new Set([...a, ...b])];
    // "Unknown pilot" is a placeholder too: a name learned later takes its place
    const named = all.filter((n) => !/^unknown( pilot)?$/i.test(n));
    return named.length ? named : all;
  };
  if (isCombatEvent(main)) {
    out.killers = people(main.killers, other.killers);
    out.victims = people(main.victims, other.victims);
  }
  // A death line's copy joining its wreck: the entry stays the ship's (its owner, its kind); who died is one of those aboard.
  const thrown: Array<{ name: string; died: boolean }> = [];
  const wrecks = [existing, incoming].filter(isWreck);
  const wreck = wrecks.length === 1 ? wrecks[0] : undefined;
  if (wreck) {
    const death = wreck === existing ? incoming : existing;
    for (const k of ['killers', 'victims', 'deathType', 'eventType', 'vehicleType', 'vehicleModel', 'vehicleId'] as const) out[k] = wreck[k];
    thrown.push(...(death.victims ?? []).filter(isPilotName).map((name) => ({ name, died: true })));
  } else if (wrecks.length === 2) {
    // two copies of the wreck: the owner this PC read from its own log, else the other's
    let fromOther = ownersIn(other);
    // the log says the ship is not the player's (it would name them): an older entry that did was wrong
    if (isLocal(main) && main.eventData?.ownerGeid) fromOther = fromOther.filter((n) => !sameName(n, main.playerName));
    const owners = ownersIn(main).length ? ownersIn(main) : fromOther;
    out.victims = owners.length ? owners : main.victims;
  }
  for (const w of wrecks) if (w.eventData?.pilotDied) thrown.push(...ownersIn(w).map((name) => ({ name, died: true })));
  // The place: this PC's own log, then the player's own copy, then anybody's; a corrected copy replaces its older self.
  if (isCombatEvent(main)) {
    const rank = (e: KillEvent) => (isLocal(e) ? 2 : sameName(e.playerHandle, e.playerName) ? 1 : 0);
    const later = rank(incoming) - rank(existing) || (main === incoming || (!!incoming.serverId && incoming.serverId === existing.serverId) ? 1 : -1);
    const [first, second] = later > 0 ? [incoming, existing] : [existing, incoming];
    const placed = [first, second].filter((e) => plainPlace(e.location));
    out.location = (placed.find((e) => !isJurisdiction(e.location)) ?? placed[0])?.location ?? out.location;
    if (rank(first) === 1) out.playerHandle = first.playerHandle;
  }
  // The server found the place this PC's log only carried on to be out of date: its word (a planet, a system or none) counts.
  const settled: any = [incoming, existing].find((e: any) => e.data?.placeSettled);
  if (settled) {
    out.location = settled.location;
    out.data = settled.data;
  }
  const s1 = existing.metadata?.source;
  const s2 = incoming.metadata?.source;
  out.id = existing.id;
  // the latest copy from the server: it can fold an earlier event of its own into a newer one
  if (incoming.serverId) out.serverId = incoming.serverId;
  if (wreck?.serverId) out.serverId = wreck.serverId; // the ship's page, not one passenger's
  out.eventData = { ...(other.eventData ?? {}), ...(main.eventData ?? {}), ...(wreck ? { reason: wreck.eventData!.reason } : {}) };
  const aboard = bothAboard(existing.eventData?.aboard, [...(incoming.eventData?.aboard ?? []), ...thrown]);
  if (aboard.length) out.eventData.aboard = aboard;
  if (isCombatEvent(main) && out.eventData.reason) {
    const me = out.playerName || out.playerHandle || '';
    out.eventDescription = shipWords(me, out.killers, out.victims, shipLabel(out.vehicleType, out.vehicleModel), out.eventData) ?? out.eventDescription;
  }
  // Selecting a quantum target and the route that follows it are one plan: keep the fuller wording.
  if (main.eventType === 'quantum_travel' && qtPhase(main) === 'plan') {
    const fuller = incoming.eventDescription.length > existing.eventDescription.length ? incoming : existing;
    out.eventDescription = fuller.eventDescription;
    out.destination = fuller.destination ?? out.destination;
    if (fuller.eventData) out.eventData = { ...out.eventData, ...fuller.eventData };
  }
  out.metadata = {
    ...(other.metadata ?? {}), ...(main.metadata ?? {}),
    source: { server: !!(s1?.server || s2?.server), local: !!(s1?.local || s2?.local), external: !!(s1?.external || s2?.external) && !(s1?.local || s2?.local) },
    ...(existing.id !== incoming.id || existing.metadata?.mergedFrom
      ? { mergedFrom: [...new Set([...(existing.metadata?.mergedFrom ?? []), ...(existing.id !== incoming.id ? [incoming.id, ...(incoming.metadata?.mergedFrom ?? [])] : [])])] }
      : {}),
  };
  return out as KillEvent;
}

// ------------------------------------------------------------------------------------------------
// Sound
// ------------------------------------------------------------------------------------------------
export type SoundKey = keyof SoundPreferences['eventSounds'];

const sound = (path: string, volume: number, type: 'default' | 'none' = 'default') => ({ type, path, volume });

/** One place for every sound setting: label, and what it is until the player changes it. */
export const SOUND_SETTINGS: Record<SoundKey, { label: string; default: ReturnType<typeof sound> }> = {
  vehicleDestruction: { label: 'Vehicle Destruction', default: sound('clean_pop', 0.6) },
  crash: { label: 'Vehicle Crash', default: sound('metallic_din_2', 0.7) },
  playerKill: { label: 'Player Kill', default: sound('metallic_din_1', 0.5) },
  npcKill: { label: 'NPC Kill', default: sound('metallic_din_npc', 0.4) },
  playerDeath: { label: 'Your Death', default: sound('cranial_snap', 0.8) },
  missionComplete: { label: 'Mission Complete', default: sound('crispy_ping_1', 0.5) },
  missionAccepted: { label: 'Mission Accepted', default: sound('crispy_ping_2', 0.3) },
  partyJoin: { label: 'Party Join, Invite', default: sound('arcade_pop', 0.3) },
  partyLeave: { label: 'Party Leave', default: sound('arcade_pop', 0.2) },
  purchase: { label: 'Purchases', default: sound('arcade_pop', 0.2, 'none') },
  location: { label: 'Places and Zones', default: sound('arcade_pop', 0.2, 'none') },
  quantum: { label: 'Quantum Travel', default: sound('arcade_pop', 0.2, 'none') },
  objective: { label: 'Objectives', default: sound('crispy_ping_2', 0.2, 'none') },
  other: { label: 'Everything Else', default: sound('arcade_pop', 0.2, 'none') },
};

/** The player's settings with anything missing (a sound added by an update) filled in. Their choices stay. */
export function withAllSounds(p: SoundPreferences): SoundPreferences {
  const eventSounds = Object.fromEntries(
    Object.entries(SOUND_SETTINGS).map(([k, s]) => {
      const stored = { ...s.default, ...((p.eventSounds as any)?.[k] ?? {}) };
      // Installs from before August 2025 still name a sound file that no longer ships.
      if (stored.path?.startsWith('kill-event')) stored.path = s.default.path;
      return [k, stored];
    }),
  ) as SoundPreferences['eventSounds'];
  return { ...p, eventSounds };
}

/**
 * Which sound setting an event uses; null = it never makes a sound. Only a real kill, death or ship loss
 * falls through to the combat sounds, so a new kind of row can never ring as a kill.
 */
export function soundKeyFor(e: KillEvent, ctx: { username: string | null; hasNpc: boolean }): SoundKey | null {
  // Somebody else's contract or party is not the player's news.
  if (!isCombatEvent(e) && !e.isPlayerInvolved) return null;
  if (quietDeathLine(e)) return null;
  switch (e.eventType) {
    case 'mission_complete': return 'missionComplete';
    case 'mission_accepted': return 'missionAccepted';
    case 'party_join':
    case 'party_invite': return 'partyJoin';
    case 'party_leave':
    case 'party_disband': return 'partyLeave';
    case 'shop_transaction':
    case 'funds_transfer': return 'purchase';
    case 'location_change': return 'location';
    case 'quantum_travel': return 'quantum';
    case 'objective_update': return 'objective';
  }
  if (!isCombatEvent(e)) return 'other';
  const has = (list: string[] | undefined) => (list ?? []).some((n) => sameName(n, ctx.username));
  if (e.deathType === 'Crash' || e.damageType === 'Crash') return 'crash';
  if (has(e.victims)) return 'playerDeath';
  if (e.vehicleType && e.vehicleType !== 'Player') return 'vehicleDestruction';
  if (has(e.killers)) return ctx.hasNpc ? 'npcKill' : 'playerKill';
  return 'playerKill'; // somebody else's kill, as before; "None" in the sound settings turns it off
}
