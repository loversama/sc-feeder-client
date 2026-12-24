/** The words of the On foot page. */
import type { BodyPart, Injuries, InjuryTier } from '../../../shared/telemetry/injuries';
import { shieldFaceColor } from '../../../shared/telemetry/live-model';
import { KIT_SLOTS, type KitSlot, type KitView } from '../../../shared/telemetry/kit';

export const SLOT_NAMES: Record<KitSlot, string> = {
  hand: 'In hand', primary1: 'Primary 1', primary2: 'Primary 2', sidearm: 'Sidearm', helmet: 'Helmet', core: 'Core',
  arms: 'Arms', legs: 'Legs', undersuit: 'Undersuit', backpack: 'Backpack', gadget: 'Gadget',
};
const ORDER: KitSlot[] = ['hand', 'primary1', 'primary2', 'sidearm', 'helmet', 'core', 'arms', 'legs', 'undersuit', 'backpack', 'gadget'];

/** `cls` = the game's class name of what is there; the page and the model of it go by that. */
export type GearRow = { slot: KitSlot; label: string; name: string; note: string; state: 'worn' | 'empty' | 'unknown' | 'lost'; cls?: string };

/** The places whose thing is shown as a side picture: weapons and tools. Armour stays words. */
export const PICTURED: ReadonlySet<KitSlot> = new Set(['hand', 'primary1', 'primary2', 'sidearm', 'gadget']);

/** Where a weapon is carried. Armour is worn, which is the normal case and is not written. */
const AT: Partial<Record<KitSlot, string>> = { primary1: 'Back', primary2: 'Back', sidearm: 'Hip', backpack: 'Back' };

/** Every place, in reading order. A place the log never mentioned is unknown, not empty. */
export function gearRows(kit: KitView): GearRow[] {
  return ORDER.map((slot) => {
    const item = kit.slots[slot];
    const row = { slot, label: SLOT_NAMES[slot], note: '' };
    if (item === undefined) return { ...row, name: slot === 'hand' ? 'Nothing' : '—', state: 'unknown' as const };
    if (item === null) return { ...row, name: slot === 'hand' ? 'Nothing' : 'Empty', state: 'empty' as const };
    if (item.lost) return { ...row, name: item.name, note: 'Lost', state: 'lost' as const, cls: item.cls };
    // where it is, only as far as the game says: a gadget's place is not known
    const note = slot === 'helmet' ? { head: '', belt: 'On belt', hand: 'In hand' }[kit.helmetAt] : AT[slot] ?? '';
    return { ...row, name: item.name, note, state: 'worn' as const, cls: item.cls };
  });
}

/** Is there anything to draw: something worn, or a hurt limb, which is shown also before anything worn is known. */
export const kitShows = (kit: (KitView & { injuries?: Injuries }) | null | undefined): boolean => kitKnown(kit) || !!Object.keys(kit?.injuries ?? {}).length;
/** Has the log said anything about what is worn? */
export const kitKnown = (kit: KitView | null | undefined): boolean => !!kit && KIT_SLOTS.some((s) => kit.slots[s]);

export const PART_NAMES: Record<BodyPart, string> = { head: 'Head', torso: 'Torso', armL: 'Left arm', armR: 'Right arm', legL: 'Left leg', legR: 'Right leg' };
/** The colours of a shield side that is low, lower and gone: amber, orange, red. */
export const TIER_COLOURS: Record<InjuryTier, string> = { 1: shieldFaceColor(0), 2: shieldFaceColor(30), 3: shieldFaceColor(50) };

/** Hover text of a tier: the game counts them backwards, which nobody would guess. */
export const TIER_NOTE = 'Tier 1 is the most serious';
/** "Last worn 19:41", with the day when it was not today. */
export function wornLabel(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = d.toDateString() === new Date(now).toDateString() ? '' : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, `;
  return `Last worn ${day}${time}`;
}
export type InjuryRow = { part: BodyPart; name: string; tier: InjuryTier; when: string };

/** Worst first. Only what was reported: a part without a report is not listed, and nothing is called healthy. */
export function injuryRows(injuries: Injuries | undefined, now: number): InjuryRow[] {
  return (Object.entries(injuries ?? {}) as [BodyPart, { tier: InjuryTier; at: string }][])
    .sort(([, a], [, b]) => a.tier - b.tier)
    .map(([part, { tier, at }]) => {
      const min = Math.floor((now - Date.parse(at)) / 60_000);
      // another player's injuries come without a time: none is made up
      const when = !at ? '' : min >= 1 ? `Reported ${min} min ago` : 'Reported just now';
      return { part, name: PART_NAMES[part], tier, when };
    });
}

/**
 * The Gear list never scrolls: it takes the largest of its forms that fits whole.
 * 0: only on the large On foot page, big rows with big pictures, the armour with pictures too.
 * 1: large pictures, a line per piece. 2: small pictures, the armour two side by side. 3: words only, the armour in one
 * line. When even that is too high, the last rows stand behind "+N more".
 */
export type GearForm = 0 | 1 | 2 | 3;
export type GearFit = { form: GearForm; /** Weapon rows shown in form 3; all of them unless it is too high. */ weapons: number };
/** A weapon row's kind: with a model (the long ones are the rifles), or words only. */
export type GearShape = { weapons: Array<'long' | 'short' | 'plain'>; /** Armour and pack rows. */ worn: number; injuries: number };

const HEAD = 29, LINE = 25;
/** How much more room than it needs a larger form wants before the list goes back to it. */
const SPARE = 12;

/** The height of a form, px. */
export function gearHeight(shape: GearShape, form: GearForm, width: number): number {
  const { weapons, worn, injuries } = shape;
  const sum = (of: Record<'long' | 'short' | 'plain', number>) => weapons.reduce((n, w) => n + of[w], 0);
  // 430 wide and more: the armour two side by side
  if (form === 0) return sum({ long: 84, short: 84, plain: 33 }) + (width >= 430 ? Math.ceil(worn / 2) : worn) * (width < 560 ? 50 : 43) + (injuries ? HEAD + injuries * (LINE + 1) : 0);
  if (form === 1) return sum({ long: 61, short: 49, plain: 26 }) + worn * (LINE + 1) + (injuries ? HEAD + injuries * (LINE + 1) : 0);
  if (form === 2) return sum({ long: 41, short: 41, plain: 23 }) + (width >= 460 ? Math.ceil(worn / 2) * 35 : worn * 21) + injuries * 21;
  return weapons.length * 23 + (worn ? 27 : 0) + (injuries ? 27 : 0);
}

export function gearFit(shape: GearShape, height: number, width: number, before: GearForm = 1, large = false): GearFit {
  const all = shape.weapons.length;
  // not measured yet
  if (!height) return { form: 1, weapons: all };
  if (large && width >= 440 && gearHeight(shape, 0, width) <= height - (before > 0 ? SPARE : 0)) return { form: 0, weapons: all };
  for (const form of [1, 2, 3] as const) if (gearHeight(shape, form, width) <= height - (form < before ? SPARE : 0)) return { form, weapons: all };
  const over = gearHeight(shape, 3, width) - height;
  return { form: 3, weapons: Math.max(0, all - Math.ceil((over + 23) / 23)) };
}
