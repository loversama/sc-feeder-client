/**
 * The names in a feed row, a timeline line or a kill card that may have a page on voidlog.gg: what to ask the
 * page for. Pure. It never guesses: each name comes with the id the data carries (electron/modules/wiki-index.ts).
 */
import type { KillEvent } from './types';

export type WikiKind = 'ship' | 'npc' | 'item' | 'place' | 'mission' | 'blueprint' | 'blueprintName' | 'org' | 'player';
/** `proven`: a player whose RSI profile came with the event; others link only if this PC already knows their profile. */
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

/** What to ask for a player's name in a kill or death; nothing for an NPC. `proven`: their RSI profile came with it. */
export function playerAsk(e: KillEvent, id: string, npc: boolean): WikiAsk | undefined {
  if (npc || !id || /^unknown/i.test(id) || id === 'Environment') return undefined;
  const x = e as KillEvent & Record<string, any>;
  const side = e.victims?.[0] === id ? 'victim' : e.killers?.[0] === id ? 'attacker' : null;
  const proven = !!side && (filled(x[`${side}Enlisted`]) || filled(x[`${side}RsiRecord`]));
  return { kind: 'player', id, ...(proven ? { proven: true } : {}) };
}
