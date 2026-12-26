/**
 * What goes beside a telemetry snapshot as `gear`, for those the player shares "Gear and injuries" with
 * (server: telemetry/gear.ts). Class names only: no entity ids, no display names, no times.
 */
import type { LiveKit } from '../../electron/modules/kit-store';
import type { KitView, KitViewItem } from './kit';
import type { GearBody } from './gear-set';

const SLOTS = ['helmet', 'core', 'arms', 'legs', 'undersuit', 'backpack', 'primary1', 'primary2', 'sidearm', 'gadget'] as const;
type Slot = (typeof SLOTS)[number];
/** The server's rule for a class name: the longest run of digits in one is 5, an entity id has more. */
const CLASS = /^(?!.*\d{6})[a-z0-9][a-z0-9_-]{2,95}$/;

export type LiveGear = {
  /** A slot that is left out is empty or not known. */
  slots: Partial<Record<Slot, string>>;
  helmetAt?: 'head' | 'belt' | 'hand';
  /** The slot whose item is in the hand; null = nothing in the hand; left out = not known. */
  hand?: Slot | null;
  /** Treatment tier per part. Left out = not known; the log can never say that nobody is hurt, so never {}. */
  injuries?: Partial<Record<'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR', 1 | 2 | 3>>;
  /** Which figure the player chose for themselves. Left out = never chose (and older apps). */
  body?: GearBody;
};

/** The figure a person is drawn with, from what they send: THEIRS, never the viewer's. Nothing known = male. */
export const bodyOf = (gear: unknown): GearBody => ((gear as { body?: unknown } | null | undefined)?.body === 'f' ? 'f' : 'm');

const GUN = /_(pistol|rifle|smg|lmg|shotgun|sniper|launcher|crossbow)(_|$)/;
const classOf = (cls: string): string | undefined => (CLASS.test(cls.toLowerCase()) ? cls.toLowerCase() : undefined);

/** undefined: nothing is known, so nothing is sent. */
export function liveGear(kit: LiveKit, body?: GearBody): LiveGear | undefined {
  const slots: LiveGear['slots'] = {};
  for (const slot of SLOTS) {
    const item = kit.slots[slot];
    const cls = item && !item.lost ? classOf(item.cls) : undefined; // lost: left on the body at death
    if (cls) slots[slot] = cls;
  }
  const out: LiveGear = { slots };

  const held = kit.slots.hand;
  if (held === null) out.hand = null;
  else if (held && !held.lost) {
    // a drawn gun has left its place in the kit; it is listed there, with the hand pointing at it
    const cls = classOf(held.cls);
    // one picked up has no place it came from: a gun takes a free gun place, anything else is left out. With nothing
    // else known about them, nothing is made up.
    const free = cls && GUN.test(cls) && Object.keys(slots).length ? (cls.includes('_pistol') ? ['sidearm' as const] : (['primary1', 'primary2'] as const)).find((s) => !slots[s]) : undefined;
    const from = kit.handFrom ? SLOTS.find((s) => s === kit.handFrom) : free;
    if (from && cls && !slots[from]) {
      slots[from] = cls;
      out.hand = from;
    }
  }
  if (slots.helmet) out.helmetAt = kit.helmetAt;

  const injuries = Object.entries(kit.injuries).map(([part, i]) => [part, i.tier] as const);
  if (injuries.length) out.injuries = Object.fromEntries(injuries);
  // the body never goes alone: apps from before it would draw an empty figure
  if (!Object.keys(slots).length && out.hand === undefined && !out.injuries) return undefined;
  if (body) out.body = body;
  return out;
}

const PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const;

/**
 * Another player's `gear`, as the page draws a kit. It comes from somebody else's app, so only what makes sense is
 * taken. It says nothing of times, so their injuries carry none.
 */
export function kitFromGear(raw: unknown, nameOf: (cls: string) => string): LiveKit | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const g = raw as Partial<LiveGear>;
  const slots: KitView['slots'] = {};
  for (const slot of SLOTS) {
    const sent = g.slots?.[slot];
    const cls = typeof sent === 'string' ? classOf(sent) : undefined;
    if (cls) slots[slot] = { cls, name: nameOf(cls), lost: false } satisfies KitViewItem;
  }
  let handFrom: LiveKit['handFrom'] = null;
  const held = SLOTS.find((s) => s === g.hand);
  if (g.hand === null) slots.hand = null;
  else if (held && slots[held]) {
    // as on your own page: what is in the hand has left its place
    slots.hand = slots[held];
    slots[held] = null;
    handFrom = held;
  }
  const injuries: LiveKit['injuries'] = {};
  for (const part of PARTS) {
    const tier = g.injuries?.[part];
    if (tier === 1 || tier === 2 || tier === 3) injuries[part] = { tier, at: '' };
  }
  // hurt limbs are shown also when nothing they wear is known
  if (!Object.keys(slots).length && !Object.keys(injuries).length) return undefined;
  const helmetAt = g.helmetAt === 'belt' || g.helmetAt === 'hand' ? g.helmetAt : 'head';
  return { slots, helmetAt, handFrom, lost: false, fullAt: null, injuries };
}
