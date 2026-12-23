/**
 * The names in a feed row, a timeline line or a kill card that may have a page on voidlog.gg: what to ask the
 * page for. Pure. It never guesses: each name comes with the id the data carries (electron/modules/wiki-index.ts).
 */
import type { KillEvent } from './types';

export type WikiKind = 'ship' | 'npc' | 'item' | 'place' | 'mission' | 'blueprint' | 'org' | 'player';
export type WikiAsk = { kind: WikiKind; id: string };
/** `text` as it is shown inside the line. */
export type NameRef = WikiAsk & { text: string };

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const filled = (v: unknown) => !!str(v) && str(v) !== '-';

/** The mission an event is about: the server's link, else the contract of the log's own mission marker. */
export function missionId(e: KillEvent): string {
  const x = e as KillEvent & Record<string, any>;
  const link = x.eventData?.missionLink ?? x.data?.missionLink;
  return str(link?.canonicalId ?? link?.id ?? e.contractDefinitionId);
}

/**
 * Whether a name in a kill or death is a player who certainly has a profile page: the event came with what was found
 * on their RSI page, or it is a public event from the server and the name is its first attacker or victim (the
 * profile lists those). Anything else may be an NPC the app did not recognise, and stays text.
 */
export function certainPlayer(e: KillEvent, id: string, npc: boolean): boolean {
  if (npc || !id || /^unknown/i.test(id) || id === 'Environment') return false;
  const x = e as KillEvent & Record<string, any>;
  const side = e.victims?.[0] === id ? 'victim' : e.killers?.[0] === id ? 'attacker' : null;
  if (!side) return false;
  if (filled(x[`${side}Enlisted`]) || filled(x[`${side}RsiRecord`])) return true;
  return e.visibility === 'public' && !!e.metadata && !e.metadata.source?.local;
}
