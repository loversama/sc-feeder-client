/**
 * A kill, death, crash or ship loss from the feed's events as a story. Built from the event's fields, never cut out
 * of its sentence. Pure: names and NPC checks come from the caller. What the game did not say is left out.
 */
import type { KillEvent } from '../../../shared/types';
import { plainPlace } from '../../../shared/feed-events';
import { aiShipName, hitWords, shipName } from '../../../shared/kill-words';
import { placeLabel } from '../../../shared/place-label';
import { isShipClass } from '../../../shared/ship-ids';
import { playerAsk } from '../../../shared/wiki-names';
import type { Named, Person, Story } from './story';

export type StoryOptions = { me?: string | null; name: (id: string) => string; isNpc: (id: string) => boolean };

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const known = (v: unknown): boolean => !!str(v) && !/^(unknown( pilot)?|environment|self-destruct|npc|player|-)$/i.test(str(v));
const same = (a: string, b?: string | null) => !!b && a.toLowerCase() === b.toLowerCase();
/** The game's words for how it happened: not a weapon. */
const HOW = /^(unknown|combat|collision|crash|hard|soft|bleedout|suffocation|selfdestruct|vehicle ?destruction)$/i;
const CAUSE: Record<string, string> = { Combat: 'In combat', BleedOut: 'Bled out', Suffocation: 'Suffocated', Collision: 'In a crash', Crash: 'In a crash' };

const parts = (list: unknown): string | undefined => {
  const words = Array.isArray(list) ? [...new Set(list.map((p) => String(p).replace(/^geo_/i, '').replace(/_/g, ' ').toLowerCase()))] : [];
  return words.join(' and ') || undefined;
};

/**
 * A player's handle as it is written. Without a name from the game's lists the window's own fallback only swaps
 * underscores for spaces, which is right for an item and wrong for a handle.
 */
/** A player's name is shown as the game writes it; only an id of a game entity is read as words. */
function handle(id: string, o: StoryOptions): string {
  const entity = /_PU_|_AI_|^(PU|AI|NPC|AIModule)_|_\d{6,}$/.test(id) || isShipClass(id);
  return entity ? o.name(id) : id;
}

/** A ship read from its class name (orig_m80 → "m80") starts with a capital. */
const shipCalled = (id: string, o: StoryOptions): string => o.name(id).replace(/^[a-z]/, (c) => c.toUpperCase());

function person(e: KillEvent, id: string, o: StoryOptions): Person {
  if (same(id, o.me)) return { name: id, id, you: true };
  if (o.isNpc(id)) return { name: o.name(id), id: o.name(id), npc: true };
  const x = e as KillEvent & Record<string, any>;
  const side = e.victims?.[0] === id ? 'victim' : e.killers?.[0] === id ? 'attacker' : null;
  const sid = side ? str(x[`${side}OrgSid`]) : '';
  return { name: handle(id, o), id, ...(sid && sid !== '-' ? { org: sid } : {}), ...(playerAsk(e, id, false)?.proven ? { proven: true } : {}) };
}

/** The other side's RSI details, for the opened entry. */
function about(e: KillEvent, p: Person | undefined): Story['about'] {
  if (!p || p.you || p.npc) return undefined;
  const x = e as KillEvent & Record<string, any>;
  const side = e.victims?.[0] === p.id ? 'victim' : e.killers?.[0] === p.id ? 'attacker' : null;
  if (!side) return undefined;
  const get = (k: string) => (str(x[`${side}${k}`]) === '-' ? '' : str(x[`${side}${k}`]));
  const org = get('Org') ? { name: get('Org'), ...(get('OrgSid') ? { id: get('OrgSid') } : {}) } : undefined;
  const note = [get('RsiRecord'), get('Enlisted') && `Member since ${get('Enlisted')}`].filter(Boolean).join(' · ') || undefined;
  return org || note ? { name: p.name, ...(org ? { org } : {}), ...(note ? { note } : {}) } : undefined;
}

function place(raw: string | undefined): Named | undefined {
  const label = placeLabel(raw);
  if (label) return { name: label.text, ...(label.id ? { id: label.id } : {}) };
  const plain = plainPlace(raw);
  return plain ? { name: plain } : undefined;
}

const base = (e: KillEvent): Pick<Story, 'id' | 'at' | 'place' | 'mode'> => ({
  id: e.id,
  at: e.timestamp,
  ...(place(e.location) ? { place: place(e.location) } : {}),
  ...(e.gameMode === 'AC' || e.gameMode === 'PU' ? { mode: e.gameMode } : {}),
});

/** A bump the ship survived. */
export function bumpStory(e: KillEvent, o: StoryOptions): Story {
  const d = (e.eventData ?? {}) as Record<string, any>;
  // the event store writes 'Player' where an event names no vehicle: the id has the ship
  const model = (known(e.vehicleModel) ? str(e.vehicleModel) : '') || /^bump_(.+?)_\d{6,}(?:_\d+)?$/.exec(e.id)?.[1] || '';
  const hit = hitWords(str(d.hitEntity));
  const mine = !e.playerHandle || !o.me || same(e.playerHandle, o.me);
  return {
    ...base(e),
    kind: 'bump',
    who: mine ? { name: o.me || '', you: true } : person(e, e.playerHandle!, o),
    ...(model ? { ship: { name: shipName(model), id: model.replace(/_\d{6,}$/, '') } } : {}),
    ...(parts(d.parts) ? { part: parts(d.parts) } : {}),
    into: { thing: { name: hit || 'something' } },
  };
}

export function eventStory(e: KillEvent, o: StoryOptions): Story {
  const d = (e.eventData ?? {}) as Record<string, any>;
  const reason = str(d.reason);
  const victims = (e.victims ?? []).filter(known);
  const killers = (e.killers ?? []).filter(known);
  const model = str(e.vehicleModel) || str(e.vehicleType);
  const type = str(e.vehicleType);
  const shipNamed = known(type) ? shipCalled(type, o) : known(model) ? shipName(model) : '';
  const ship: Named | undefined = shipNamed ? { name: shipNamed, id: model || type } : undefined;
  const weapon = str(e.weapon);
  const damage = str(e.damageType);
  const arms: Pick<Story, 'weapon' | 'damage'> = {
    ...(weapon && !HOW.test(weapon) ? { weapon: { name: o.name(weapon), id: weapon } } : {}),
    ...(damage && damage !== weapon && !HOW.test(damage) ? { damage: o.name(damage) } : {}),
  };
  const mine = (s: Story): Story => {
    const win = !!s.who?.you && !s.whom?.you;
    const other = win ? s.whom : s.whom?.you ? s.who : s.whom ?? s.who;
    const found = about(e, other);
    // Since when somebody plays belongs to an opponent, not to the owner of a ship that crashed.
    const details = found && (s.kind === 'crash' || s.kind === 'own-blown') ? (found.org ? { name: found.name, org: found.org } : undefined) : found;
    const own = str(e.playerShip);
    return {
      ...s,
      ...(details ? { about: details } : {}),
      ...(win && known(own) && own !== s.ship?.id ? { yourShip: { name: shipCalled(own, o), id: own } } : {}),
    };
  };

  // A wreck: the game's own reason says what kind of story it is.
  const ai = aiShipName(model, type, str(d.vehicleClass));
  const npcShip = !!d.isNpcTarget || !!ai;
  const shipVictim = !reason && victims.length === 1 && isShipClass(victims[0]) && !o.isNpc(victims[0]);
  if (reason || shipVictim) {
    const ownerName = npcShip || shipVictim ? undefined : victims.find((v) => v !== model);
    // found by the server where the game names nobody: an owner only, never put aboard below
    const found = npcShip || shipVictim || !known(d.shipOwner) ? undefined : str(d.shipOwner);
    const owner = ownerName || found ? person(e, (ownerName ?? found)!, o) : undefined;
    const lost: Named | undefined = shipVictim
      ? { name: known(type) ? shipCalled(type, o) : shipName(victims[0]), id: model || victims[0] }
      : ai ? { name: ai, id: model || type, npc: true }
      : ship && npcShip ? { ...ship, npc: true } : ship;
    const unnamed = d.killedBy === 'named_killer' || !!d.deathContext?.unnamedPlayer;
    const named = killers.find((k) => k !== model);
    const by: Person | undefined = named ? person(e, named, o)
      : unnamed ? { name: 'Another player' }
      : d.deathContext?.cause === 'combat' && known(d.deathContext.killer) ? person(e, str(d.deathContext.killer), o) : undefined;

    const aboard = new Map<string, Person & { died?: boolean }>();
    const put = (name: string, died: boolean) => {
      const p = person(e, name, o);
      const key = p.you ? '\u0000you' : p.name;
      aboard.set(key, { ...p, died: died || !!aboard.get(key)?.died });
    };
    for (const a of Array.isArray(d.aboard) ? d.aboard : []) if (known(a?.name)) put(a.name, !!a.died);
    if (d.pilotDied && ownerName) put(ownerName, true);

    const common = {
      ...base(e),
      ...(lost ? { ship: lost } : {}),
      ...(aboard.size ? { aboard: [...aboard.values()] } : {}),
      ...(d.ownerFlew || (str(d.driverName) && str(d.driverName) === (ownerName ?? found)) ? { flew: true } : {}),
      ...arms,
    };
    if (reason === 'Collision') {
      const hit = hitWords(str(d.collision?.hitEntity)) || hitWords(str(d.collisionWith));
      return mine({
        ...common,
        kind: 'crash',
        ...(owner ? { who: owner } : {}),
        ...(hit ? { into: { thing: { name: hit } } } : {}),
        ...(parts(d.collision?.parts) ? { part: parts(d.collision?.parts) } : {}),
      });
    }
    const blown = reason === 'SelfDestruct' && !by && (e.killers ?? []).includes('Self-Destruct') && d.deathContext?.cause !== 'vehicle_destroyed';
    if (blown) return mine({ ...common, kind: 'own-blown', ...(owner ? { who: owner } : {}) });
    return mine({
      ...common,
      kind: 'destroyed',
      ...(by ? { who: by } : {}),
      ...(owner ? { whom: owner } : {}),
      ...(reason === 'Combat' || (by && reason === 'SelfDestruct') || (shipVictim && e.deathType === 'Combat') ? { cause: 'In combat' } : {}),
    });
  }

  // Somebody was killed or died.
  const [whom, ...whomAlso] = victims.map((v) => person(e, v, o));
  const [who, ...whoAlso] = killers.filter((k) => !victims.includes(k)).map((k) => person(e, k, o));
  const zone = str(d.deathDetails?.fromZone);
  const wreck = /destroyed vehicle/i.test(str(d.deathDetails?.reason)) && zone ? shipName(zone) : '';
  const cause = [wreck ? `When the ${wreck} was destroyed` : CAUSE[e.deathType], str((e as KillEvent & Record<string, any>).data?.secondaryDeathType)].filter(Boolean).join(' · ');
  return mine({
    ...base(e),
    kind: 'killed',
    ...(who ? { who } : {}),
    ...(whom ? { whom } : {}),
    ...(whoAlso.length ? { whoAlso } : {}),
    ...(whomAlso.length ? { whomAlso } : {}),
    ...(cause ? { cause } : {}),
    ...(ship && !wreck && !o.isNpc(type) ? { inShip: ship } : {}),
    ...arms,
  });
}
