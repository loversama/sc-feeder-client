/**
 * The boards are read by several widgets and by several windows. They share the answers, so that the server is asked
 * about as often however many look. Pure: fetch and clock are injected.
 */
import { isAdminList } from './page-api';

export const PARTY_BOARD = '/telemetry/board/party';
/** The server asks for no more than one party board request in this time. */
export const PARTY_EVERY_MS = 5000;
/** An org's board, the party list and the places count as fresh for this long: under every poller's own interval. */
export const BOARD_SHARE_MS = 2900;

type Answer = Promise<{ status: number; body: any } | null>;

/** The admin map list is nobody's to hold on to: the display that asks shares it for itself (display/everyone.ts). */
const keptFor = (path: string): number =>
  isAdminList(path) ? 0 : path === PARTY_BOARD ? PARTY_EVERY_MS : /^\/(telemetry\/board\/org\/|overlay\/party\/me$|starmap\/people\?)/.test(path) ? BOARD_SHARE_MS : 0;

export function shareParty(get: (path: string) => Answer, now: () => number = Date.now) {
  const last = new Map<string, { at: number; answer: Answer }>();
  const shared = (path: string): Answer => {
    const ms = keptFor(path);
    if (!ms) return get(path);
    let kept = last.get(path);
    if (!kept || now() - kept.at >= ms) {
      // answers past their time are dropped, so that paths no longer asked do not stay
      for (const [p, k] of last) if (now() - k.at >= keptFor(p)) last.delete(p);
      last.set(path, (kept = { at: now(), answer: get(path) }));
    }
    return kept.answer;
  };
  /** Another account: its boards are not ours. */
  shared.forget = () => last.clear();
  shared.kept = () => [...last.keys()];
  return shared;
}
