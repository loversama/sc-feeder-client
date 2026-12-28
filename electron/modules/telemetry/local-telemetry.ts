/**
 * State of the 5.0.205 fields (see local-schema.ts), for the Telemetry page on this PC only. In memory:
 * never uploaded, logged, recorded or written to disk. test/telemetry-page/local.test.ts proves the first three.
 *
 * What the game does (5.0.205 recording):
 *  - zero values are left out: no `crime` in a fresh actor section means CrimeStat 0;
 *  - contract details come once per revision, so they are remembered; a revision whose details were missed
 *    (client started later) is shown as tracked, without a title;
 *  - the quantum destination is often missing, and flight speed reads 0 during a jump: see shared/telemetry/trip.ts.
 */
import { nameNote } from '../../../shared/name-note';
import { GAME_STAGES, OPERATOR_MODES, QUANTUM_PHASES, type LocalFrame, type Place } from './local-schema';
import type { LocalPageData, PageEvent } from '../../../shared/telemetry/page-types';
import { STATE_NAMES, type MapFrame } from '../../../shared/telemetry/map-frames';
import { stepTrip, tripOf, type TripPlace, type TripState } from '../../../shared/telemetry/trip';

const STALE_MS = 3000;
/** After a longer gap a contract revision may belong to another session. */
const SESSION_GAP_MS = 2 * 60_000;
const MAX_EVENTS = 40;
type Contract = NonNullable<LocalPageData['contract']>;

const label = (p: Place | undefined) => p?.label || p?.id || '';
const place = (p: Place | undefined): TripPlace | null => (p && (p.id || p.label) ? { id: p.id ?? '', name: label(p) } : null);
const ratio = (x: number | undefined) => Math.max(0, Math.min(100, Math.round((x ?? 0) * 100)));

export class LocalTelemetry {
  #q: { at: number; data: NonNullable<LocalPageData['quantum']> } | null = null;
  #actor: { at: number; where: LocalPageData['where']; operator: string; crime: number } | null = null;
  #game: LocalPageData['game'] = null;
  #contract: Contract | null = null;
  #details: { revision: number; contract: Contract } | null = null;
  #trip: TripState | null = null;
  #jump: { at: number; q: MapFrame['quantum'] } | null = null;
  #nav = false;
  #lastFrameAt = 0;
  #seq = 0;
  events: PageEvent[] = [];
  /** Goes up with every new event. */
  eventsRev = 0;

  /** `nav`: the ship is in NAV mode (known from the normal frame). */
  apply(f: LocalFrame, now: number, opts: { nav?: boolean } = {}): void {
    if (this.#lastFrameAt && now - this.#lastFrameAt > SESSION_GAP_MS) this.#details = null;
    this.#lastFrameAt = now;
    if (f.game?.stage === 1) this.dropContract(); // main menu: the game reports the contract again if it keeps it
    if (f.game) this.#game = { stage: GAME_STAGES[f.game.stage ?? 0] ?? '', menu: f.game.menu === true, mode: f.game.mode ?? '' };
    if (f.actor?.state) this.#person(f.actor.state, now);
    const q = f.vehicle?.state?.quantum;
    if (f.vehicle) this.#nav = opts.nav === true;
    if (q) this.#quantum(q, now);
    else if (f.vehicle) this.#q = this.#trip = this.#jump = null;
  }

  /** The connection or the session is gone: nothing remembered counts until the game reports it again. */
  dropContract(): void {
    this.#contract = this.#details = null;
  }

  /** For the website's Map page in the app (own-map.ts). null when the game does not say where the player is. */
  mapFrame(now: number): MapFrame | null {
    const where = this.#actor && now - this.#actor.at < STALE_MS ? this.#actor.where : null;
    const jump = this.#jump && now - this.#jump.at < STALE_MS ? this.#jump.q : null;
    if (!where && !jump) return null;
    return { v: 1, at: now, place: where?.path ?? [], quantum: jump };
  }

  snapshot(now: number): LocalPageData {
    const a = this.#actor && now - this.#actor.at < STALE_MS ? this.#actor : null;
    return {
      quantum: this.#q && now - this.#q.at < STALE_MS ? this.#q.data : null,
      trip: this.#q && this.#trip && now - this.#q.at < STALE_MS ? tripOf(this.#trip) : null,
      where: a?.where ?? null,
      operator: a?.operator ?? '',
      crime: a ? a.crime : null,
      contract: a ? this.#contract : null,
      game: now - this.#lastFrameAt < STALE_MS ? this.#game : null,
    };
  }

  #quantum(q: NonNullable<NonNullable<NonNullable<LocalFrame['vehicle']>['state']>['quantum']>, now: number): void {
    const phase = QUANTUM_PHASES[q.phase ?? 0] ?? 'unknown';
    const reading = {
      at: now,
      nav: this.#nav,
      phase,
      spool: ratio(q.spool),
      calibration: ratio(q.calibration),
      target: place(q.target),
      eta: typeof q.eta === 'number' ? q.eta : null,
      distance: typeof q.distance === 'number' && q.distance > 0 ? q.distance : null,
      here: this.#actor && now - this.#actor.at < STALE_MS ? (this.#actor.where?.path.slice(-1)[0] ?? null) : null,
    };
    const { target, eta, distance } = reading;
    this.#jump = { at: now, q: { state: STATE_NAMES[phase], ...(target ? { destination: target } : {}), ...(eta !== null ? { etaSeconds: eta } : {}), ...(distance !== null ? { remainingM: distance } : {}) } };
    const before = this.#trip;
    const t = (this.#trip = stepTrip(before, reading));
    if (t.stage !== before?.stage) {
      if (t.stage === 'arrived') this.#event('local_quantum', 'Quantum', t.target ? `Arrived at ${t.target.name}` : 'Arrived', now);
      else if (t.stage === 'interrupted') this.#event('local_quantum', 'Quantum', t.target ? `Jump to ${t.target.name} interrupted` : 'Jump interrupted', now, 'warn');
      else if (t.stage === 'travelling' && !t.joined) this.#event('local_quantum', 'Quantum', t.target ? `Jumping to ${t.target.name}` : 'Jump started', now);
    }
    this.#q = { at: now, data: { phase, spool: reading.spool, calibration: reading.calibration } };
  }

  #person(s: NonNullable<NonNullable<LocalFrame['actor']>['state']>, now: number): void {
    const w = s.whereabouts;
    const path = (w?.path ?? []).map(place).filter((p): p is TripPlace => p !== null);
    const where = w ? { path, law: label(w.law), armistice: w.armistice === true } : null;
    const crime = s.crime ?? 0;
    const prev = this.#actor;
    if (prev) {
      if (prev.where && where && prev.where.armistice !== where.armistice) this.#event('local_armistice', 'Armistice', where.armistice ? 'Entered an armistice zone' : 'Left the armistice zone', now);
      if (prev.where?.law && where?.law && prev.where.law !== where.law) this.#event('local_law', 'Law', `Now under ${where.law} law`, now);
      if (crime !== prev.crime) this.#event('local_crime', 'CrimeStat', crime > prev.crime ? `CrimeStat up to ${crime}` : crime ? `CrimeStat down to ${crime}` : 'CrimeStat cleared', now, crime > prev.crime ? 'warn' : 'info');
    }
    this.#actor = { at: now, where, operator: OPERATOR_MODES[s.operator ?? 0] ?? '', crime };

    const c = s.contract;
    if (!c) {
      this.#contract = null;
      return;
    }
    const revision = c.revision ?? 0;
    if (c.details) {
      const d = c.details;
      const contract: Contract = { title: nameNote(d.title).name, from: d.from ?? '', step: nameNote(d.step?.text).name, done: d.done ?? 0, total: d.total ?? 0, endsAt: d.ends && d.ends > 0 ? d.ends : null };
      const before = this.#details?.contract;
      this.#details = { revision, contract };
      if (contract.title && before?.title !== contract.title) this.#event('local_contract', 'Contract', `Tracking ${contract.title}`, now);
      else if (before && contract.done > before.done) this.#event('local_contract', 'Contract', `Objective done (${contract.done} of ${contract.total})`, now);
    }
    this.#contract = this.#details?.revision === revision ? this.#details.contract : { title: '', from: '', step: '', done: 0, total: 0, endsAt: null };
  }

  #event(type: string, tag: string, summary: string, now: number, severity: 'info' | 'warn' = 'info'): void {
    this.events.unshift({ id: `local_${++this.#seq}`, type, at: new Date(now).toISOString(), severity, summary, data: { tag } });
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
    this.eventsRev++;
  }
}
