/**
 * "Joined" / "Left" stand by the person's own name, never as a second entry. Who left keeps the row they had, without
 * values, until the word is over. Pure, unit-tested in test/overlay.
 */
import type { OverlayMember, OverlayRow } from './overlay-resolve';
import type { PartyNoticeLine } from './party-view';

export type PartyWord = { id: number; text: 'Joined' | 'Left' | 'Left party'; until: number };
/** Where somebody's row was: aboard a ship, a row of its own, or a name without telemetry. */
export type Place = { ship: string | null; index: number; quiet: boolean; name: string; missingSince?: number };
export type Gone = Place & { word: PartyWord };
/** The server may drop somebody a moment before the own log says they left: their place is remembered this long. */
const KEEP_MS = 30_000;

const low = (s: string) => s.toLowerCase();

/** The newest word about each person. */
export function partyWords(notices: PartyNoticeLine[]): Map<string, PartyWord> {
  return new Map(notices.map((n) => [low(n.name), { id: n.id, text: n.kind === 'joined' ? 'Joined' : 'Left', until: n.until }]));
}

/** Notes where everybody drawn in the party section is. */
export function keepPlaces(memory: Map<string, Place>, rows: OverlayRow[], quiet: Array<{ name: string }>, now: number): void {
  const here = new Set<string>();
  const put = (name: string, ship: string | null, index: number, isQuiet: boolean) => {
    here.add(low(name));
    memory.set(low(name), { name, ship, index, quiet: isQuiet });
  };
  rows.forEach((r, i) => (r.kind === 'member' ? put(r.member.name, null, i, false) : r.crew.forEach((m, j) => put(m.name, r.ship.key, j, false))));
  quiet.forEach((q, i) => put(q.name, null, i, true));
  // counted from when somebody is first missing: the section may not have been redrawn for a long while before
  for (const [k, p] of memory) {
    if (here.has(k)) continue;
    p.missingSince ??= now;
    if (now - p.missingSince > KEEP_MS) memory.delete(k);
  }
}

/**
 * The rows to keep for those who left. `listed`: lower-cased names drawn elsewhere (still in the party after all, or
 * moved to an org below), who therefore get none.
 */
export function goneRows(words: Map<string, PartyWord>, memory: Map<string, Place>, listed: Set<string>, names: Map<string, string>): Gone[] {
  return [...words]
    .filter(([k, w]) => w.text === 'Left' && !listed.has(k))
    .map(([k, word]) => ({ ...(memory.get(k) ?? { ship: null, index: Infinity, quiet: true, name: names.get(k) ?? k }), word }))
    .sort((a, b) => a.index - b.index);
}

/** `list` with the kept entries back where they were. */
export function withGone<T>(list: T[], gone: Array<{ index: number; entry: T }>): T[] {
  const out = [...list];
  for (const g of gone) out.splice(Math.min(g.index, out.length), 0, g.entry);
  return out;
}

type Row = OverlayRow & { gone?: Gone };
export type QuietEntry = { key: string; name: string; word?: PartyWord; gone?: boolean };
export type DrawnSection<S> = Omit<S, 'rows'> & { rows: Row[]; quiet: QuietEntry[]; wordOf: (name: string) => PartyWord | undefined };
type Section = { rows: OverlayRow[]; party?: { quiet: Array<{ key: string; name: string }>; notices: PartyNoticeLine[] } | null };

/** Somebody who left and whose row is only kept for the word. */
export const isGone = (m: Pick<OverlayMember, 'userId'>) => m.userId.startsWith('gone:');

/**
 * The sections as drawn: a word by everybody who just joined or left, and the row of who left kept where it was.
 * One entry per person: who is listed in an org again says "Left party" there and has no row in the party.
 */
export function drawSections<S extends Section>(sections: S[], memory: Map<string, Place>, now: number): Array<DrawnSection<S>> {
  const notices = sections.flatMap((s) => s.party?.notices ?? []);
  const words = partyWords(notices);
  const names = new Map(notices.map((n) => [low(n.name), n.name]));
  const rowNames = (s: S) => s.rows.flatMap((r) => (r.kind === 'member' ? [r.member.name] : r.crew.map((m) => m.name))).map(low);
  const inOrgs = new Set(sections.filter((s) => !s.party).flatMap(rowNames));
  const movedWords = new Map([...words].flatMap(([k, w]) => (w.text === 'Left' && inOrgs.has(k) ? [[k, { ...w, text: 'Left party' as const }]] : [])));
  return sections.map((sec) => {
    const wordOf = (name: string) => (sec.party ? words.get(low(name)) : movedWords.get(low(name)));
    const quiet: QuietEntry[] = (sec.party?.quiet ?? []).map((q) => ({ ...q, word: wordOf(q.name) }));
    const base = { ...sec, quiet, wordOf, rows: sec.rows as Row[] };
    if (!sec.party) return base;
    keepPlaces(memory, sec.rows, sec.party.quiet, now);
    const listed = new Set([...inOrgs, ...rowNames(sec), ...sec.party.quiet.map((q) => low(q.name))]);
    const gone = goneRows(words, memory, listed, names);
    const member = (g: Gone): OverlayMember => ({ userId: `gone:${g.name}`, name: g.name, status: 'offline', health: null, o2: null, shipKey: null });
    const rows: Row[] = base.rows.map((r) => {
      if (r.kind !== 'ship') return r;
      const aboard = gone.filter((g) => !g.quiet && g.ship === r.ship.key);
      return aboard.length ? { ...r, crew: withGone(r.crew, aboard.map((g) => ({ index: g.index, entry: member(g) }))) } : r;
    });
    const ships = new Set(rows.flatMap((r) => (r.kind === 'ship' ? [r.ship.key] : [])));
    // whose ship is gone with them gets a row of their own where the ship stood
    const own = gone.filter((g) => !g.quiet && !(g.ship && ships.has(g.ship)));
    return {
      ...base,
      rows: withGone(rows, own.map((g) => ({ index: g.index, entry: { kind: 'member' as const, key: `gone:${g.name}`, gone: g, member: member(g) } as Row }))),
      quiet: withGone(quiet, gone.filter((g) => g.quiet).map((g) => ({ index: g.index, entry: { key: `gone:${g.name}`, name: g.name, word: g.word, gone: true } }))),
    };
  });
}
