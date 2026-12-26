/**
 * The party's list, read by the app itself so that the build order knows the party's gear without the Party page ever
 * being opened: once at the start, again when somebody joins or leaves, and while in a party every ten minutes. The same
 * read the page does; its answer reaches the order through `onPageAnswer`.
 */
export const EVERY_MS = 10 * 60_000;
/** Not sooner than this after the last read, also when the party changes or a read failed. */
export const MIN_GAP_MS = 60_000;

export function partyReader(d: {
  /** 3D is on and somebody is signed in. */
  on: () => boolean;
  read: () => Promise<{ status: number } | null>;
  /** Who the game log has in the party, as one string that changes when somebody joins or leaves; '' for nobody. */
  members: () => string;
  now?: () => number;
}) {
  const now = d.now ?? Date.now;
  let last = -Infinity;
  let seen: string | null = null;
  let inParty = false;
  let busy = false;

  return async function look(): Promise<void> {
    if (busy || !d.on() || now() - last < MIN_GAP_MS) return;
    const members = d.members();
    const due = seen === null || members !== seen || ((inParty || members !== '') && now() - last >= EVERY_MS);
    if (!due) return;
    busy = true;
    last = now();
    try {
      const answer = await d.read().catch(() => null);
      // 403 is "in no party"; anything else that failed is tried again
      if (answer?.status !== 200 && answer?.status !== 403) return;
      inParty = answer.status === 200;
      seen = members;
    } finally {
      busy = false;
    }
  };
}
