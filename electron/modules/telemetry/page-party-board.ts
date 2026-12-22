/**
 * The party board is read by the person being watched and by the ship you left, in any window. They share the
 * answer, so that the server is asked once however many look. Pure: fetch and clock are injected.
 */
export const PARTY_BOARD = '/telemetry/board/party';
/** The server asks for no more than one request in this time. */
export const PARTY_EVERY_MS = 5000;

type Answer = Promise<{ status: number; body: any } | null>;

export function shareParty(get: (path: string) => Answer, now: () => number = Date.now) {
  let last: { at: number; answer: Answer } | null = null;
  const shared = (path: string): Answer => {
    if (path !== PARTY_BOARD) return get(path);
    if (!last || now() - last.at >= PARTY_EVERY_MS) last = { at: now(), answer: get(path) };
    return last.answer;
  };
  /** Another account: its party is not ours. */
  shared.forget = () => void (last = null);
  return shared;
}
