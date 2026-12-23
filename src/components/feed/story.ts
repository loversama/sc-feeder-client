/**
 * One story of the kill feed as plain data, and what the entry says about it. Pure: no Vue, no parsing.
 * What is not known is left out of the story, and then out of the sentence: never "Unknown".
 */

/** `id`: what its page is asked for (ship: class code, weapon: item code, place: map id). No id, no link. */
export type Named = { name: string; id?: string };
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
  place?: Named;
  /** Only for what is not the normal universe. */
  mode?: 'AC';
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
/** "your Gladius", "Brack's Gladius", "a Gladius" (no owner known). */
function owned(owner: Person | undefined, ship: Named | undefined, start = false): Piece[] {
  const what: Piece = ship ? { ship } : t('ship');
  if (owner?.you) return [{ you: start ? 'Your' : 'your' }, t(' '), what];
  if (owner) return [{ person: owner, possessive: true }, t(' '), what];
  return [t(start ? 'A ' : 'a '), what];
}

function target(into: Story['into']): Piece[] {
  if (!into) return [];
  if (into.ship) return into.person ? owned(into.person, into.ship) : [{ ship: into.ship }];
  if (into.person) return [object(into.person)];
  return into.thing ? [{ thing: into.thing }] : [];
}

export function sentence(s: Story): Piece[] {
  const { who, whom, ship } = s;
  const into = target(s.into);
  switch (s.kind) {
    case 'killed':
      if (who && whom) return [subject(who), t(' killed '), object(whom)];
      if (whom) return [subject(whom), t(' died')];
      return who ? [subject(who), t(' killed somebody')] : [t('Somebody died')];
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
      if (ship) return [...owned(who, ship, true), ...(s.part ? [t(`’s ${s.part}`)] : []), t(' hit '), ...hit];
      return [who ? subject(who) : t('Something'), t(' hit '), ...hit];
    }
  }
}

/** What the panel's head says when the place is not known. */
export function heading(s: Story): string {
  if (s.kind === 'own-blown') return 'Self-destruct';
  if (s.kind === 'crash') return 'Crash';
  return s.kind === 'destroyed' && s.who ? 'Ship destroyed' : 'Ship lost';
}

export type Aboard = { died: Person[]; alive: Person[]; more: number };
const SHOWN = 6;

/**
 * The people rows. Up to six are all shown; from seven on five and "+n more", you always among them and the dead
 * first. No row when nobody but the one in the sentence was aboard, unless your death is the thing to tell.
 */
export function people(s: Story): Aboard {
  const all = s.aboard ?? [];
  const named = s.kind === 'killed' || s.kind === 'destroyed' ? s.whom : s.who;
  const same = (a: Person, b?: Person) => !!b && (a.you ? !!b.you : a.name === b.name);
  const onlyNamed = all.length === 1 && same(all[0], named) && !(all[0].you && all[0].died);
  if (!all.length || onlyNamed) return { died: [], alive: [], more: 0 };
  let shown = all;
  if (all.length > SHOWN) {
    const rank = (p: (typeof all)[number]) => (p.you ? 0 : p.died ? 1 : 2);
    const keep = new Set([...all].sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN - 1));
    shown = all.filter((p) => keep.has(p));
  }
  return { died: shown.filter((p) => p.died), alive: shown.filter((p) => !p.died), more: all.length - shown.length };
}
