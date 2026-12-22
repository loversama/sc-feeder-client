/**
 * What goes beside a telemetry snapshot as `gear`, for those the player shares "Gear and injuries" with
 * (server: telemetry/gear.ts). Class names only: no entity ids, no display names, no times.
 */
import type { LiveKit } from '../../electron/modules/kit-store';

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
};

const classOf = (cls: string): string | undefined => (CLASS.test(cls.toLowerCase()) ? cls.toLowerCase() : undefined);

/** undefined: nothing is known, so nothing is sent. */
export function liveGear(kit: LiveKit): LiveGear | undefined {
  const slots: LiveGear['slots'] = {};
  for (const slot of SLOTS) {
    const item = kit.slots[slot];
    const cls = item && !item.lost ? classOf(item.cls) : undefined; // lost: left on the body at death
    if (cls) slots[slot] = cls;
  }
  const out: LiveGear = { slots };

  const held = kit.slots.hand;
  if (held === null) out.hand = null;
  else if (held && !held.lost && kit.handFrom) {
    // a drawn gun has left its place in the kit; it is listed there, with the hand pointing at it
    const from = SLOTS.find((s) => s === kit.handFrom);
    const cls = classOf(held.cls);
    if (from && cls && !slots[from]) {
      slots[from] = cls;
      out.hand = from;
    }
  }
  if (slots.helmet) out.helmetAt = kit.helmetAt;

  const injuries = Object.entries(kit.injuries).map(([part, i]) => [part, i.tier] as const);
  if (injuries.length) out.injuries = Object.fromEntries(injuries);
  return Object.keys(slots).length || out.hand !== undefined || out.injuries ? out : undefined;
}
