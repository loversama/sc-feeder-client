/**
 * What happened to a ship, or to somebody aboard one, in one plain sentence from the reader's side. Used for events
 * read from Game.log here and for the server's copies (same data fields). Returns null where the usual wording is right.
 */
export interface Aboard { name: string; died: boolean }
export interface KillWordsData {
  reason?: string;
  isNpcTarget?: boolean;
  pilotDied?: boolean;
  /** People the game's lines put aboard this ship. `died` only where their death is known. */
  aboard?: Aboard[];
  collision?: { parts?: string[]; hitEntity?: string } | null;
  collisionWith?: string;
  deathDetails?: { fromZone?: string; reason?: string } | null;
}

/** Game class or instance name as words: the number at the end and the maker's code go, underscores become spaces. */
export const shipName = (s: string): string =>
  s.replace(/_\d{6,}$/, '').replace(/_PU_AI_.*$/, '').replace(/^(AEGS|ANVL|ARGO|BANU|CNOU|CRUS|DRAK|ESPR|GAMA|GLSN|GRIN|KRIG|MISC|MRAI|ORIG|RSI|TMBL|VNCL|XIAN|XNAA)[_ ]/i, '').replace(/_/g, ' ').trim();

/** What was hit, when it can be said: a door, or a name. Ids of things we can't name are left out. */
export function hitWords(hit: string | undefined): string {
  if (!hit || /^(unknown|none)$/i.test(hit)) return '';
  if (/door/i.test(hit)) return 'a hangar door';
  if (/^(PU_|NPC_|Kopion|Quasigrazer)|_NPC_|_PU_/i.test(hit)) return 'somebody';
  // Things carry a number at the end; a player's name doesn't.
  return /[_-]\d{3,}$/.test(hit) ? '' : hit;
}

const partWords = (parts: string[] | undefined) => [...new Set((parts ?? []).map((p) => p.replace(/^geo_/i, '').replace(/_/g, ' ').toLowerCase()))];
const known = (n: string | undefined): n is string => !!n && !/^(unknown( pilot)?|environment|self-destruct)$/i.test(n);

export function shipWords(me: string, killers: string[], victims: string[], ship: string, data: KillWordsData | undefined): string | null {
  if (!data) return null;
  // Somebody who was aboard a ship that was destroyed (their own death line names the ship).
  const zone = data.deathDetails?.fromZone;
  if (!data.reason) {
    return zone && /destroyed vehicle/i.test(data.deathDetails?.reason ?? '') ? `${victims[0] || 'Someone'} died when the ${shipName(zone)} they were in was destroyed` : null;
  }
  const craft = ship && !/^(unknown|player|npc)$/i.test(ship) ? shipName(ship) : 'ship';
  const owner = data.isNpcTarget ? undefined : victims.find((v) => known(v) && v !== ship);
  const mine = !!owner && owner === me;
  const whose = mine ? `your ${craft}` : owner ? `${owner}'s ${craft}` : data.isNpcTarget ? `an NPC ${craft}` : `a ${craft}`;
  const Whose = whose.charAt(0).toUpperCase() + whose.slice(1);
  const by = killers.find(known);
  const aboard = data.aboard?.find((a) => a.name === me);
  // about yourself, said once: the sentence about your own ship, or a second one about your ride
  const you = !aboard || mine ? '' : `. You were aboard${aboard.died ? ' and died' : ''}`;
  const died = mine && (data.pilotDied || aboard?.died) ? ' and died' : '';

  if (by && (data.reason === 'Combat' || data.reason === 'SelfDestruct')) return `${by === me ? 'You' : by} destroyed ${whose}${died}${you}`;
  if (data.reason === 'SelfDestruct') return `${mine ? `You blew up your own ${craft}` : `${Whose} self-destructed`}${died}${you}`;
  if (data.reason !== 'Collision') return null;
  const hit = hitWords(data.collision?.hitEntity) || hitWords(data.collisionWith);
  const parts = partWords(data.collision?.parts);
  const how = `${hit ? ` into ${hit}` : ''}${parts.length ? ` (hit: ${parts.join(', ')})` : ''}`;
  return `${mine ? `You crashed your ${craft}` : `${Whose} crashed`}${how}${died}${you}`;
}

/** A bump the ship survived. */
export function bumpWords(ship: string, parts: string[], hit: string | undefined): string {
  const what = hitWords(hit) || 'something';
  const where = partWords(parts);
  return `Your ${shipName(ship)}${where.length ? `'s ${where.join(' and ')}` : ''} hit ${what}`;
}
