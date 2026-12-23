/**
 * The names in a feed row, a timeline line or a kill card that may have a page on voidlog.gg: what to ask the
 * page for. Pure. It never guesses: each name comes with the id the data carries (electron/modules/wiki-index.ts).
 */
import type { KillEvent } from './types';

export type WikiKind = 'ship' | 'npc' | 'item' | 'place' | 'mission' | 'blueprint' | 'blueprintName' | 'org' | 'player';
/** `proven`: a player whose RSI profile was seen with the event; others are looked up first. */
export type WikiAsk = { kind: WikiKind; id: string; proven?: boolean };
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
 * The page to ask for a name in a kill or death, or nothing where it may be an NPC the app did not recognise: only a
 * name whose RSI profile came with the event (proven), or the first attacker or victim of a public server event.
 */
export function playerAsk(e: KillEvent, id: string, npc: boolean): WikiAsk | undefined {
  if (npc || !id || /^unknown/i.test(id) || id === 'Environment') return undefined;
  const x = e as KillEvent & Record<string, any>;
  const side = e.victims?.[0] === id ? 'victim' : e.killers?.[0] === id ? 'attacker' : null;
  if (!side) return undefined;
  if (filled(x[`${side}Enlisted`]) || filled(x[`${side}RsiRecord`])) return { kind: 'player', id, proven: true };
  return e.visibility === 'public' && !!e.metadata && !e.metadata.source?.local ? { kind: 'player', id } : undefined;
}
