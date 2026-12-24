/**
 * One story of the kill feed as plain data, and what the entry says about it. Pure: no Vue, no parsing.
 * What is not known is left out of the story, and then out of the sentence: never "Unknown".
 */

/** `id`: what its page is asked for (ship: class code, weapon: item code, place: map id). No id, no link. */
export type Named = { name: string; id?: string; npc?: boolean };
/** `id`: handle, or the NPC's code. `proven`: known to have a profile page. */
export type Person = { name: string; id?: string; org?: string; npc?: boolean; you?: boolean; proven?: boolean };

export type StoryKind = 'destroyed' | 'killed' | 'own-blown' | 'crash' | 'bump';

export type Story = {
  id: string;
  /** ISO time of the event. */
  at: string;
  kind: StoryKind;
  /** Who did it; in a crash or a self-destruct, whose ship it was. */
  who?: Person;
  /** Who it was done to (destroyed: the ship's owner). */
  whom?: Person;
  /** When the game names more than one on a side. */
  whoAlso?: Person[];
  whomAlso?: Person[];
  /** The ship somebody was flying when they were killed or died (not the lost ship of a wreck). */
  inShip?: Named;
  /** The ship that was lost; in a bump, the ship that hit. */
  ship?: Named;
  /** What was crashed into or hit. `thing` without an id is plain words ("the ground"). */
  into?: { person?: Person; ship?: Named; thing?: Named };
  /** Plain words, e.g. "In combat". */
  cause?: string;
  weapon?: Named;
  /** The part of the ship that hit, e.g. "tail". */
  part?: string;
  aboard?: Array<Person & { died?: boolean }>;
  /** The owner is known to have been flying. */
  flew?: boolean;
  place?: Named;
  /** 'AC' shows as a badge; 'PU' only as a row of the opened entry. */
  mode?: 'AC' | 'PU';
  /** For the opened entry only: your ship when it was not the one lost, and the kind of damage in plain words. */
  yourShip?: Named;
  damage?: string;
  /** The other person, for the opened entry: org by its full name (`id`: its tag), and e.g. "Member since 2019". */
  about?: { name: string; org?: Named; note?: string };
};

/** purple = you got somebody; red = you lost your ship or your life; none = other people. */
export type Tone = 'win' | 'loss' | 'other';

export function toneOf(s: Story): Tone {
  const lost =
    !!s.aboard?.some((p) => p.you) ||
    (s.kind === 'killed' || s.kind === 'destroyed' ? !!s.whom?.you : s.kind !== 'bump' && !!s.who?.you);
  if (lost) return 'loss';
  return (s.kind === 'killed' || s.kind === 'destroyed') && s.who?.you ? 'win' : 'other';
}

/** A piece of the sentence; the text pieces carry their own spaces. */
export type Piece =
  | { text: string }
  | { you: string }
  | { person: Person; possessive?: boolean }
  | { ship: Named }
  | { thing: Named };

const t = (text: string): Piece => ({ text });
const subject = (p: Person): Piece => (p.you ? { you: 'You' } : { person: p });
const object = (p: Person): Piece => (p.you ? { you: 'you' } : { person: p });
/** "your Gladius", "Brack's Gladius", "somebody's Gladius", "an NPC Gladius". */
function owned(owner: Person | undefined, ship: Named | undefined, start = false): Piece[] {
  const what: Piece = ship ? { ship } : t('ship');
  if (owner?.you) return [{ you: start ? 'Your' : 'your' }, t(' '), what];
  if (owner) return [{ person: owner, possessive: true }, t(' '), what];
  if (ship?.npc) return [t(start ? 'An NPC ' : 'an NPC '), what];
  return [t(start ? 'Somebody’s ' : 'somebody’s '), what];
}

function target(into: Story['into']): Piece[] {
  if (!into) return [];
  if (into.ship) return into.person ? owned(into.person, into.ship) : [{ ship: into.ship }];
  if (into.person) return [object(into.person)];
  return into.thing ? [{ thing: into.thing }] : [];
}

/** Whose ship the story is about. */
const ownerOf = (s: Story) => (s.kind === 'destroyed' ? s.whom : s.who);

/** Somebody else's ship you were in: "You and 2 others died when …". null = the usual sentence. */
function ride(s: Story): Piece[] | null {
  const me = s.aboard?.find((p) => p.you);
  const owner = ownerOf(s);
  if (!me || owner?.you || s.kind === 'killed' || s.kind === 'bump' || (s.kind === 'destroyed' && s.who?.you)) return null;
  const others = deaths(s).filter((p) => !p.you);
  const lead: Piece[] = !me.died
    ? [t('You were aboard when ')]
    : [{ you: 'You' }, ...(others.length === 1 ? [t(' and '), object(others[0])] : others.length ? [t(` and ${others.length} others`)] : []), t(' died when ')];
  const ship: Piece = s.ship ? { ship: s.ship } : t('ship');
  if (s.kind === 'destroyed') return [...lead, ...owned(owner, s.ship), t(' was destroyed'), ...(s.who ? [t(' by '), object(s.who)] : [])];
  if (s.kind === 'own-blown') return [...lead, ...owned(owner, s.ship), t(' self-destructed')];
  const into = target(s.into);
  return [...lead, ...(s.flew && owner ? [subject(owner), t(' crashed their '), ship] : [...owned(owner, s.ship), t(' crashed')]), ...(into.length ? [t(' into '), ...into] : [])];
}

export function sentence(s: Story): Piece[] {
  const mineToTell = ride(s);
  if (mineToTell) return mineToTell;
  const { who, whom, ship } = s;
  const into = target(s.into);
  const more = (list: Person[] | undefined) => (list ?? []).flatMap((p) => [t(' and '), object(p)]);
  switch (s.kind) {
    case 'killed':
      if (who && whom) return [subject(who), ...more(s.whoAlso), t(' killed '), object(whom), ...more(s.whomAlso)];
      if (whom) return [subject(whom), ...more(s.whomAlso), t(' died')];
      return who ? [subject(who), ...more(s.whoAlso), t(' killed somebody')] : [t('Somebody died')];
    case 'destroyed':
      if (who) return [subject(who), t(' destroyed '), ...owned(whom, ship)];
      return [...owned(whom, ship, true), t(' was destroyed')];
    case 'own-blown':
      if (!who) return [...owned(undefined, ship, true), t(' was blown up by its owner')];
      if (who.you) return [{ you: 'You' }, t(' blew up your own '), ship ? { ship } : t('ship')];
      return [{ person: who }, t(' blew up their own '), ship ? { ship } : t('ship')];
    case 'crash': {
      const onto = into.length ? [t(' into '), ...into] : [];
      if (who?.you) return [{ you: 'You' }, t(' crashed your '), ship ? { ship } : t('ship'), ...onto];
      return [...owned(who, ship, true), t(' crashed'), ...onto];
    }
    case 'bump': {
      const hit = into.length ? into : [t('something')];
      // a part is somebody's ship's part, also when the ship has no name
      if (ship || s.part) return [...owned(who, ship, true), ...(s.part ? [t(`’s ${s.part}`)] : []), t(' hit '), ...hit];
      return [who ? subject(who) : t('Something'), t(' hit '), ...hit];
    }
  }
}

export type Aboard = { died: Person[]; alive: Person[] };

/** The person the sentence is about losing something: their row would only repeat it. */
const named = (s: Story) => (s.kind === 'killed' || s.kind === 'destroyed' ? s.whom : s.who);
const same = (a: Person, b?: Person) => !!b && (a.you ? !!b.you : !b.you && a.name === b.name);

/**
 * The people rows of the opened entry, everybody. None when only the one in the sentence was aboard, unless your
 * death is the thing to tell.
 */
export function people(s: Story): Aboard {
  const all = s.aboard ?? [];
  const onlyNamed = all.length === 1 && same(all[0], named(s)) && !(all[0].you && all[0].died);
  if (onlyNamed) return { died: [], alive: [] };
  return { died: all.filter((p) => p.died), alive: all.filter((p) => !p.died) };
}

const deaths = (s: Story) => s.aboard?.filter((p) => p.died) ?? [];

/** Is there anything the closed entry does not say? The normal universe alone is no reason to open one. */
export function hasMore(s: Story): boolean {
  if (s.kind === 'bump') return false;
  const rows = people(s);
  return !!(rows.died.length || rows.alive.length || (s.part && s.kind === 'crash') || s.yourShip || s.damage || s.about?.org || s.about?.note);
}

/** The word on the button: what is inside. */
export function insideWord(s: Story): { text: string; icon?: 'died' | 'aboard' } {
  const rows = people(s);
  if (rows.died.length > 1) return { text: `${rows.died.length} died`, icon: 'died' };
  if (rows.died.length) return { text: rows.died[0].you ? 'You died' : '1 died', icon: 'died' };
  if (rows.alive.length) return { text: `${rows.alive.length} aboard`, icon: 'aboard' };
  return { text: 'Details' };
}

/** Your own events with two or more known deaths start open. */
export const startsOpen = (s: Story): boolean => toneOf(s) !== 'other' && deaths(s).length > 1;

/** "Took you and Marrow with it": a crash whose owner is known to have died, and somebody else with them. */
export function took(s: Story): Piece[] | null {
  if (s.kind !== 'crash' || !s.who || ride(s)) return null; // the sentence already says who
  const dead = deaths(s);
  if (!dead.some((p) => same(p, s.who))) return null;
  const others = dead.filter((p) => !same(p, s.who)).sort((a, b) => Number(!!b.you) - Number(!!a.you));
  if (!others.length) return null;
  const rest: Piece[] =
    others.length === 1 ? [] : others.length === 2 ? [t(' and '), object(others[1])] : [t(` and ${others.length - 1} others`)];
  return [t('Took '), object(others[0]), ...rest, t(' with it')];
}
