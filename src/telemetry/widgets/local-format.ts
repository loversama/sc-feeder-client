/** Wording and units for the 5.0.205 widgets (pure, tested). */
import type { LocalPageData } from '../../../shared/telemetry/page-types';
import type { Trip } from '../../../shared/telemetry/trip';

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
/** The same, or '' while there is nothing to tell it by: a jump never shows a dash. */
export const jumpText = (v: number | null | undefined) => (v && v > 0 ? lightText(v) : '');
/** The page header's word for the flight: in a jump with its speed. */
export const flightWord = (label: string, t: Pick<Trip, 'stage' | 'speed'> | null) => (t?.stage === 'travelling' ? ['In quantum', jumpText(t.speed)].filter(Boolean).join(' · ') : label);

/** What a trip is doing in plain words: a title, a hint, the right end of the line, and it all in one sentence. */
export function tripText(t: Trip, spool: number, calibration: number): { title: string; short: string; hint: string; to: string; spoken: string } {
  const goal = t.target?.name ?? '';
  // Only known as near a place: "near" takes the place of "to" and "at".
  const near = !!t.near && !!goal;
  const place = near ? `near ${goal}` : goal;
  const heading = near ? `Near ${goal}` : `To ${goal}`;
  const say = (title: string, hint = '', to = place, short = title) => ({ title, short, hint, to, spoken: [title, hint].filter(Boolean).join('. ') });
  switch (t.stage) {
    case 'travelling': {
      const way = t.progress !== null ? `${Math.round(t.progress * 100)} percent of the way` : 'already under way';
      return { ...say(goal ? heading : 'Quantum travel', '', place || 'Quantum travel'), spoken: `${goal ? heading : 'Quantum travel'}, ${way}, ${etaText(t.eta)} left` };
    }
    case 'arrived':
      return say(goal ? `Arrived ${near ? 'near' : 'at'} ${goal}` : 'Arrived', '', place, 'Arrived');
    case 'interrupted':
      return say('Jump interrupted', t.distance ? `${farText(t.distance).join(' ')} short of ${place || 'the destination'}` : '');
    case 'aligning':
      return say(goal ? `Lining up ${near ? 'near' : 'with'} ${goal}` : 'Lining up', '', place, 'Lining up');
    case 'cooldown':
      return say('Cooling down', 'Ready again in a moment', '');
    case 'ready':
      return say('Ready to jump', 'Spooled and calibrated');
    case 'charging':
      return spool < 100 ? say('Spooling', `${Math.round(spool)}%`) : say('Calibrating', `${Math.round(calibration)}%, hold the nose on the marker`);
    case 'idle':
      return say('No destination set', 'Point at one to calibrate', '');
    default:
      return say('', '', '');
  }
}

/** The place you are at, and the trail leading to it. */
export function placeText(w: Where): { here: string; trail: string[]; id?: string } {
  // "Stanton System > Stanton" says the same thing twice.
  const names = w.path.map((p) => p.name);
  const path = names.filter((p, i) => !(i > 0 && names[i - 1] === `${p} System`));
  if (path.length <= 1) return { here: path.length ? 'Open space' : 'Unknown place', trail: path };
  return { here: path[path.length - 1], trail: path.slice(0, -1), id: w.path[w.path.length - 1].id };
}
