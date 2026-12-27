/** What the player is doing, as the need for a new reading wants it; follows jumps. No Electron import. */
import type { Carry, Motion } from '../../../shared/location/carry';
import type { AskInput, Situation } from '../../../shared/location/ask';

export type SituationFacts = { gapS: number; liveSince: number; inTown: boolean };

export class SituationWatch {
  #jumping = false;
  #standingSince: number | null = null;
  #arrivedAt: number | null = null;

  next(m: Motion, carry: Carry | null, facts: SituationFacts, now: number): Omit<AskInput, 'now' | 'lastAskAt'> {
    const kind: Situation = m.quantum ? 'quantum' : !m.aboard ? 'foot' : m.landed || (m.speed ?? 0) < 1 ? 'standing' : carry?.bodyId && m.heading !== null ? 'flying' : !carry && m.heading !== null ? 'flying' : 'space';
    if (this.#jumping && !m.quantum) this.#arrivedAt = now;
    this.#jumping = m.quantum;
    // a jump ended the position, also one too short to be seen here: that is an arrival too
    if (!m.quantum && carry?.ended === 'quantum' && (this.#arrivedAt ?? 0) <= carry.fixAt) this.#arrivedAt = now;
    this.#standingSince = kind === 'standing' ? (this.#standingSince ?? now) : null;
    return {
      ...facts,
      fixAt: carry?.readAt ?? null,
      position: carry && !carry.ended ? { error: carry.error, height: carry.height } : null,
      situation: kind,
      standingSince: this.#standingSince,
      arrivedAt: this.#arrivedAt,
    };
  }
}
