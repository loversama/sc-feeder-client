/** What the small ship panel on the wall says: one line for what the ship is doing. No Vue in here. */
import type { Readout, Ship } from '../../../../shared/telemetry/live-model';
import type { Situation } from '../../../../shared/telemetry/situation';

const pick = (s: Ship, ...labels: string[]) => labels.flatMap((k) => s.readouts.find((r) => r.label === k) ?? []);
const tank = (label: string, p: number | null): Readout[] => (p === null ? [] : [{ label, value: String(p), unit: '%' }]);

export function shipLine(s: Ship, now: Situation): Readout[] {
  if (now === 'fight') {
    const all = s.weapons.reduce((n, w) => n + w.count, 0);
    const ready = s.weapons.reduce((n, w) => n + (w.state === 'ready' ? w.count : 0), 0);
    return [...(all ? [{ label: 'Guns ready', value: String(ready), unit: `of ${all}` }] : []), ...s.cms.slice(0, 1).map((c) => ({ label: `${c.label}s`, value: String(c.amount), unit: '' })), ...tank('Boost', s.boost)];
  }
  if (now === 'landing' && s.landed) return [...tank('Hydrogen', s.h2), ...tank('Quantum', s.qt)];
  if (now === 'landing') {
    const climb = pick(s, 'Climb')[0];
    return [...pick(s, 'Altitude'), ...(climb ? [{ ...climb, label: climb.value.startsWith('-') ? 'Sinking' : 'Climbing', value: climb.value.replace('-', '') }] : [])];
  }
  return pick(s, 'Speed', 'Altitude');
}
