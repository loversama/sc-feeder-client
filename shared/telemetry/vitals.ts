/**
 * The on-foot Vitals panel: the heart's state and which vitals stand out. Pure. The trace itself is heart-trace.ts.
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
