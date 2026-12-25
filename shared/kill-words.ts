/**
 * What happened to a ship, or to somebody aboard one, in one plain sentence from the reader's side. Used for events
 * read from Game.log here and for the server's copies (same data fields). Returns null where the usual wording is right.
 */
export interface Aboard { name: string; died: boolean }
export interface KillWordsData {
  reason?: string;
  isNpcTarget?: boolean;
  /** Whose ship it was, found by the server where the game's line names nobody. An owner only: not aboard, not dead. */
  shipOwner?: string;
  pilotDied?: boolean;
  /** The owner was in the pilot seat: a matching driver number, or the server's name for the driver. */
  ownerFlew?: boolean;
  driverName?: string;
  killedBy?: string;
  /** The server's word for a SelfDestruct line: only 'self_destruct…' is the owner; 'vehicle_destroyed' names nobody. */
  deathContext?: { cause?: string; killer?: string; unnamedPlayer?: unknown } | null;
  /** People the game's lines put aboard this ship. `died` only where their death is known. */
  aboard?: Aboard[];
  collision?: { parts?: string[]; hitEntity?: string } | null;
  collisionWith?: string;
  deathDetails?: { fromZone?: string; reason?: string } | null;
}

/** Game class or instance name as words: the number at the end and the maker's code go, underscores become spaces. */
export const shipName = (s: string): string =>
  s.replace(/_\d{6,}$/, '').replace(/_PU_AI_.*$/, '').replace(/^(AEGS|ANVL|ARGO|BANU|CNOU|CRUS|DRAK|ESPR|GAMA|GLSN|GRIN|KRIG|MISC|MRAI|ORIG|RSI|TMBL|VNCL|XIAN|XNAA)[_ ]/i, '').replace(/_/g, ' ').trim().replace(/^[a-z]/, (c) => c.toUpperCase());

const MAKERS: Record<string, string> = {
  AEGS: 'Aegis', ANVL: 'Anvil', ARGO: 'Argo', BANU: 'Banu', CNOU: 'C.O.', CRUS: 'Crusader', DRAK: 'Drake', ESPR: 'Esperia', GAMA: 'Gatac',
  GRIN: 'Greycat', KRIG: 'Kruger', MISC: 'MISC', MRAI: 'Mirai', ORIG: 'Origin', RSI: 'RSI', TMBL: 'Tumbril', VNCL: 'Vanduul', XIAN: 'Aopoa',
};
// the game's class of a computer-flown ship ("DRAK_Cutter_PU_AI_CRIM_6001…"), also written with spaces
const AI_SHIP = /^([A-Z]{3,4})[_ ](.+?)[_ ](?:PU[_ ])?AI(?:[_ ].*)?$/;

/** A computer-flown ship as the website names it ("Drake Cutter"); '' for every other ship. */
export function aiShipName(...raw: Array<string | undefined>): string {
  for (const s of raw) {
    const m = s ? AI_SHIP.exec(s) : null;
    if (!m) continue;
    const model = m[2].replace(/_/g, ' ');
    const own = m[1] === 'ORIG' ? model.replace(/\bm(?=\d)/g, 'M').replace(/(\d)x\b/g, '$1X') : model;
    return MAKERS[m[1]] ? `${MAKERS[m[1]]} ${own}` : own;
  }
  return '';
}

/** What was hit, when it can be said: a door, or a name. Ids of things we can't name are left out. */
export function hitWords(hit: string | undefined): string {
  if (!hit || /^(unknown|none)$/i.test(hit)) return '';
  if (/door/i.test(hit)) return 'a hangar door';
  if (/^(PU_|NPC_|Kopion|Quasigrazer)|_NPC_|_PU_/i.test(hit)) return 'somebody';
  // Things carry a number at the end; a player's name doesn't.
  return /[_-]\d{3,}$/.test(hit) ? '' : hit;
}

const partWords = (parts: string[] | undefined) => [...new Set((parts ?? []).map((p) => p.replace(/^geo_/i, '').replace(/_/g, ' ').toLowerCase()))];
/** The ship of an event for a sentence: the app's name for it, else its game class. */
export const shipLabel = (type: string | undefined, model: string | undefined): string =>
  type && !/^(npc|player|unknown)$/i.test(type) ? type : model || 'Unknown';

const list = (n: string[]) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0]);

const known = (n: string | undefined): n is string => !!n && !/^(unknown( pilot)?|environment|self-destruct)$/i.test(n);

export function shipWords(me: string, killers: string[], victims: string[], ship: string, data: KillWordsData | undefined): string | null {
  if (!data) return null;
  // Somebody who was aboard a ship that was destroyed (their own death line names the ship).
  const zone = data.deathDetails?.fromZone;
  if (!data.reason) {
    return zone && /destroyed vehicle/i.test(data.deathDetails?.reason ?? '') ? `${victims[0] || 'Someone'} died when the ${shipName(zone)} they were in was destroyed` : null;
  }
  // nobody owns a computer-flown ship, whether or not the event says it is one
  const ai = aiShipName(ship, (data as { vehicleClass?: string }).vehicleClass);
  const npcShip = !!data.isNpcTarget || !!ai;
  const craft = ai || (ship && !/^(unknown|player|npc)$/i.test(ship) ? shipName(ship) : 'ship');
  const owner = npcShip ? undefined : victims.find((v) => known(v) && v !== ship) ?? (known(data.shipOwner) ? data.shipOwner : undefined);
  const mine = !!owner && owner === me;
  const whose = mine ? `your ${craft}` : owner ? `${owner}'s ${craft}` : npcShip ? `an NPC ${craft}` : `somebody's ${craft}`;
  const Whose = whose.charAt(0).toUpperCase() + whose.slice(1);
  const by = killers.find(known) ?? (data.killedBy === 'named_killer' || data.deathContext?.unnamedPlayer ? 'Another player' : data.deathContext?.cause === 'combat' ? data.deathContext.killer : undefined);
  const aboard = data.aboard?.find((a) => a.name === me);
  // somebody else's ship you were in: your side of it comes first
  if (aboard && !mine && by !== me) {
    const others = [...new Set([...(data.aboard ?? []).filter((a) => a.died).map((a) => a.name), ...(data.pilotDied && owner ? [owner] : [])])].filter((n) => n !== me);
    const lead = !aboard.died ? 'You were aboard' : `You${others.length === 1 ? ` and ${others[0]}` : others.length ? ` and ${others.length} others` : ''} died`;
    let what: string;
    if (data.reason === 'Collision') {
      const into = hitWords(data.collision?.hitEntity) || hitWords(data.collisionWith);
      const flew = owner && (data.ownerFlew || data.driverName === owner);
      what = `${flew ? `${owner} crashed their ${craft}` : `${whose} crashed`}${into ? ` into ${into}` : ''}`;
    } else if (data.reason === 'Combat' || data.reason === 'SelfDestruct') {
      const blown = data.reason === 'SelfDestruct' && !by && killers.includes('Self-Destruct') && data.deathContext?.cause !== 'vehicle_destroyed';
      what = blown ? `${whose} self-destructed` : `${whose} was destroyed${by ? ` by ${by}` : ''}`;
    } else return null;
    return `${lead} when ${what}`;
  }
  // about yourself, said once: the sentence about your own ship, or what follows about your ride
  const you = !aboard || mine ? '' : `. You were aboard${aboard.died ? ' and died' : ''}`;
  const died = mine && (data.pilotDied || aboard?.died) ? ' and died' : '';

  if (by && (data.reason === 'Combat' || data.reason === 'SelfDestruct')) return `${by === me ? 'You' : by} destroyed ${whose}${died}${you}`;
  if (data.reason === 'Combat') return `${Whose} was destroyed${died}${you}`;
  if (data.reason === 'SelfDestruct') {
    if (!killers.includes('Self-Destruct') || data.deathContext?.cause === 'vehicle_destroyed') return `${Whose} was destroyed${died}${you}`;
    return `${mine ? `You blew up your own ${craft}` : `${Whose} self-destructed`}${died}${you}`;
  }
  if (data.reason !== 'Collision') return null;
  const hit = hitWords(data.collision?.hitEntity) || hitWords(data.collisionWith);
  const parts = partWords(data.collision?.parts);
  const how = `${hit ? ` into ${hit}` : ''}${parts.length ? ` (hit: ${parts.join(', ')})` : ''}`;
  const crashed = `${mine ? `You crashed your ${craft}` : `${Whose} crashed`}${how}`;
  // the others whose death is known went with it; you come first
  const lost = (data.aboard ?? []).filter((a) => a.died && a.name !== owner).map((a) => (a.name === me ? 'you' : a.name));
  lost.sort((a, b) => Number(b === 'you') - Number(a === 'you'));
  const took = lost.length ? ` and took ${list(lost)} with ${mine ? 'you' : 'it'}` : '';
  return `${crashed}${died}${took}${aboard && !aboard.died && !mine ? '. You were aboard' : ''}`;
}

/** A bump the ship survived. */
export function bumpWords(ship: string, parts: string[], hit: string | undefined): string {
  const what = hitWords(hit) || 'something';
  const where = partWords(parts);
  return `Your ${shipName(ship)}${where.length ? `'s ${where.join(' and ')}` : ''} hit ${what}`;
}
