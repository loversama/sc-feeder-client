/**
 * What the event details window says, from the same pieces as the feed row: who, what happened, where.
 * Pure. What the game did not say has no row.
 */
import { nameNote } from './name-note';
import type { KillEvent } from './types';
import { deathLabel, isCombatEvent, plainPlace } from './feed-events';
import { feedRow, formatDuration, formatMoney, type FeedKind, type PlaceRef } from './feed-view';
import { placeLabel } from './place-label';
import { missionId, type WikiAsk } from './wiki-names';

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
  /** Website pages of this NPC and of the ship they flew. */
  page?: string;
  shipPage?: string;
};
export type DetailFact = { label: string; value: string; places?: PlaceRef[]; to?: string };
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
export type DetailOptions = {
  me?: string | null;
  name: (id: string) => string;
  isNpc: (id: string) => boolean;
  /** The website page of a ship or item class, or of an NPC name; nothing = plain text. */
  page?: (kind: 'ship' | 'npc' | 'item' | 'mission' | 'blueprint' | 'blueprintName', id: string) => string | undefined;
};

/** What to ask pages for: the ships, the item, the NPCs and the mission this event names. */
export function eventAsks(e: KillEvent, o: Pick<DetailOptions, 'name' | 'isNpc'>): WikiAsk[] {
  const x = e as KillEvent & Record<string, any>;
  const ids = (kind: 'ship' | 'item', ...v: unknown[]) => v.filter(known).map((id) => ({ kind, id }));
  return [
    ...ids('ship', e.vehicleType, x.attackerShip),
    ...ids('item', e.weapon, e.eventData?.item),
    ...[...e.killers, ...e.victims].filter((id) => known(id) && o.isNpc(id)).map((id) => ({ kind: 'npc' as const, id: o.name(id) })),
    ...[missionId(e), likelyFromId(e)].filter(known).map((id) => ({ kind: 'mission' as const, id })),
    ...blueprintAsk(e),
  ];
}
const linked = (label: string, value: unknown, to: string | undefined): DetailFact[] => fact(label, value).map((f) => (to ? { ...f, to } : f));
/** The mission a reward probably came from (the server's guess). */
const likelyFromId = (e: KillEvent) => {
  const x = e as KillEvent & Record<string, any>;
  const from = x.eventData?.likelyFrom ?? x.data?.likelyFrom;
  return str(from?.canonicalId ?? from?.id);
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** A blueprint reward: by its key, or by its name where the game gave no key. */
function blueprintAsk(e: KillEvent): WikiAsk[] {
  const x = e as KillEvent & Record<string, any>;
  if (x.eventData?.kind !== 'blueprint') return [];
  const key = str(x.eventData.blueprintKey ?? x.data?.blueprintKey);
  const name = str(x.eventData.reward ?? x.eventData.name);
  return key ? [{ kind: 'blueprint', id: key }] : name ? [{ kind: 'blueprintName', id: name }] : [];
}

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

/** The log's sentence with the ship's shown name instead of the maker code, unless it is just the title again. */
function ownSentence(e: KillEvent, title: string, shipId: string | undefined, ship: string | undefined): string | undefined {
  let text = known(e.eventDescription) ? e.eventDescription! : '';
  for (const id of [e.vehicleModel, shipId]) {
    const internal = id?.replace(/_\d+$/, '');
    if (ship && internal?.includes('_')) text = text.split(internal.replace(/_/g, ' ')).join(ship);
  }
  return text && text !== title ? text : undefined;
}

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
      ...(npc && o.page?.('npc', o.name(id)) ? { page: o.page('npc', o.name(id)) } : {}),
      ...(side === 'attacker' && first && known(x.attackerShip) ? { ship: o.name(x.attackerShip), ...(o.page?.('ship', x.attackerShip) ? { shipPage: o.page('ship', x.attackerShip) } : {}) } : {}),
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
  const facts = [
    ...linked('Ship', ship, shipId ? o.page?.('ship', shipId) : undefined),
    ...linked('Cause', cause, e.weapon && cause === spaced(e.weapon) ? o.page?.('item', e.weapon) : undefined),
    ...linked('Weapon', lost && weapon === e.deathType ? undefined : cause === spaced(e.weapon ?? '') ? undefined : weapon, e.weapon ? o.page?.('item', e.weapon) : undefined),
  ];
  const description = ownSentence(e, title, shipId, ship);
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
    const d = e as KillEvent & Record<string, any>;
    const link = x.missionLink ?? d.data?.missionLink;
    const to = missionId(e) ? o.page?.('mission', missionId(e)) : undefined;
    const title = nameNote(link?.title);
    if (to) facts.unshift({ label: 'Mission', value: e.missionName || title.name || 'Mission page', to });
    facts.push(...fact('Reward', e.missionNote ?? row.note));
  } else if (e.eventType === 'quantum_travel') {
    section = 'Trip';
    facts = [
      ...placeFact('From', x.from),
      ...placeFact('To', x.to ?? e.destination ?? x.destination),
      ...fact('Trip time', formatDuration(x.durationSec ?? x.tripDurationSec)),
      ...fact('Fuel', typeof (x.fuel ?? x.fuelEstimate) === 'number' ? Math.round(x.fuel ?? x.fuelEstimate).toLocaleString('en-US') : undefined),
    ];
  } else if (e.eventType === 'reward_earned') {
    section = 'Reward';
    const d = e as KillEvent & Record<string, any>;
    const from = x.likelyFrom ?? d.data?.likelyFrom;
    facts = [
      ...linked(x.kind === 'blueprint' ? 'Blueprint' : 'Reward', x.reward ?? x.name, blueprintAsk(e).map((a) => o.page?.(a.kind as 'blueprint', a.id))[0]),
      // the server's guess, said as one
      ...(from?.inferred === true ? linked('Likely from', nameNote(from.title ?? from.missionName ?? from.name).name || undefined, o.page?.('mission', likelyFromId(e))) : []),
    ];
  } else if (row.kind === 'purchase') {
    section = 'Purchase';
    const item = typeof x.item === 'string' ? o.page?.('item', x.item) : undefined;
    facts = [...(item ? linked('Item', x.itemName ?? o.name(x.item), item) : []), ...fact('Amount', typeof x.price === 'number' ? formatMoney(x.price, typeof x.currency === 'string' ? x.currency : undefined) : row.amount), ...fact('Quantity', typeof x.quantity === 'number' ? String(x.quantity) : undefined)];
  }
  if (row.by) facts.unshift({ label: 'Player', value: row.by });
  // The row's own second line says what the facts below say: only without them.
  const lead = facts.length || !row.detail ? undefined : row.detail;
  return {
    label: KIND_LABEL[row.kind], tone: row.tone, title: row.title, lead, people: [],
    sections: facts.length ? [{ title: section, facts }] : [],
  };
}
