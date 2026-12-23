/**
 * Which change of the wallet balance was the pay for which finished contract. Pure.
 *
 * The game says nowhere what a contract paid: the Game.log has the end of the contract, the telemetry has the
 * balance. Tying the two together is a conclusion, so the rules are strict and anything in doubt means no amount.
 * (The Telemetry timeline and the Spending page guess more loosely, and say so; they do not use this.)
 *
 * Not catchable: money from another player, or a fine, in the very same moment. Neither is in the log.
 */

/** A contract's end, as far as this PC knows it. */
export type PayContract = {
  id: string;
  endedAt: string;
  /** It ended as Complete. */
  complete: boolean;
  /** Read while it happened, not from an old log or a backup. */
  live: boolean;
  /** The game's channel folder ('LIVE', 'PTU', ...) and mode. */
  channel: string;
  gameMode: string;
  contractId?: string;
  contractName?: string;
  /** Somebody shared it with the player. */
  shared: boolean;
  /** From accepting to finishing. Only 'alone' counts; not knowing is 'unknown'. */
  party: 'alone' | 'party' | 'unknown';
};

/** One balance change from the telemetry: + is money in. */
export type PayChange = { at: string; delta: number; previousReadingAt?: string };

/** What else happened around that time. */
export type PayFacts = {
  changes: readonly PayChange[];
  /** Every contract that ended, however it ended; the contract itself may be among them. */
  ends: ReadonlyArray<{ id: string; at: string }>;
  /** Times of purchases, refuelling, ship services, insurance claims and money sent. */
  spent: readonly string[];
  /** Times of cargo sales. */
  cargoSales: readonly string[];
};

export type PayRefusal =
  | 'too-early'
  | 'not-complete'
  | 'not-live'
  | 'not-the-live-game'
  | 'unknown-contract'
  | 'party'
  | 'shared'
  | 'other-contract'
  | 'no-change'
  | 'several-changes'
  | 'not-an-increase'
  | 'timing'
  | 'gap'
  | 'spending'
  | 'cargo-sale';

export type PayMatch = { amount: number } | { no: PayRefusal };

const OTHER_CONTRACT_MS = 15_000;
/** The stretch around the end in which there may be exactly one change, and nothing bought or sent. */
const BEFORE_MS = 3000;
const AFTER_MS = 10_000;
/** The stretch in which that one change has to arrive. */
const ARRIVES_EARLY_MS = 1000;
const ARRIVES_LATE_MS = 4000;
const MAX_GAP_MS = 2000;
/** A sale's money can arrive this long after it. */
const CARGO_MS = 3 * 60_000;

/** Ask at `now`: before every stretch above is over, the answer is 'too-early' and may still become a match. */
export function contractPay(c: PayContract, facts: PayFacts, now: number): PayMatch {
  const end = Date.parse(c.endedAt);
  if (!c.complete) return { no: 'not-complete' };
  if (!c.live || !Number.isFinite(end)) return { no: 'not-live' };
  if (c.channel.toUpperCase() !== 'LIVE' || c.gameMode !== 'PU') return { no: 'not-the-live-game' };
  if (!c.contractId && !c.contractName) return { no: 'unknown-contract' };
  if (c.shared) return { no: 'shared' };
  if (c.party !== 'alone') return { no: 'party' };
  if (now < end + OTHER_CONTRACT_MS) return { no: 'too-early' };

  // A time that cannot be read counts as inside every stretch: in doubt, no amount.
  const within = (iso: string, before: number, after: number) => {
    const t = Date.parse(iso);
    return !Number.isFinite(t) || (t >= end - before && t <= end + after);
  };
  if (facts.ends.some((o) => o.id !== c.id && within(o.at, OTHER_CONTRACT_MS, OTHER_CONTRACT_MS))) return { no: 'other-contract' };
  if (facts.spent.some((at) => within(at, BEFORE_MS, AFTER_MS))) return { no: 'spending' };
  if (facts.cargoSales.some((at) => within(at, CARGO_MS, AFTER_MS))) return { no: 'cargo-sale' };

  const near = facts.changes.filter((x) => within(x.at, BEFORE_MS, AFTER_MS));
  if (!near.length) return { no: 'no-change' };
  if (near.length > 1) return { no: 'several-changes' };
  const [change] = near;
  if (!(Number.isFinite(change.delta) && change.delta > 0)) return { no: 'not-an-increase' };
  const at = Date.parse(change.at);
  if (!(at >= end - ARRIVES_EARLY_MS && at <= end + ARRIVES_LATE_MS)) return { no: 'timing' };
  const gap = at - Date.parse(change.previousReadingAt ?? '');
  if (!(gap >= 0 && gap <= MAX_GAP_MS)) return { no: 'gap' };
  return { amount: change.delta };
}
