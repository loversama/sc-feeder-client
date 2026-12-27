/**
 * The Party page's row of members without telemetry: the server's `quiet` list, plus those only the player's own log
 * names (kept in the app). Pure, unit-tested in test/overlay.
 */
import type { LogParty } from './log-party';

export type PartyNames = {
  names: string[];
  /** Marked by the game, named by nobody. */
  more: number;
  /** The server has no party for us, the own log has one. */
  alone: boolean;
  /** The name the server says we are in the party under, when it is not our own handle. */
  playingAs: string | null;
  /** false: RSI's pages did not bear that name out, so the party does not go by it. */
  playingAsOk: boolean;
};

const low = (s: string) => s.toLowerCase();

/** `answer`: GET /telemetry/board/party (null = no answer). `log`: null = the game is not running. */
export function partyNames(answer: { status: number; body: any } | null, log: LogParty | null): PartyNames {
  const none: PartyNames = { names: [], more: 0, alone: false, playingAs: null, playingAsOk: true };
  const text = (x: unknown): x is string => typeof x === 'string' && x !== '';
  const playingAs = text(answer?.body?.playingAs) ? answer!.body.playingAs : null;
  const playingAsOk = answer?.body?.playingAsOk !== false;
  if (answer?.status === 403) {
    const marked = log?.marked ?? 0;
    const names = log?.names ?? [];
    // a refused name is normally in no party, and the refusal says so
    const refused = playingAsOk ? none : { ...none, playingAs, playingAsOk };
    return names.length || marked ? { ...refused, alone: true, names, more: Math.max(0, marked - names.length) } : refused;
  }
  if (answer?.status !== 200 || !answer.body) return none;
  const players: any[] = Array.isArray(answer.body.players) ? answer.body.players : [];
  const carded = players.filter((p) => !p?.you).map((p) => p?.username).filter(text);
  const gone = new Set(log?.left);
  const quiet: string[] = (Array.isArray(answer.body.quiet) ? answer.body.quiet : []).map((q: any) => q?.name).filter((n: unknown): n is string => text(n) && !gone.has(low(n)));
  const listed = new Set([...carded, ...quiet, ...players.filter((p) => p?.you).map((p) => p?.username).filter(text), ...(playingAs ? [playingAs] : [])].map(low));
  const own = (log?.names ?? []).filter((n) => !listed.has(low(n)));
  const others = players.filter((p) => !p?.you).length + quiet.length + own.length;
  return { names: [...quiet, ...own], more: Math.max(0, (log?.marked ?? 0) - others), alone: false, playingAs, playingAsOk };
}

/** A new party is linked only once the creator's game shows the friend: say so for this long, at most. */
export const WAITING_MS = 15 * 60_000;

/** The player has just created a party and the server links nobody to them yet (403: no party there). */
export function waitingToSee(answer: { status: number; body: any } | null, log: LogParty | null, now = Date.now()): boolean {
  if (answer?.status !== 403 || log?.created === undefined || answer.body?.playingAsOk === false) return false;
  return now - log.created < WAITING_MS;
}
