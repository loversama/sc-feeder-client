/**
 * The on-foot Vitals panel: what the heart trace does, how fast, and which vitals stand out. Pure.
 *
 * Heart rate colours are the page's own (`lvlHeart`: amber from 120, red from 150). In a recorded 5.0.205 session
 * the rate sat at 59 to 61 at rest, rose to 100 to 155 during bursts at full health, and peaked at 172: amber is
 * therefore "working hard", red "about the top of what the game sends". They say nothing medical.
 * The same recording shows the game still sending about 60 after death, so only the condition flattens the line.
 */
import { lvlHeart, lvlNeed, lvlTemp, lvlVital, type Level, type Row } from './live-model';

export type HeartState = {
  /** `beating`: there is a reading. `flat`: dead. `none`: no reading, nothing moves. */
  mode: 'beating' | 'flat' | 'none';
  /** The number to show; null = a dash. */
  bpm: number | null;
  level: Level;
};

export function heartState(r: Pick<Row, 'heartRate' | 'condition' | 'signal'>): HeartState {
  if (r.condition === 'dead') return { mode: 'flat', bpm: 0, level: 'bad' };
  const bpm = Math.round(r.heartRate);
  // A rate from a feed that stopped is not a reading: better still than beating on an old number.
  if (r.signal === 'lost' || !(bpm > 0)) return { mode: 'none', bpm: null, level: 'na' };
  return { mode: 'beating', bpm, level: lvlHeart(bpm) };
}

/** Animations are built at one beat a second (60 bpm), so this is their playbackRate. */
export const beatRate = (bpm: number) => Math.max(30, Math.min(220, bpm)) / 60;

/**
 * The game's rate wobbles by a beat or two every frame; only a real change touches the animations.
 * `have` is the rate they run at now (0 = not set yet).
 */
export const rateFor = (bpm: number, have: number) => (have && Math.abs(beatRate(bpm) - have) * 60 < 1.99 ? have : beatRate(bpm));

/**
 * The trace moves in steps, about this many a second: drawing at the screen's rate cost two to three times as much.
 */
export const FPS = 24;
/** Steps in one sweep of `beats` beats at playback rate `rate`, for CSS `steps()`. */
export const stepsFor = (beats: number, rate: number) => Math.max(1, Math.round((beats / rate) * FPS));

/** One beat as [when 0..1, height]: 0 is the baseline, 1 the top of the R spike. P wave, QRS, T wave. */
export const BEAT: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.1, 0], [0.14, 0.09], [0.18, 0.13], [0.22, 0.09], [0.26, 0], [0.34, 0],
  [0.37, -0.12], [0.41, 1], [0.45, -0.3], [0.49, 0],
  [0.58, 0], [0.63, 0.12], [0.68, 0.24], [0.72, 0.23], [0.77, 0.1], [0.81, 0],
];
/** Where the R spike is within a beat: the heart icon pulses there. */
export const R_AT = 0.41;

export type Point = { at: number; x: number; y: number };
/** The trace for `beats` beats in a `w` x `h` box; `at` is the share of the whole sweep. */
export function tracePoints(beats: number, w: number, h: number): Point[] {
  const base = h * 0.7;
  const amp = h * 0.62;
  const out: Point[] = [];
  for (let b = 0; b < beats; b++)
    for (const [t, v] of BEAT) {
      const at = (b + t) / beats;
      out.push({ at, x: at * w, y: base - v * amp });
    }
  out.push({ at: 1, x: w, y: base });
  return out;
}
export const tracePath = (p: Point[]) => p.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');

/** Beats across the strip: about one per 100 px, so the spikes keep their shape. */
export const beatsFor = (width: number) => Math.max(2, Math.min(7, Math.round(width / 100)));

export type VitalKey = 'health' | 'oxygen' | 'water' | 'food';
export type Vital = { key: VitalKey; label: string; icon: string; pct: number | null; level: Level };
/** Hunger and thirst count like health: 100 = full, 0 = starving (the client warns "Hungry" below 25). */
export function vitalList(r: Pick<Row, 'health' | 'oxygen' | 'hunger' | 'thirst'>): Vital[] {
  return [
    { key: 'health', label: 'Health', icon: 'cross', pct: r.health, level: lvlVital(r.health) },
    { key: 'oxygen', label: 'Oxygen', icon: 'o2', pct: r.oxygen, level: lvlVital(r.oxygen) },
    { key: 'water', label: 'Water', icon: 'drop', pct: r.thirst, level: lvlNeed(r.thirst) },
    { key: 'food', label: 'Food', icon: 'food', pct: r.hunger, level: lvlNeed(r.hunger) },
  ];
}

/** The panel's frame colour: the worst thing on it. */
export function panelTone(r: Pick<Row, 'condition' | 'bodyTemp'>, heart: HeartState, vitals: Vital[]): 'acc' | 'warn' | 'bad' {
  const all = [heart.level, lvlTemp(r.bodyTemp), ...vitals.map((v) => v.level)];
  return r.condition !== 'ok' || all.includes('bad') ? 'bad' : all.includes('warn') ? 'warn' : 'acc';
}
