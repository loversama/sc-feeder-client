/**
 * State of the 5.0.205 fields (see local-schema.ts), for the Telemetry page on this PC only. In memory:
 * never uploaded, logged, recorded or written to disk. test/telemetry-page/local.test.ts proves the first three.
 *
 * What the game does (5.0.205 recording):
 *  - zero values are left out: no `crime` in a fresh actor section means CrimeStat 0;
 *  - contract details come once per revision, so they are remembered; a revision whose details were missed
 *    (client started later) is shown as tracked, without a title;
 *  - the quantum destination is often missing. When one was named while aligning it is kept for that jump;
 *  - flight speed reads 0 during a jump, so the real one is worked out from the distance left.
 */
import { GAME_STAGES, OPERATOR_MODES, QUANTUM_PHASES, type LocalFrame, type Place } from './local-schema';
import type { LocalPageData, PageEvent } from '../../../shared/telemetry/page-types';

const STALE_MS = 3000;
/** After a longer gap a contract revision may belong to another session. */
const SESSION_GAP_MS = 2 * 60_000;
const MAX_EVENTS = 40;
/** A jump shorter than this was cancelled, not flown. */
const MIN_JUMP_MS = 4000;

type Contract = NonNullable<LocalPageData['contract']>;

const label = (p: Place | undefined) => p?.label || p?.id || '';
const ratio = (x: number | undefined) => Math.max(0, Math.min(100, Math.round((x ?? 0) * 100)));

export class LocalTelemetry {
  #q: { at: number; data: NonNullable<LocalPageData['quantum']> } | null = null;
  #actor: { at: number; where: LocalPageData['where']; operator: string; crime: number } | null = null;
  #game: LocalPageData['game'] = null;
  #contract: Contract | null = null;
  #details: { revision: number; contract: Contract } | null = null;
  #jump: { startedAt: number; start: number | null; target: string } | null = null;
  #lastDistance: { at: number; m: number; speed: number } | null = null;
  #lastFrameAt = 0;
  #seq = 0;
  events: PageEvent[] = [];
  /** Goes up with every new event. */
  eventsRev = 0;

  apply(f: LocalFrame, now: number): void {
    if (this.#lastFrameAt && now - this.#lastFrameAt > SESSION_GAP_MS) this.#details = null;
    this.#lastFrameAt = now;
    if (f.game) this.#game = { stage: GAME_STAGES[f.game.stage ?? 0] ?? '', menu: f.game.menu === true, mode: f.game.mode ?? '' };
    const q = f.vehicle?.state?.quantum;
    if (q) this.#quantum(q, now);
    else if (f.vehicle) this.#q = null;
    if (f.actor?.state) this.#person(f.actor.state, now);
  }

  snapshot(now: number): LocalPageData {
    const a = this.#actor && now - this.#actor.at < STALE_MS ? this.#actor : null;
    return {
      quantum: this.#q && now - this.#q.at < STALE_MS ? this.#q.data : null,
      where: a?.where ?? null,
      operator: a?.operator ?? '',
      crime: a ? a.crime : null,
      contract: a ? this.#contract : null,
      game: now - this.#lastFrameAt < STALE_MS ? this.#game : null,
    };
  }

  #quantum(q: NonNullable<NonNullable<NonNullable<LocalFrame['vehicle']>['state']>['quantum']>, now: number): void {
    const phase = QUANTUM_PHASES[q.phase ?? 0] ?? 'unknown';
    const was = this.#q?.data.phase;
    const target = label(q.target);
    const distance = typeof q.distance === 'number' && q.distance > 0 ? q.distance : null;

    if (phase === 'travelling') {
      if (!this.#jump || (was !== 'travelling' && was !== 'aligning')) this.#jump = { startedAt: now, start: distance, target };
      if (was === 'aligning') this.#jump.startedAt = now;
      this.#jump.start = Math.max(this.#jump.start ?? 0, distance ?? 0) || null;
      if (target) this.#jump.target = target;
      const d = this.#lastDistance;
      if (distance !== null && (!d || now - d.at >= 250)) {
        const v = d && now - d.at < 2000 ? (d.m - distance) / ((now - d.at) / 1000) : 0;
        this.#lastDistance = { at: now, m: distance, speed: Math.max(0, v) };
      }
    } else if (phase === 'aligning') {
      if (was !== 'aligning') this.#jump = { startedAt: now, start: null, target };
      else if (target && this.#jump) this.#jump.target = target;
    } else {
      if (was === 'travelling' && this.#jump && now - this.#jump.startedAt >= MIN_JUMP_MS) this.#event('local_quantum', 'Quantum', this.#jump.target ? `Arrived at ${this.#jump.target}` : 'Arrived', now);
      this.#jump = null;
      this.#lastDistance = null;
    }
    const j = this.#jump;
    const moving = phase === 'travelling';
    this.#q = {
      at: now,
      data: {
        phase,
        spool: ratio(q.spool),
        calibration: ratio(q.calibration),
        target: target || j?.target || '',
        eta: typeof q.eta === 'number' ? q.eta : null,
        distance,
        progress: moving && j?.start && distance !== null ? Math.max(0, Math.min(100, (1 - distance / j.start) * 100)) : null,
        speed: moving ? (this.#lastDistance?.speed ?? 0) : null,
      },
    };
  }

  #person(s: NonNullable<NonNullable<LocalFrame['actor']>['state']>, now: number): void {
    const w = s.whereabouts;
    const path = (w?.path ?? []).map(label).filter(Boolean);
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
      const contract: Contract = { title: d.title ?? '', from: d.from ?? '', step: d.step?.text ?? '', done: d.done ?? 0, total: d.total ?? 0, endsAt: d.ends && d.ends > 0 ? d.ends : null };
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
