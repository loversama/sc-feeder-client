/** You first, then everybody aboard who shares with you, each with the body cam that goes with them. */
import { computed } from 'vue';
import type { Row } from '../../shared/telemetry/live-model';
import type { TelemetryPerson } from '../../shared/telemetry/page-types';
import { SELF, useTelemetry } from './useTelemetry';

export type Mate = {
  id: string;
  name: string;
  /** Seat, or the role where the seat is not known; '' when neither is. */
  seat: string;
  row: Row;
  /** Their body cam's picture; null = no signal. */
  image: string | null;
  /** How old that picture is, when it is not fresh. */
  age: string;
  canLive: boolean;
  /** Opens their telemetry; null for your own. */
  person: TelemetryPerson | null;
};

const OLD_MS = 15_000;

export function useCrewMates() {
  const { row, ship, own, crew, camWall, now } = useTelemetry();
  return computed((): Mate[] => {
    if (!ship.value) return [];
    const cams = new Map((camWall.value?.people ?? []).map((p) => [p.userId, p]));
    const mate = (id: string, name: string, r: Row, person: TelemetryPerson | null): Mate => {
      const c = cams.get(id);
      const image = c && r.condition !== 'dead' ? c.image : null;
      const old = c && image ? c.ageMs + now.value - c.listedAt : 0;
      return {
        id, name, row: r, person, image,
        seat: r.seat || r.role,
        age: old > OLD_MS ? (old < 60_000 ? `${Math.round(old / 1000)} s ago` : `${Math.round(old / 60_000)} min ago`) : '',
        canLive: !!c?.canLive && r.condition !== 'dead',
      };
    };
    const me = mate(SELF, own.value ? 'You' : row.value.name, row.value, null);
    if (!own.value) return [me];
    return [me, ...crew.value.map((m) => mate(m.id, m.name, m.row, { userId: m.id, username: m.name, org: m.org, ship: '', receivedAt: '' }))];
  });
}
