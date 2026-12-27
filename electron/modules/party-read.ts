/**
 * The party's list, read by the app itself so that the build order knows the party's gear without the Party page ever
 * being opened: once at the start, again when somebody joins or leaves, and while in a party every ten minutes. The same
 * read the page does; its answer reaches the order through `onPageAnswer`, and a page's own good read counts as this
 * one. While the server has trouble it is asked less and less.
 */
export const EVERY_MS = 10 * 60_000;
/** Not sooner than this after the last read, also when the party changes or a read failed. */
export const MIN_GAP_MS = 60_000;
/** The wait after one failed read, after two, and so on. */
export const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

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
  let failed = 0;

  async function look(): Promise<void> {
    const gap = failed ? BACKOFF_MS[Math.min(failed, BACKOFF_MS.length) - 1] : MIN_GAP_MS;
    if (busy || !d.on() || now() - last < gap) return;
    const members = d.members();
    const due = seen === null || members !== seen || ((inParty || members !== '') && now() - last >= EVERY_MS);
    if (!due) return;
    busy = true;
    last = now();
    try {
      const answer = await d.read().catch(() => null);
      // 403 is "in no party"; anything else that failed is tried again
      if (answer?.status !== 200 && answer?.status !== 403) return void failed++;
      failed = 0;
      inParty = answer.status === 200;
      seen = members;
    } finally {
      busy = false;
    }
  }

  return Object.assign(look, {
    /** A page has just read the same list, and it was good: no need to ask again. */
    heard(): void {
      last = now();
      inParty = true;
      seen = d.members();
      failed = 0;
    },
  });
}
