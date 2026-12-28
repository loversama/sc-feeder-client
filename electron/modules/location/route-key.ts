/**
 * The route's key while the route waits for a position: it asks for a reading, and the reading decides the step. Only
 * without an answer is the step confirmed by hand. No Electron or native import.
 */
import type { RouteRun, RouteView } from '../../../shared/location/route';

export const ROUTE_ANSWER_MS = 3000;

export class RouteKey {
  #press: { run: RouteRun; step: number; at: number } | null = null;
  #ask: () => boolean;
  #log: (line: string) => void;

  /** `ask` = get a reading now; false when it can't be asked for. */
  constructor(ask: () => boolean, log: (line: string) => void) {
    this.#ask = ask;
    this.#log = log;
  }

  /** Pressed and no answer yet. */
  get waiting(): boolean {
    return this.#press !== null;
  }

<<<<<<< HEAD
  /** `shared`: the same key also means "ask for my position", so one press is that one order. */
  press(run: RouteRun, view: RouteView | null, now: number, shared = false): void {
    // never a step moved on beside a running question
    if (this.#press && shared) return this.#log('key: already asking');
    const waits = !!view && (view.confirm || !!view.checking || !!view.waiting || view.stage === 'lost');
    // pressed again before the answer: they mean it
    if (!this.#press && !waits && shared && this.#ask()) return this.#log('key: asking for the position');
=======
  press(run: RouteRun, view: RouteView | null, now: number): void {
    const waits = !!view && (view.confirm || !!view.checking || !!view.waiting || view.stage === 'lost');
    // pressed again before the answer: they mean it
>>>>>>> origin/main
    if (this.#press || !waits) return this.#byHand(run, now, 'key: step moved on by hand');
    // through a gate is what the position can't say: their word, and the reading for what comes after
    if (view.kind === 'gate') {
      this.#byHand(run, now, 'key: through the gate, step moved on by hand');
      this.#ask();
      return;
    }
    if (!this.#ask()) return this.#byHand(run, now, "key: no reading can be asked for, step moved on by hand");
    this.#press = { run, step: run.index, at: now };
    this.#log('key: asking for the position');
  }

  /** `fixAt` = when the newest reading is from. Call after the route has taken it in. */
  tick(run: RouteRun | null, fixAt: number | null, now: number): void {
    const p = this.#press;
    if (!p) return;
    if (run !== p.run || run.index !== p.step || run.status !== 'running') this.#done('key: the step moved on');
    else if (fixAt !== null && fixAt > p.at) this.#done('key: answered, the step stands');
    else if (now - p.at >= ROUTE_ANSWER_MS) this.#byHand(run, now, 'key: no answer, step confirmed by hand');
  }

  #byHand(run: RouteRun, now: number, line: string): void {
    run.next(now);
    this.#done(line);
  }

  #done(line: string): void {
    this.#press = null;
    this.#log(line);
  }
}
