/**
 * What a feed row says: one title, one line under it, an optional amount. Pure, so every kind of row can be
 * tested, and the feed only has to draw it. Kills and deaths keep their own card (see KillFeed.vue).
 */
import { plainMission } from './plain-mission';
import type { KillEvent } from './types';
import { isCombatEvent, plainPlace, quietDeathLine } from './feed-events';
import { placeLabel, shopLabel } from './place-label';
import { tidyItemCode } from './item-names';
import { shownPlace } from './game-names';
import { missionId, type NameRef } from './wiki-names';

export type FeedKind =
  | 'purchase' | 'place' | 'zone' | 'jurisdiction' | 'quantum' | 'contract' | 'objective' | 'party' | 'voice'
  | 'death' | 'hangar' | 'medical' | 'downed' | 'loadout' | 'reward' | 'status' | 'rescue' | 'session' | 'activity';

export type RowTone = 'neutral' | 'good' | 'bad';
/** `places`: names inside title / detail that are places, with their map id, so the feed can link them. `by`: whose event it is, when not the user's own (already in `detail`). */
export type PlaceRef = { text: string; id: string };
export type FeedRow = { kind: FeedKind; title: string; detail: string; amount?: string; tone: RowTone; places?: PlaceRef[]; by?: string; names?: NameRef[]; note?: string };

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const named = (v: unknown) => { const s = str(v); return s && !/^\d+$/.test(s) ? placeLabel(s)?.text ?? shownPlace(s) : undefined; };
/** A real player's handle, from the game's own party, transfer and channel lines. */
const player = (name: unknown): NameRef[] => { const n = str(name); return n ? [{ text: n, kind: 'player', id: n }] : []; };
const join = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(' · ');

/** The game logs "UEC"; players know it as aUEC. */
export const formatMoney = (n: number, currency = 'UEC') => `${Math.round(n).toLocaleString('en-US')} ${/^uec$/i.test(currency) ? 'aUEC' : currency}`;

export function formatDuration(sec: number | undefined): string | undefined {
  if (sec === undefined || sec < 0) return undefined;
  const m = Math.floor(sec / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m ? `${m}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`;
}

const MISSION_VERB: Record<string, string> = { mission_accepted: 'Contract accepted', mission_complete: 'Contract complete', mission_failed: 'Contract failed', mission_shared: 'Contract shared with you' };

/** The row for an event, or null for a kill / death. `who` is prefixed when the event is another player's. */
export function feedRow(e: KillEvent, me?: string | null): FeedRow | null {
  const quiet = quietDeathLine(e);
  if (quiet) return withPlaces({ kind: 'death', title: quiet, detail: '', tone: 'neutral' }, [plainPlace(e.location)]);
  if (isCombatEvent(e)) return null;
  const row = describe(plainMission(e));
  const owner = e.playerHandle;
  const mine = e.metadata?.source?.local || !owner || !me || owner.toLowerCase() === me.toLowerCase();
  if (mine) return row;
  const by = e.metadata?.sharedVia ? `${owner} (${e.metadata.sharedVia})` : owner;
  // a VOIDLOG user's own handle: who shared it
  return { ...row, by, detail: join(by, row.detail), names: [...(row.names ?? []), { text: owner, kind: 'player', id: owner, ...(e.metadata?.sharedVia ? { proven: true } : {}) }] };
}

/** Links the given texts where they name a place we know. */
function withPlaces(row: FeedRow, texts: Array<string | undefined>): FeedRow {
  const places = texts.flatMap((text) => {
    const shown = text?.replace(/^Near /, '').split(',')[0]; // "New Babbage, microTech" links as New Babbage
    const id = placeLabel(shown)?.id;
    return id && shown && (row.title.includes(shown) || row.detail.includes(shown)) ? [{ text: shown, id }] : [];
  });
  return places.length ? { ...row, places } : row;
}

function describe(e: KillEvent): FeedRow {
  const x = (e.eventData ?? {}) as Record<string, any>;
  const row = (kind: FeedKind, title: string, detail = '', more: Partial<FeedRow> = {}): FeedRow => ({ kind, title, detail, tone: 'neutral', ...more });
  switch (e.eventType) {
    case 'shop_transaction': {
      const name = str(x.itemName) ?? str(x.itemDisplayName) ?? (str(x.item) ? tidyItemCode(x.item) : 'Unknown item');
      const qty = num(x.quantity) ?? 1;
      const price = num(x.price);
      const each = price !== undefined && qty > 1 ? `${formatMoney(price / qty, '').trim()} each` : undefined;
      const shop = shopLabel(x.shopName ?? x.shopDisplayName);
      if (x.commodity) {
        // Cargo kiosk: the game logs no success line, so these say so.
        const scu = num(x.quantity);
        const sold = x.action === 'sell';
        const title = `${sold ? 'Sold' : 'Bought'} cargo${scu ? ` (${scu} SCU)` : ''}`;
        return withPlaces(row('purchase', title, join(shop.text, x.confirmed === false ? 'not confirmed by the game' : undefined), { amount: price !== undefined ? `${sold ? '+' : ''}${formatMoney(price, str(x.currency))}` : undefined, tone: sold ? 'good' : 'neutral' }), [shop.at]);
      }
      const title = `${x.action === 'rent' ? 'Rented' : 'Bought'} ${qty > 1 ? `${qty} × ` : ''}${name}`;
      const item = str(x.item);
      return withPlaces(row('purchase', title, join(shop.text, each), { amount: price !== undefined ? formatMoney(price, str(x.currency)) : undefined, ...(item ? { names: [{ text: name, kind: 'item', id: item }] } : {}) }), [shop.at]);
    }
    case 'funds_transfer': {
      const amount = num(x.amount);
      const to = str(x.to);
      return row('purchase', `Sent aUEC${to ? ` to ${to}` : ''}`, 'Transfer', { amount: amount !== undefined ? formatMoney(amount, str(x.currency)) : undefined, ...(to ? { names: player(to) } : {}) });
    }
    case 'location_change': {
      const leave = x.action === 'leave';
      if (x.zoneType === 'inventory_location') {
        const here = placeLabel(x.raw) ?? placeLabel(e.location);
        const from = named(x.from);
        const there = here?.text ?? plainPlace(e.location) ?? 'Somewhere new';
        return withPlaces(row('place', from ? `Arrived at ${there}` : `At ${there}`, from ? `From ${from}` : ''), [here?.text, from]);
      }
      if (x.zoneType === 'armistice') return row('zone', 'Armistice zone', leave ? 'Left: weapons are live' : 'Entered: no combat');
      if (x.zoneType === 'monitored_space') return row('zone', 'Monitored space', leave ? 'Left: crimes go unreported' : 'Entered: crimes are reported');
      if (x.zoneType === 'private_property') return row('zone', 'Private property', leave ? 'Left' : 'Entered');
      const name = (str(e.destination) ?? e.eventDescription.replace(/^(Entered|Left)\s+/, '')).replace(/\s+Jurisdiction$/i, '');
      return withPlaces(row('jurisdiction', `${name || 'New'} jurisdiction`, leave ? 'Left' : 'Entered'), [name.replace(/ (Dynamics|Industries)$/, '')]);
    }
    case 'quantum_travel': {
      const to = named(x.to) ?? named(e.destination) ?? named(x.destination);
      const from = named(x.from);
      const took = formatDuration(num(x.durationSec) ?? num(x.tripDurationSec));
      const linked = (r: FeedRow) => withPlaces(r, [to, from]);
      if (x.phase === 'arrived') return linked(row('quantum', to ? `Arrived at ${to}` : 'Quantum travel complete', join(from && `From ${from}`, took && `${took} trip`) || 'Arrived'));
      if (x.phase === 'calibration') return row('quantum', 'Quantum calibration', x.done ? `${str(x.by) ?? 'Crew'} calibrated the jump` : `${str(x.by) ?? 'Crew'} ${x.self ? 'are' : 'is'} calibrating`);
      if (x.phase === 'cancelled') return linked(row('quantum', to ? `Route to ${to} cancelled` : 'Quantum route cancelled', 'No new destination set'));
      if (x.phase === 'obstructed') return linked(row('quantum', to ? `Route to ${to} blocked` : 'Quantum route blocked', 'Something is in the way', { tone: 'bad' }));
      const fuel = num(x.fuel) ?? num(x.fuelEstimate);
      return linked(row('quantum', to ? `Course set for ${to}` : 'Quantum course set', join(from && `From ${from}`, fuel ? `${Math.round(fuel).toLocaleString('en-US')} fuel` : undefined) || 'Route planned'));
    }
    case 'mission_accepted':
    case 'mission_complete':
    case 'mission_failed':
    case 'mission_shared': {
      const mission = missionId(e);
      return row('contract', e.missionName || 'Contract', join(MISSION_VERB[e.eventType], formatDuration(e.missionDuration)), {
        ...(e.missionNote ? { note: e.missionNote } : {}),
        ...(mission && e.missionName ? { names: [{ text: e.missionName, kind: 'mission', id: mission }] } : {}),
        tone: e.eventType === 'mission_complete' ? 'good' : e.eventType === 'mission_failed' ? 'bad' : 'neutral',
      });
    }
    case 'objective_update':
      return row('objective', e.objectiveText || 'Objective', x.completed ? 'Objective complete' : x.withdrawn ? 'Objective withdrawn' : 'New objective', { tone: x.completed ? 'good' : 'neutral', ...(e.missionNote ? { note: e.missionNote } : {}) });
    case 'party_join': return row('party', e.partyMember || 'Party member', 'Joined the party', { names: player(e.partyMember) });
    case 'party_leave': return row('party', e.partyMember || 'Party member', 'Left the party', { names: player(e.partyMember) });
    case 'party_invite': return row('party', e.partyMember || 'Party invite', 'Invited you to a party', { names: player(e.partyMember) });
    case 'party_disband': return row('party', 'Party disbanded');
    case 'voip_channel': {
      const ship = str(x.shipName);
      const who = x.self ? 'You' : e.partyMember || 'Someone';
      const joined = x.action === 'joined';
      return row('voice', ship ? `${ship} channel` : e.channelName || 'Voice channel', `${who} ${joined ? 'joined' : 'left'}`, x.self ? {} : { names: player(e.partyMember) });
    }
    case 'hangar': {
      if (x.action === 'queued') return row('hangar', 'Hangar queue', 'Waiting for a hangar');
      if (x.action === 'retrieved' || x.action === 'ship_retrieved') return row('hangar', 'Ship delivered', str(x.hangar) ? `To the ${x.hangar}` : 'To the hangar');
      if (x.action === 'refuel_accepted') return row('hangar', 'Refuel', 'Request accepted');
      if (x.action === 'insurance_claim') return row('hangar', 'Insurance claim', x.expedited ? 'Filed, expedited' : 'Filed');
      return row('hangar', 'Hangar doors', 'Air traffic control cleared your request');
    }
    case 'medical': return row('medical', 'Medical bed', 'Healed', { tone: 'good' });
    case 'incapacitated': return row('downed', 'You are down', 'Incapacitated, waiting for a medic', { tone: 'bad' });
    case 'emergency_services': return row('rescue', 'Emergency services', 'On the way');
    case 'loadout': {
      const n = num(x.items) ?? 0;
      return row('loadout', 'Gear changed', n ? `${n} ${n === 1 ? 'item' : 'items'} attached` : '');
    }
    case 'reward_earned': {
      const name = str(x.reward);
      const key = str(x.blueprintKey ?? (e as KillEvent & Record<string, any>).data?.blueprintKey);
      return row('reward', name ?? 'Reward', x.kind === 'blueprint' ? 'Blueprint received' : 'Earned', { tone: 'good', ...(name && x.kind === 'blueprint' ? { names: [{ text: name, ...(key ? { kind: 'blueprint' as const, id: key } : { kind: 'blueprintName' as const, id: name }) }] } : {}) });
    }
    case 'status_effect': return row('status', str(x.effect) ?? 'Status effect', 'You are affected', { tone: 'bad' });
    case 'ship_bump': return row('status', e.eventDescription || 'Your ship hit something');
    case 'respawn': return row('medical', 'Respawned', named(e.location) ?? '');
    case 'session_event': return row('session', e.eventDescription || 'Session');
    default: return row('activity', e.eventDescription || 'Activity');
  }
}

// ------------------------------------------------------------------------------------------------
// Runs of small events
// ------------------------------------------------------------------------------------------------
/** Kinds that come in bursts and mean little one by one. */
const GROUPED = new Set<FeedKind>(['zone', 'jurisdiction', 'loadout', 'objective', 'purchase', 'voice']);
const groupKey = (k: FeedKind) => (k === 'jurisdiction' ? 'zone' : k);
const GROUP_GAP_MS = 10 * 60_000;
/** Purchases fold when they are from one shop in one currency. */
const basket = (e: KillEvent) => `${e.eventData?.shopName ?? e.eventData?.shopDisplayName}|${e.eventData?.currency ?? 'UEC'}|${e.eventData?.action ?? 'buy'}`;

export type FeedItem =
  | { type: 'event'; event: KillEvent; row: FeedRow | null }
  | { type: 'group'; id: string; kind: FeedKind; title: string; detail: string; amount?: string; timestamp: string; items: Array<{ event: KillEvent; row: FeedRow }> };

/** Newest-first events → feed items; two or more neighbouring small rows of a kind fold into one that opens. */
export function feedItems(events: KillEvent[], me?: string | null): FeedItem[] {
  const out: FeedItem[] = [];
  let run: Array<{ event: KillEvent; row: FeedRow }> = [];
  const flush = () => {
    if (run.length === 1) out.push({ type: 'event', ...run[0] });
    else if (run.length) out.push(group(run));
    run = [];
  };
  for (const event of events) {
    const row = feedRow(event, me);
    if (!row || !GROUPED.has(row.kind)) {
      flush();
      out.push({ type: 'event', event, row });
      continue;
    }
    const last = run[run.length - 1];
    const sameOwner = (last?.event.playerHandle ?? '') === (event.playerHandle ?? '');
    if (last && (groupKey(last.row.kind) !== groupKey(row.kind) || (row.kind === 'purchase' && basket(last.event) !== basket(event)) || !sameOwner || Date.parse(last.event.timestamp) - Date.parse(event.timestamp) > GROUP_GAP_MS)) flush();
    run.push({ event, row });
  }
  flush();
  return out;
}

function group(items: Array<{ event: KillEvent; row: FeedRow }>): FeedItem {
  const newest = items[0];
  const base = { type: 'group' as const, id: `group_${items[items.length - 1].event.id}`, kind: newest.row.kind, timestamp: newest.event.timestamp, items };
  if (newest.row.kind === 'purchase') {
    const x = (newest.event.eventData ?? {}) as Record<string, any>;
    const shop = shopLabel(x.shopName ?? x.shopDisplayName);
    const total = items.reduce((sum, i) => sum + (num(i.event.eventData?.price) ?? 0), 0);
    // The fold already says what and where: inside it, the item is what matters.
    const inside = items.map((i) => ({ ...i, row: { ...i.row, title: i.row.title.replace(/^(Bought|Rented) /, ''), detail: '', places: undefined } }));
    return { ...base, items: inside, title: `${items.length} ${x.action === 'rent' ? 'rentals' : 'purchases'} at ${shop.text}`, detail: newest.row.by ?? '', amount: formatMoney(total, str(x.currency)) };
  }
  if (newest.row.kind === 'loadout') {
    const n = items.reduce((sum, i) => sum + (num(i.event.eventData?.items) ?? 0), 0);
    return { ...base, title: 'Gear changed', detail: join(newest.row.by, `${items.length} times`, `${n} items attached`) };
  }
  if (newest.row.kind === 'voice') {
    // Boarding ships joins and leaves their crew channels: one row for the run, the ships in order.
    const ships = items.slice().reverse().map((i) => i.row.title.replace(/ channel$/, '')).filter((t, i, all) => t !== all[i - 1]);
    const shown = ships.length > 3 ? ['…', ...ships.slice(-3)] : ships;
    return { ...base, title: newest.row.title, detail: join(newest.row.by, newest.row.detail, `${items.length} channel changes`, shown.length > 1 ? shown.join(' → ') : undefined) };
  }
  if (newest.row.kind === 'objective') {
    // The same objective several times at once (one per cargo box, one per target): "New objective ×4".
    if (items.every((i) => i.row.title === newest.row.title && i.row.detail === newest.row.detail)) return { ...base, title: newest.row.title, detail: join(newest.row.by, `${newest.row.detail} ×${items.length}`) };
    return { ...base, title: newest.row.title, detail: join(newest.row.by, `${newest.row.detail} · ${items.length} objective updates`) };
  }
  // Walking along one zone's edge: in, out, in ... at the same zone reads as one line with where you are now.
  if (newest.row.kind === 'zone' && items.every((i) => i.row.kind === 'zone' && i.row.title === newest.row.title)) {
    const inside = newest.event.eventData?.action !== 'leave';
    return { ...base, title: newest.row.title, detail: join(newest.row.by, `In and out ×${items.length}`, inside ? 'now inside' : 'now outside') };
  }
  // The way there, oldest first: "After Monitored space → Armistice zone"
  const before = items.slice(1).reverse().map((i) => i.row.title).filter((t, i, all) => t !== all[i - 1]);
  const trail = before.length > 3 ? ['…', ...before.slice(-3)] : before;
  return { ...base, title: `${newest.row.title} ${/(^|· )Left/.test(newest.row.detail) ? 'left' : 'entered'}`, detail: join(newest.row.by, `After ${trail.join(' → ')}`) };
}
