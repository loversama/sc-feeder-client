/**
 * What the event details window says, from the same pieces as the feed row: who, what happened, where.
 * Pure. What the game did not say has no row.
 */
import type { KillEvent } from './types';
import { deathLabel, isCombatEvent, plainPlace } from './feed-events';
import { feedRow, formatDuration, formatMoney, type FeedKind, type PlaceRef } from './feed-view';
import { placeLabel } from './place-label';

export type DetailPerson = {
  role: 'Attacker' | 'Caused by' | 'Pilot' | 'Owner' | 'Killed' | 'Died';
  id: string;
  name: string;
  npc: boolean;
  you: boolean;
  /** RSI profile page, for players only. */
  profile?: string;
  avatar?: string;
  org?: string;
  orgSid?: string;
  affiliated?: string[];
  enlisted?: string;
  record?: string;
  ship?: string;
};
export type DetailFact = { label: string; value: string; places?: PlaceRef[] };
export type DetailSection = { title: string; facts: DetailFact[] };
export type EventDetails = {
  label: string;
  tone: 'bad' | 'good' | 'neutral';
  title: string;
  lead?: string;
  place?: { text: string; id?: string };
  mode?: string;
  private: boolean;
  people: DetailPerson[];
  sections: DetailSection[];
};
export type DetailOptions = { me?: string | null; name: (id: string) => string; isNpc: (id: string) => boolean };

const KIND_LABEL: Record<FeedKind, string> = {
  purchase: 'Money', place: 'Arrival', zone: 'Zone', jurisdiction: 'Jurisdiction', quantum: 'Quantum travel', contract: 'Contract', objective: 'Objective', party: 'Party', voice: 'Voice',
  death: 'Death', hangar: 'Hangar', medical: 'Medical', downed: 'Downed', loadout: 'Gear', reward: 'Reward', status: 'Status', rescue: 'Rescue', session: 'Session', activity: 'Activity',
};

const known = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v !== '-' && !/^unknown/i.test(v);
const spaced = (s: string) => s.replace(/[_.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const place = (raw: unknown) => {
  if (typeof raw !== 'string' || !raw) return undefined;
  const l = placeLabel(raw);
  const text = l?.text ?? plainPlace(raw);
  return text ? { text, ...(l?.id ? { id: l.id } : {}) } : undefined;
};
const fact = (label: string, value: unknown): DetailFact[] => (known(value) ? [{ label, value }] : []);
const placeFact = (label: string, raw: unknown): DetailFact[] => {
  const p = place(raw);
  return p ? [{ label, value: p.text, ...(p.id ? { places: [{ text: p.text, id: p.id }] } : {}) }] : [];
};

export function eventDetails(e: KillEvent, o: DetailOptions): EventDetails {
  const base = { mode: e.gameMode && e.gameMode !== 'Unknown' ? e.gameMode : undefined, private: e.visibility === 'private', place: place(e.location) };
  return isCombatEvent(e) ? { ...base, ...combat(e, o) } : { ...base, ...activity(e, o) };
}

type Body = Pick<EventDetails, 'label' | 'tone' | 'title' | 'lead' | 'people' | 'sections'>;

function combat(e: KillEvent, o: DetailOptions): Body {
  const x = e as KillEvent & Record<string, any>;
  const victims = e.victims.filter(known);
  const killers = e.killers.filter((k) => known(k) && k !== 'Environment' && !victims.includes(k));
  const shipId = e.vehicleType && e.vehicleType !== 'Player' && known(e.vehicleType) ? e.vehicleType : undefined;
  const ship = shipId ? o.name(shipId) : undefined;
  // The log's own destruction lines carry no eventType: a named ship makes it a ship loss.
  const lost = e.eventType === 'vehicle_destruction' || (!e.eventType && !!shipId);

  const person = (role: DetailPerson['role'], id: string, side: 'attacker' | 'victim', first: boolean): DetailPerson => {
    const npc = o.isNpc(id);
    // What was looked up belongs to the first name of each side.
    const found = (key: string) => (first && !npc && known(x[`${side}${key}`]) ? (x[`${side}${key}`] as string) : undefined);
    const affiliated: unknown = first && !npc ? x[`${side}AffiliatedOrgs`] : undefined;
    return {
      role, id, name: o.name(id), npc,
      you: !!o.me && id.toLowerCase() === o.me.toLowerCase(),
      profile: !npc && /^[A-Za-z0-9_-]{3,60}$/.test(id) && !/_\d{6,}$/.test(id) ? `https://robertsspaceindustries.com/citizens/${id}` : undefined,
      avatar: found('PfpUrl'), org: found('Org'), orgSid: found('OrgSid'), enlisted: found('Enlisted'), record: found('RsiRecord'),
      ...(Array.isArray(affiliated) && affiliated.filter(known).length ? { affiliated: affiliated.filter(known) as string[] } : {}),
      ...(side === 'attacker' && first && known(x.attackerShip) ? { ship: o.name(x.attackerShip) } : {}),
    };
  };
  const victimRole = lost ? 'Owner' : shipId ? 'Pilot' : killers.length ? 'Killed' : 'Died';
  const people = [
    ...killers.map((id, i) => person(e.eventType === 'kill' ? 'Attacker' : 'Caused by', id, 'attacker', i === 0)),
    ...victims.map((id, i) => person(victimRole, id, 'victim', i === 0)),
  ];

  // A victim that is an entity id is the ship itself.
  const isShip = (id: string) => /_\d{6,}$/.test(id) || id === e.vehicleId;
  const who = victims.map((v) => (isShip(v) ? (ship ?? o.name(v)) : o.name(v))).join(' and ');
  const by = killers.map(o.name).join(' and ');
  let title: string;
  if (lost) {
    const what = ship ?? 'ship';
    const owner = victims.filter((v) => !isShip(v)).map(o.name).join(' and ');
    const subject = owner ? `${owner}'s ${what}` : ship ?? (who || 'A ship');
    title = `${subject} ${e.deathType === 'Crash' || e.deathType === 'Collision' ? 'crashed' : 'was destroyed'}`;
  } else if (by && who) title = `${by} killed ${who}`;
  else title = who ? `${who} died` : by ? `${by} got a kill` : 'Somebody died';

  const weapon = known(e.weapon) && e.weapon !== 'Collision' && e.weapon !== e.deathType ? o.name(e.weapon) : undefined;
  const cause = known(e.damageType) && e.damageType !== e.weapon ? spaced(e.damageType) : lost && known(e.weapon) ? spaced(e.weapon) : undefined;
  const facts = [...fact('Ship', ship), ...fact('Cause', cause), ...fact('Weapon', lost && weapon === e.deathType ? undefined : cause === spaced(e.weapon ?? '') ? undefined : weapon)];
  const description = known(e.eventDescription) && e.eventDescription !== title ? e.eventDescription : undefined;
  return { label: deathLabel(e.deathType), tone: 'bad', title, lead: description, people, sections: facts.length ? [{ title: 'What happened', facts }] : [] };
}

const STATUS: Record<string, string> = { mission_accepted: 'Accepted', mission_complete: 'Complete', mission_failed: 'Failed', mission_shared: 'Shared with you' };

function activity(e: KillEvent, o: DetailOptions): Body {
  const x = (e.eventData ?? {}) as Record<string, any>;
  const row = feedRow(e, o.me)!;
  let section = 'What happened';
  let facts: DetailFact[] = [];
  if (e.eventType && STATUS[e.eventType]) {
    section = 'Contract';
    facts = [
      ...fact('Status', STATUS[e.eventType]),
      ...fact('Given by', e.missionOrganization && spaced(e.missionOrganization)),
      ...fact('Kind', e.missionCategory && capital(spaced(String(e.missionCategory)))),
      ...fact('Took', formatDuration(e.missionDuration)),
    ];
  } else if (e.eventType === 'quantum_travel') {
    section = 'Trip';
    facts = [
      ...placeFact('From', x.from),
      ...placeFact('To', x.to ?? e.destination ?? x.destination),
      ...fact('Trip time', formatDuration(x.durationSec ?? x.tripDurationSec)),
      ...fact('Fuel', typeof (x.fuel ?? x.fuelEstimate) === 'number' ? Math.round(x.fuel ?? x.fuelEstimate).toLocaleString('en-US') : undefined),
    ];
  } else if (row.kind === 'purchase') {
    section = 'Purchase';
    facts = [...fact('Amount', typeof x.price === 'number' ? formatMoney(x.price, typeof x.currency === 'string' ? x.currency : undefined) : row.amount), ...fact('Quantity', typeof x.quantity === 'number' ? String(x.quantity) : undefined)];
  }
  if (row.by) facts.unshift({ label: 'Player', value: row.by });
  // The row's own second line says what the facts below say: only without them.
  const lead = facts.length || !row.detail ? undefined : row.detail;
  return {
    label: KIND_LABEL[row.kind], tone: row.tone, title: row.title, lead, people: [],
    sections: facts.length ? [{ title: section, facts }] : [],
  };
}
