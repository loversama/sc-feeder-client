/** What the box under the compass says at each stage (ROUTE-DESIGN.md, section 3). Pure. */
import { wrap180 } from './geo';
import { cardinal } from './compass';
import type { RouteView } from './route';

export type RouteGlyph = 'jump' | 'spool' | 'run' | 'gate' | 'ground' | 'done' | 'ended' | 'lost';
export type RouteBoxState = {
  id: string;
  stage: RouteView['stage'];
  step: number;
  of: number;
  stepLine: string;
  title: string;
  detail: string;
  /** "then: ..." under it; '' = no line. */
  then: string;
  /** A key to name after the detail ("Through? Press F9"). */
  key: string;
  big: string;
  small: string;
  glyph: RouteGlyph;
  /** On foot: the way to go, for the dial. */
  letters?: string;
  /** Names in the words above that may be shortened when they don't fit. */
  names: string[];
  /** A position is on its way: a moving sign stands where the distance will be. */
  busy?: boolean;
  /** 0..1 of the drive's spool. */
  spool: number;
  /** Compass degrees to the target, for the mark and the dial arrow; null = none. */
  bearing: number | null;
  /** Smaller: no step line. */
  compact?: boolean;
};

/** Beyond this to a side the title says to turn. */
export const TURN_DEG = 57;

export function farText(m: number): string {
  if (m >= 1e9) return `${(m / 1e9).toFixed(1)} Gm`;
  if (m >= 1e8) return `${Math.round(m / 1e6)} Mm`;
  if (m >= 1e6) return `${(m / 1e6).toFixed(1)} Mm`;
  if (m >= 99_500) return `${Math.round(m / 1000)} km`;
  return m >= 995 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
}

/** A position is this long due, held back by keys, and this loose, before a word is said about it. */
export const KEYS_OVERDUE_MS = 60_000;
export const LOOSE_M = 5000;
const FIGHT_QUIET_MS = 20_000;

/** In a ship, the line saying that the position is old and how to renew it; null = nothing to say. `key`: the player's own for one reading, '' = none. */
export function positionLine(i: { keysOverdue: boolean; aboard: boolean; quantum: boolean; lastFightAt: number | null; now: number; error: number | null; key: string }): string | null {
  if (!i.keysOverdue || !i.aboard || i.quantum || i.error === null || !(i.error > LOOSE_M)) return null;
  if (i.lastFightAt !== null && i.now - i.lastFightAt < FIGHT_QUIET_MS) return null;
  return `Position \u00b1${Math.round(i.error / 1000)} km${i.key ? ` \u00b7 ${i.key.toUpperCase()} updates it` : ''}`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const timeText = (s: number) => (s < 90 ? `about ${Math.max(10, Math.round(s / 10) * 10)} s` : `about ${Math.round(s / 60)} min`);
const degrees = (d: number) => `${String(Math.round(d + 360) % 360).padStart(3, '0')}°`;

/**
 * Too long: the name is cut in its middle and keeps its end ("SCD-1", "North 12"), so the number that tells two
 * outposts apart stays readable.
 */
export function cutMiddle(text: string, names: string[], fits: (t: string) => boolean): string {
  if (fits(text)) return text;
  const name = names.find((n) => text.includes(n)) ?? text;
  // the last word; a bare number takes the word before it along
  const end = name.match(/(?:\s\S+)?\s\d{1,3}$|\s\S+$/)?.[0];
  const tail = end && end.length <= 16 ? end : name.slice(-4);
  const head = name.slice(0, name.length - tail.length);
  let out = text;
  for (let n = head.length - 1; n > 0; n--) {
    out = text.replace(name, () => `${head.slice(0, n).trimEnd()}…${tail}`);
    if (fits(out)) break;
  }
  return out;
}

/** `updateKey`: the player's key for one /showlocation; '' = none that does it, none is named. */
export function boxState(v: RouteView, heading: number | null, keyName: string, updateKey = ''): RouteBoxState {
  const box = stateOf(v, heading, keyName);
  let said = v.note ? { ...box, detail: v.note, key: '', busy: false } : box;
  // on foot the box is smaller: the way, and how to get a position by hand (automatic ones come less often there)
  if (v.foot && v.stage !== 'arrived' && v.stage !== 'ended') {
    const usual = !v.note && !v.waiting && !v.checking && !v.unanswered && !said.key && (v.stage === 'go' || v.stage === 'off');
    const hint = updateKey ? `On foot · ${updateKey.toUpperCase()} updates your position` : 'On foot · position updates less often';
    said = { ...said, compact: true, then: '', ...(usual ? { detail: hint } : {}) };
  }
  // the third line says why a reading that is long due has not been asked for
  return v.why && v.stage !== 'arrived' && v.stage !== 'ended' ? { ...said, then: v.why } : said;
}

function stateOf(v: RouteView, heading: number | null, keyName: string): RouteBoxState {
  const out: RouteBoxState = {
    id: v.id, stage: v.stage, step: v.step, of: v.of, stepLine: `STEP ${v.step + 1} OF ${v.of}`, title: v.say, detail: '', then: v.then && (v.stage === 'go' || v.stage === 'set' || v.stage === 'spooling' || v.stage === 'aligning' || v.stage === 'jumping') ? `then: ${v.then}` : '', key: '',
    big: v.distance === null ? '' : farText(v.distance), small: '', glyph: 'jump', spool: v.spool / 100, bearing: v.targetBearing, names: [v.to, v.target].filter(Boolean),
  };
  if (v.stage === 'arrived') return { ...out, stepLine: 'ROUTE', title: v.foot ? 'Arrived' : "You're here", detail: [v.target, v.targetPlace].filter(Boolean).join(' · '), big: '', glyph: 'done', bearing: null };
  if (v.stage === 'ended') return { ...out, stepLine: 'ROUTE', title: 'Route ended', detail: `${v.target} no longer shares their location`, big: '', glyph: 'ended', bearing: null };
  if (v.waiting) {
    const title = v.kind === 'quantum' ? 'Arrived' : v.kind === 'descend' ? v.say : `Fly to ${v.target}`;
    const glyph = v.kind === 'quantum' ? 'done' : 'ground';
    return { ...out, title, detail: v.waiting.line || (v.waiting.busy ? 'Checking your position' : ''), small: out.big ? 'last known' : '', busy: v.waiting.busy && !out.big, glyph, bearing: null };
  }
  if (v.unanswered) return { ...out, title: v.kind === 'descend' ? v.say : `Fly to ${v.target}`, detail: 'Checking your position', small: out.big ? 'last known' : '', glyph: 'ground', bearing: null };
  if (v.stage === 'lost') return { ...out, title: 'Position lost', detail: v.needsReading ? 'Type /showlocation' : 'Waiting for the game', small: out.big ? 'last known' : '', glyph: 'lost', bearing: null };
  if (v.stage === 'off') return { ...out, stepLine: 'ROUTE', title: 'Off the route', detail: `To ${v.target}`, glyph: v.bearing === null ? 'jump' : 'ground', bearing: v.bearing ?? v.targetBearing };
  if (v.stage === 'jumping') return { ...out, title: `Jumping to ${v.to}`, detail: 'In quantum', small: v.seconds === null ? '' : `${Math.max(0, Math.round(v.seconds))} s left`, glyph: 'run' };
  const confirm = v.confirm && keyName ? keyName : '';
  if (v.kind === 'climb') {
    out.glyph = 'jump';
  } else if (v.kind === 'quantum') {
    out.glyph = v.stage === 'set' ? 'jump' : 'spool';
    out.detail = v.stage === 'aligning' ? 'Lining up' : v.stage === 'spooling' ? 'Drive spooling' : 'Set it as your quantum target';
    out.small = out.big && v.from ? `from ${capital(v.from)}` : '';
    if (v.stage === 'aligning') out.spool = 1;
  } else if (v.kind === 'gate') {
    out.glyph = 'gate';
    out.detail = `To ${capital(v.toSystem)}`;
  } else if (v.near) {
    return { ...out, title: `You're at ${v.to}`, detail: '', glyph: 'ground', bearing: null };
  } else {
    out.glyph = 'ground';
    out.bearing = v.bearing ?? v.targetBearing;
    const rise = v.rise !== null && Math.abs(v.rise) >= 100 ? `${farText(Math.abs(v.rise))} ${v.rise < 0 ? 'below' : 'above'} you` : '';
    out.detail = [v.target, rise].filter(Boolean).join(' · ');
    if (v.foot && v.bearing !== null && v.distance !== null) {
      // on foot nobody knows which way you face: a compass direction, never left or right
      return { ...out, title: `Go ${cardinal(v.bearing)}, ${farText(v.distance)}`, big: '', small: '', bearing: null, letters: cardinal(v.bearing) };
    }
    if (v.bearing !== null) {
      const off = heading === null ? 0 : wrap180(v.bearing - heading);
      out.title = Math.abs(off) > TURN_DEG ? `Turn ${off < 0 ? 'left' : 'right'} to ${degrees(v.bearing)}` : `${v.foot ? 'Go' : 'Fly'} heading ${degrees(v.bearing)}`;
      if (v.seconds !== null && Math.abs(off) < 90) out.small = timeText(v.seconds);
    }
  }
  if (v.checking) out.detail = 'Checking your position';
  if (confirm) {
    out.detail = v.kind === 'gate' ? 'Through? Press' : 'There? Press';
    out.key = confirm;
  }
  return out;
}
