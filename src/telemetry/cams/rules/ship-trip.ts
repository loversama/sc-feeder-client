/** What the ship panels show of a jump and of the last two minutes. No Vue in here. */
import { lightText } from '../../widgets/local-format';
import type { SituationState } from '../../../../shared/telemetry/situation';

/** Of a quantum jump, as the app names them. */
export type TripStage = 'none' | 'idle' | 'charging' | 'ready' | 'aligning' | 'travelling' | 'arrived' | 'interrupted';

/** A quantum trip. Other people only share where to, how long and how far along; both may be missing. */
export type Trip = { stage: TripStage; to: string; eta: number | null; progress: number | null; /** metres left */ distance?: number | null; /** m/s, from how fast the distance left shrinks */ speed?: number | null };
/** "0.70", a share of the speed of light; '' while there is nothing to tell it by. */
export const jumpSpeed = (t: Trip | null | undefined) => (t?.speed ? lightText(t.speed).replace(' c', '') : '');
export type Trend = { speed: (number | null)[]; shields: (number | null)[]; altitude: (number | null)[] };
/** What the rules say about a ship right now, without their memory. */
export type Doing = Pick<SituationState, 'now' | 'shields' | 'faces' | 'problems'>;

/** 80 -> "1:20" */
export const etaText = (s: number | null) => {
  if (s === null) return '';
  const t = Math.max(0, Math.round(s));
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return t >= 3600 ? `${Math.floor(t / 3600)}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};
