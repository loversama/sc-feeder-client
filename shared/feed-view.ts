/**
 * What a feed row says: one title, one line under it, an optional amount. Pure, so every kind of row can be
 * tested, and the feed only has to draw it. Kills and deaths keep their own card (see KillFeed.vue).
 */
import type { KillEvent } from './types';
import { isCombatEvent } from './feed-events';
import { placeLabel, shopLabel } from './place-label';
import { tidyItemCode } from './item-names';

export type FeedKind =
  | 'purchase' | 'place' | 'zone' | 'jurisdiction' | 'quantum' | 'contract' | 'objective' | 'party' | 'voice'
  | 'hangar' | 'medical' | 'downed' | 'loadout' | 'reward' | 'status' | 'rescue' | 'session' | 'activity';

export type RowTone = 'neutral' | 'good' | 'bad';
export type FeedRow = { kind: FeedKind; title: string; detail: string; amount?: string; tone: RowTone; place?: string };

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const named = (v: unknown) => { const s = str(v); return s && !/^\d+$/.test(s) ? placeLabel(s)?.text ?? s : undefined; };
const join = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(' · ');

export const formatMoney = (n: number, currency = 'UEC') => `${Math.round(n).toLocaleString('en-US')} ${currency}`;

export function formatDuration(sec: number | undefined): string | undefined {
  if (sec === undefined || sec < 0) return undefined;
  const m = Math.floor(sec / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return m ? `${m}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`;
}

const MISSION_VERB: Record<string, string> = { mission_accepted: 'Contract accepted', mission_complete: 'Contract complete', mission_failed: 'Contract failed', mission_shared: 'Contract shared with you' };

/** The row for an event, or null for a kill / death. `who` is prefixed when the event is another player's. */
export function feedRow(e: KillEvent, me?: string | null): FeedRow | null {
  if (isCombatEvent(e)) return null;
  const row = describe(e);
  const owner = e.playerHandle;
  const mine = e.metadata?.source?.local || !owner || !me || owner.toLowerCase() === me.toLowerCase();
  return mine ? row : { ...row, detail: join(e.metadata?.sharedVia ? `${owner} (${e.metadata.sharedVia})` : owner, row.detail) };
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
      return row('purchase', qty > 1 ? `${name} ×${qty}` : name, join(`${x.action === 'rent' ? 'Rented at' : 'Bought at'} ${shopLabel(x.shopName ?? x.shopDisplayName).text}`, each), {
        amount: price !== undefined ? formatMoney(price, str(x.currency)) : undefined,
      });
    }
    case 'location_change': {
      const leave = x.action === 'leave';
      if (x.zoneType === 'inventory_location') {
        const here = placeLabel(x.raw) ?? placeLabel(e.location);
        const from = named(x.from);
        return row('place', here?.text ?? e.location ?? 'Somewhere new', from ? `Arrived from ${from}` : 'You are here', { place: here?.id });
      }
      if (x.zoneType === 'armistice') return row('zone', 'Armistice zone', leave ? 'Left: weapons are live' : 'Entered: no combat');
      if (x.zoneType === 'monitored_space') return row('zone', 'Monitored space', leave ? 'Left: crimes go unreported' : 'Entered: crimes are reported');
      if (x.zoneType === 'private_property') return row('zone', 'Private property', leave ? 'Left' : 'Entered');
      const name = (str(e.destination) ?? e.eventDescription.replace(/^(Entered|Left)\s+/, '')).replace(/\s+Jurisdiction$/i, '');
      return row('jurisdiction', `${name || 'New'} jurisdiction`, leave ? 'Left' : 'Entered');
    }
    case 'quantum_travel': {
      const to = named(x.to) ?? named(e.destination) ?? named(x.destination);
      const from = named(x.from);
      const took = formatDuration(num(x.durationSec) ?? num(x.tripDurationSec));
      if (x.phase === 'arrived') return row('quantum', to ? `Arrived at ${to}` : 'Quantum travel complete', join(from && `From ${from}`, took && `${took} trip`) || 'You have arrived');
      if (x.phase === 'obstructed') return row('quantum', to ? `Route to ${to} blocked` : 'Quantum route blocked', 'Something is in the way', { tone: 'bad' });
      const fuel = num(x.fuel) ?? num(x.fuelEstimate);
      return row('quantum', to ? `Course set for ${to}` : 'Quantum course set', join(from && `From ${from}`, fuel ? `${Math.round(fuel).toLocaleString('en-US')} fuel` : undefined) || 'Route planned');
    }
    case 'mission_accepted':
    case 'mission_complete':
    case 'mission_failed':
    case 'mission_shared':
      return row('contract', e.missionName || 'Contract', join(MISSION_VERB[e.eventType], formatDuration(e.missionDuration)), {
        tone: e.eventType === 'mission_complete' ? 'good' : e.eventType === 'mission_failed' ? 'bad' : 'neutral',
      });
    case 'objective_update':
      return row('objective', e.objectiveText || 'Objective', x.completed ? 'Objective complete' : x.withdrawn ? 'Objective withdrawn' : 'New objective', { tone: x.completed ? 'good' : 'neutral' });
    case 'party_join': return row('party', e.partyMember || 'Party member', 'Joined the party');
    case 'party_leave': return row('party', e.partyMember || 'Party member', 'Left the party');
    case 'party_invite': return row('party', e.partyMember || 'Party invite', 'Invited you to a party');
    case 'party_disband': return row('party', 'Party disbanded');
    case 'voip_channel': {
      const ship = str(x.shipName);
      const who = x.self ? 'You' : e.partyMember || 'Someone';
      const joined = x.action === 'joined';
      return row('voice', ship ? `${ship} channel` : e.channelName || 'Voice channel', `${who} ${joined ? 'joined' : 'left'}`);
    }
    case 'hangar': {
      if (x.action === 'queued') return row('hangar', 'Hangar queue', 'Waiting for a hangar');
      if (x.action === 'retrieved' || x.action === 'ship_retrieved') return row('hangar', 'Ship delivered', str(x.hangar) ? `To your ${x.hangar}` : 'To your hangar');
      if (x.action === 'refuel_accepted') return row('hangar', 'Refuel', 'Request accepted');
      return row('hangar', 'Hangar doors', 'Air traffic control cleared your request');
    }
    case 'medical': return row('medical', 'Medical bed', 'Healed', { tone: 'good' });
    case 'incapacitated': return row('downed', 'You are down', 'Incapacitated, waiting for a medic', { tone: 'bad' });
    case 'emergency_services': return row('rescue', 'Emergency services', 'On their way to you');
    case 'loadout': {
      const n = num(x.items) ?? 0;
      return row('loadout', 'Gear changed', n ? `${n} ${n === 1 ? 'item' : 'items'} attached` : '');
    }
    case 'reward_earned': return row('reward', str(x.reward) ?? 'Reward', 'Earned', { tone: 'good' });
    case 'status_effect': return row('status', str(x.effect) ?? 'Status effect', 'You are affected', { tone: 'bad' });
    case 'respawn': return row('medical', 'Respawned', named(e.location) ?? '');
    case 'session_event': return row('session', e.eventDescription || 'Session');
    default: return row('activity', e.eventDescription || 'Activity');
  }
}

// ------------------------------------------------------------------------------------------------
// Runs of small events
// ------------------------------------------------------------------------------------------------
/** Kinds that come in bursts and mean little one by one. */
const GROUPED = new Set<FeedKind>(['zone', 'jurisdiction', 'loadout', 'objective']);
const groupKey = (k: FeedKind) => (k === 'jurisdiction' ? 'zone' : k);
const GROUP_GAP_MS = 10 * 60_000;

export type FeedItem =
  | { type: 'event'; event: KillEvent; row: FeedRow | null }
  | { type: 'group'; id: string; kind: FeedKind; title: string; detail: string; timestamp: string; items: Array<{ event: KillEvent; row: FeedRow }> };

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
    if (last && (groupKey(last.row.kind) !== groupKey(row.kind) || !sameOwner || Date.parse(last.event.timestamp) - Date.parse(event.timestamp) > GROUP_GAP_MS)) flush();
    run.push({ event, row });
  }
  flush();
  return out;
}

function group(items: Array<{ event: KillEvent; row: FeedRow }>): FeedItem {
  const newest = items[0];
  const base = { type: 'group' as const, id: `group_${items[items.length - 1].event.id}`, kind: newest.row.kind, timestamp: newest.event.timestamp, items };
  if (newest.row.kind === 'loadout') {
    const n = items.reduce((sum, i) => sum + (num(i.event.eventData?.items) ?? 0), 0);
    return { ...base, title: 'Gear changed', detail: `${items.length} times · ${n} items attached` };
  }
  if (newest.row.kind === 'objective') return { ...base, title: newest.row.title, detail: `${newest.row.detail} · ${items.length} objective updates` };
  // The way there, oldest first: "After Monitored space → Armistice zone"
  const before = items.slice(1).reverse().map((i) => i.row.title).filter((t, i, all) => t !== all[i - 1]);
  const trail = before.length > 3 ? ['…', ...before.slice(-3)] : before;
  return { ...base, title: `${newest.row.title} ${/^Left/.test(newest.row.detail) ? 'left' : 'entered'}`, detail: `After ${trail.join(' → ')}` };
}
