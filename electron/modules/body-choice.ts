/**
 * Which figure, male or female, the player chose for themselves. Kept on this PC for signed-out and offline use, and
 * with the account, so that it is the same on every PC; the newest choice wins. Others get it beside the gear
 * (shared/telemetry/live-gear.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { GearBody } from '../../shared/telemetry/gear-set';

export type Choice = { body: GearBody; at: string };
/** By account; '' = chosen while signed out, and goes to whoever signs in next. */
type Kept = { by: Record<string, Choice>; last?: GearBody };
/** A choice from before it was kept with its time: any other one is newer. */
const OLD = new Date(0).toISOString();

const isChoice = (c: unknown): c is Choice => {
  const o = c as Partial<Choice> | null | undefined;
  return !!o && (o.body === 'm' || o.body === 'f') && typeof o.at === 'string' && !Number.isNaN(Date.parse(o.at));
};
const newest = (a?: Choice, b?: Choice): Choice | undefined => (a && b ? (Date.parse(b.at) > Date.parse(a.at) ? b : a) : (a ?? b));

export function bodyChoiceStore(d: {
  file: string;
  userId: () => string | null;
  /** The account's copy: without `choice` it is read, with one it is offered. null = no answer. */
  account: (choice?: Choice) => Promise<{ body: unknown; at: unknown } | null>;
  changed: (body: GearBody | null) => void;
  now?: () => number;
}) {
  let kept: Kept = { by: {} };
  try {
    const read = JSON.parse(fs.readFileSync(d.file, 'utf8')) as Kept;
    kept = { by: Object.fromEntries(Object.entries(read.by ?? {}).filter(([, c]) => isChoice(c))), last: read.last };
  } catch {
    // none yet
  }
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(d.file), { recursive: true });
      fs.writeFileSync(`${d.file}.tmp`, JSON.stringify(kept));
      fs.renameSync(`${d.file}.tmp`, d.file);
    } catch {
      // kept for this run; the account has it too
    }
  };

  /** The choice of whoever is signed in; undefined = never chose. */
  const mine = (): Choice | undefined => {
    const user = d.userId();
    return user ? newest(kept.by[user], kept.by['']) : kept.by[''];
  };
  /** What your own figure looks like; signed out, as you last saw it. */
  const current = (): GearBody | null => mine()?.body ?? (d.userId() ? null : (kept.last ?? null));

  let told: GearBody | null = current();
  const tell = () => {
    const body = current();
    if (body === told) return;
    told = body;
    d.changed(body);
  };

  function put(owner: string, choice: Choice): void {
    kept.by[owner] = choice;
    kept.last = choice.body;
    save();
    tell();
  }

  async function exchange(): Promise<void> {
    const user = d.userId();
    if (user) {
      const offered = mine();
      const answer = await d.account(offered).catch(() => null);
      // another account meanwhile: the answer is not theirs
      if (d.userId() === user && isChoice(answer)) {
        // chosen again while this was on its way: that one stays and goes next
        const best = newest(answer, kept.by[user] === offered ? undefined : kept.by[user])!;
        if (kept.by[''] && kept.by[''] === offered) delete kept.by[''];
        put(user, { body: best.body, at: best.at });
      }
    }
    tell();
  }
  let queue: Promise<void> = Promise.resolve();
  /** At the start, at every sign-in and out, and now and then: an offline choice goes, another PC's arrives. */
  const sync = (): Promise<void> => (queue = queue.then(exchange).catch(() => undefined));

  return {
    current,
    /** What goes beside the gear: only ever a choice somebody made. */
    chosen: (): GearBody | undefined => mine()?.body,
    choose(body: unknown): Promise<void> {
      if (body !== 'm' && body !== 'f') return queue;
      // made now, so newer than the one it replaces, also when this PC's clock is behind the one that made that
      const at = Math.max((d.now ?? Date.now)(), Date.parse(mine()?.at ?? OLD) + 1);
      put(d.userId() ?? '', { body, at: new Date(at).toISOString() });
      return sync();
    },
    /** What the page had kept by itself before the update; taken only while nothing else is known. */
    takeOld(body: unknown): Promise<void> {
      if ((body !== 'm' && body !== 'f') || kept.last || Object.keys(kept.by).length) return queue;
      put(d.userId() ?? '', { body, at: OLD });
      return sync();
    },
    sync,
  };
}
