/** Wording and units for the 5.0.205 widgets (pure, tested). */
import type { LocalPageData } from '../../../shared/telemetry/page-types';

type Quantum = NonNullable<LocalPageData['quantum']>;
type Where = NonNullable<LocalPageData['where']>;

/** 4343552217 -> ['4.34', 'million km'] */
export function farText(m: number | null): [string, string] {
  if (m === null) return ['—', ''];
  if (m >= 1e9) return [(m / 1e9).toFixed(m >= 1e11 ? 0 : m >= 1e10 ? 1 : 2), 'million km'];
  if (m >= 1e6) return [Math.round(m / 1e3).toLocaleString('en-US'), 'km'];
  if (m >= 1000) return [(m / 1000).toFixed(1), 'km'];
  return [String(Math.round(m)), 'm'];
}

export const etaText = (s: number | null) => {
  if (s === null) return '—';
  const t = Math.max(0, Math.round(s));
  return t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** Speed in a jump as a share of light speed. */
export const lightText = (v: number | null) => (v === null || v <= 0 ? '—' : `${(v / 299_792_458).toFixed(2)} c`);

/** One plain line for what the drive is doing. `nav` = the ship is in NAV mode. */
export function driveText(q: Quantum): { title: string; hint: string } {
  switch (q.phase) {
    case 'travelling':
      return { title: q.target ? `To ${q.target}` : 'In quantum', hint: '' };
    case 'aligning':
      return { title: q.target ? `Lining up with ${q.target}` : 'Lining up', hint: '' };
    case 'cooldown':
      return { title: 'Cooling down', hint: q.spool < 100 ? 'The drive is spooling again' : 'Ready again in a moment' };
    case 'idle':
      if (q.spool < 100) return { title: 'Spooling', hint: '' };
      if (q.calibration >= 100) return { title: 'Ready to jump', hint: 'Spooled and calibrated' };
      if (q.calibration > 0) return { title: 'Calibrating', hint: 'Hold the nose on the marker' };
      return { title: 'Spooled', hint: 'Point at a destination to calibrate' };
    case 'off':
      return { title: 'Drive off', hint: 'It spools in NAV mode' };
    default:
      return { title: 'No reading', hint: '' };
  }
}

/** The place you are at, and the trail leading to it. */
export function placeText(w: Where): { here: string; trail: string[] } {
  // "Stanton System > Stanton" says the same thing twice.
  const path = w.path.filter((p, i) => !(i > 0 && w.path[i - 1] === `${p} System`));
  if (path.length <= 1) return { here: path.length ? 'Open space' : 'Unknown place', trail: path };
  return { here: path[path.length - 1], trail: path.slice(0, -1) };
}
