/**
 * Who is in this ship with you, as far as they share it with you (electron/modules/telemetry/page-crew.ts -> CrewWidget).
 * The server says who shares a ship; without its word nobody is put aboard.
 */
import { buildRow, eventView, isNoiseEvent, type BoardEvent, type Live, type Row } from './live-model';

export type CrewMate = {
  /** List key. From an org board also the id of their body cam. */
  id: string;
  name: string;
  /** The org their telemetry opens through; '' = through the party. */
  org: string;
  /** Their row: seat, role, vitals. */
  row: Row;
  /** What happened to them lately, newest first. */
  events: { at: string; text: string; /** The word in front of it. */ tag?: string }[];
};

const text = (x: unknown, max = 64): string => (typeof x === 'string' ? x.slice(0, max) : '');

/** One board's answer -> the others in your ship. null = this board does not have you in a ship. */
export function crewOf(body: any, tag: string, now: number, self: string | null): CrewMate[] | null {
  const players: Array<Live & { shipKey?: unknown; you?: boolean }> = Array.isArray(body?.players) ? body.players : [];
  const isYou = (p: (typeof players)[number]) => p?.you === true || (!!self && p?.userId === self);
  // A key means something only inside the answer it came with.
  const key = text(players.find(isYou)?.shipKey, 200);
  if (!key) return null;
  const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(body.timeline) ? body.timeline : [];
  const out: CrewMate[] = [];
  for (const p of players) {
    if (!p?.userId || p.shipKey !== key || isYou(p)) continue;
    try {
      const theirs = timeline.filter((e) => e.userId === p.userId);
      out.push({
        id: p.userId, name: text(p.username) || 'Unknown player', org: tag, row: buildRow(p, { now, events: theirs }),
        events: theirs.filter((e) => text(e.summary, 200) && !isNoiseEvent(e)).slice(0, 5).map((e) => {
          const v = eventView({ ...e, summary: text(e.summary, 200) });
          return { at: e.at, text: v.text, tag: v.kind === 'vitals' ? 'Vitals' : v.tag };
        }),
      });
    } catch {
      /* not a row we know */
    }
  }
  return out;
}

/** The boards put together: each person once, from the first board that has them (org boards first: those can be opened). */
export function joinCrews(lists: (CrewMate[] | null)[]): CrewMate[] {
  const seen = new Set<string>();
  return lists
    .flatMap((l) => l ?? [])
    .filter((m) => !seen.has(m.name) && !!seen.add(m.name))
    .sort((a, b) => Number(b.row.role === 'Pilot') - Number(a.row.role === 'Pilot') || a.name.localeCompare(b.name));
}
