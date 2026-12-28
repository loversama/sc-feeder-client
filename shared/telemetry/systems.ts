/**
 * The Warning lights, Power, Weapons and Fuel panels: what each rectangle, cell and row says. Pure.
 * Every place is fixed, so a light or a system is always where it was. What the game does not send reads "—",
 * never "OK" or "Off".
 */
import { ANNUNCIATORS, ANN_TITLE, IC, lvlTank, type Lamp, type Ship } from './live-model';
import type { Problem } from './situation';

export const ICON = {
  snow: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5',
  atom: 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 3c2.5 0 3.5 4 3.5 9s-1 9-3.500 9-3.500-4-3.500-9 1-9 3.500-9zM3 12c0-2.200 4-3.500 9-3.500s9 1.300 9 3.500-4 3.500-9 3.500-9-1.300-9-3.500z',
  chevrons: 'M5 6l6 6-6 6M13 6l6 6-6 6',
  thruster: 'M8 3.5h8l-1 5H9zM7 13l2-4.5h6L17 13zM9 16v3M12 16v4.5M15 16v3',
  prox: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4',
  burst: 'M12 3l2 5.5 5-2.5-2.5 5 4.5 2.5-5.5 1 .5 5.5-4-4-4 4 .5-5.5-5.5-1L7.500 11 5 6l5 2.500z',
  missile: 'M13 5c3-2 7-2 7-2s0 4-2 7l-6 6-5-5zM7 11H4l3-4h4M13 16v4l4-3v-4M5.500 16 3 21l5-2.500',
  emit: 'M12 12v9M12 11v.5M8.5 8a5 5 0 0 1 7 0M5.500 5a9 9 0 0 1 13 0',
  gravity: 'M12 3v14M6 12l6 6 6-6M4 21h16',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900V15h7v-1.100A6 6 0 0 0 12 3z',
  lock: 'M8 11V7.5a4 4 0 0 1 8 0V11M6 11h12v9H6z',
  door: 'M6.500 21V3h11v18M3.500 21h17M14 12h.5',
};

export type LampRow = { key: string; short: string; name: string; icon: string; level: Lamp['level']; word: string; /** hover text */ title: string; blink: boolean };
const LAMP_ICON: Record<string, string> = {
  pwr: IC.bolt, wpn: IC.target, thr: ICON.thruster, shld: IC.shield, cool: ICON.snow, qdrv: ICON.atom,
  radr: IC.radar, prox: ICON.prox, hit: ICON.burst, misl: ICON.missile,
};
const WORD: Record<LampRow['level'], string> = { off: 'Off', nominal: 'OK', warn: 'Caution', bad: 'Warning', unknown: '—', locked: 'Locked' };

/** Always ten, in the cockpit's order. */
export function lampRows(ship: Pick<Ship, 'lamps' | 'hasLamps'> | null): LampRow[] {
  return ANNUNCIATORS.map((key) => {
    const lamp = ship?.hasLamps ? ship.lamps.find((l) => l.key === key) : undefined;
    const level = lamp?.level ?? 'unknown';
    const title = `${ANN_TITLE[key]}: ${level === 'locked' ? 'locked in the armistice zone' : WORD[level]}`;
    return { key, short: key.toUpperCase(), name: ANN_TITLE[key], icon: level === 'locked' ? ICON.lock : LAMP_ICON[key], level, word: WORD[level], title, blink: !!lamp?.blink };
  });
}

export type Headline = { text: string; level: 'ok' | 'warn' | 'bad' };
/**
 * The header of the Warning lights: the lit lamps only, the worst in words (the ship's words where it has them) and how
 * many others there are. "All clear" while none is lit. null = the game says nothing.
 */
export function headline(rows: LampRow[], problems: Pick<Problem, 'key' | 'title' | 'level'>[]): Headline | null {
  const lit = (key: string) => rows.some((r) => r.key === key && (r.level === 'warn' || r.level === 'bad'));
  const lamped = problems.filter((p) => (p.key === 'missile' && lit('misl')) || ((p.key === 'shields' || p.key === 'face') && lit('shld')));
  const all = warningWords(rows, lamped);
  if (all.length) return { text: all.length > 1 ? `${all[0].text} +${all.length - 1}` : all[0].text, level: all[0].level };
  return rows.some((r) => r.level !== 'unknown') ? { text: 'All clear', level: 'ok' } : null;
}

/**
 * Every warning in the words of the ship panel (its problems) and the Warning lights panel (the rest), worst first.
 * A light that a problem already names is not said twice.
 */
export function warningWords(rows: LampRow[], problems: Pick<Problem, 'key' | 'title' | 'level'>[]): Headline[] {
  const said = new Set(problems.map((p) => p.key));
  const covered: Record<string, boolean> = { misl: said.has('missile'), shld: said.has('shields') || said.has('face') };
  const lit = rows.flatMap((r): Headline[] =>
    // the missile lamp speaks through its problem only: lit and steady it is just a lamp (missile.ts)
    (r.level === 'warn' || r.level === 'bad') && r.key !== 'misl' && !covered[r.key]
      ? [{ text: r.key === 'hit' ? 'Taking hits' : `${r.name} ${r.level === 'bad' ? 'warning' : 'caution'}`, level: r.level }]
      : []);
  return [...problems.map((p): Headline => ({ text: p.title, level: p.level })), ...lit].sort((a, b) => Number(b.level === 'bad') - Number(a.level === 'bad'));
}

/** `on`: null = the game does not say. */
export type SystemRow = { key: string; name: string; short: string; icon: string; on: boolean | null };
const SYSTEMS: [key: string, name: string, short: string, icon: string][] = [
  ['Power plant', 'Power plant', 'Plant', IC.bolt],
  ['Engines', 'Engines', 'Engines', ICON.thruster],
  ['Weapons', 'Weapons', 'Weapons', IC.target],
  ['Shield gen', 'Shield generators', 'Shields', IC.shield],
  ['Shield emit', 'Shield emitters', 'Emitters', ICON.emit],
  ['Coolers', 'Coolers', 'Coolers', ICON.snow],
  ['Life support', 'Life support', 'Life', IC.pulse],
  ['Sensors', 'Sensors', 'Sensors', IC.radar],
];
/** The eight every ship has, then artificial gravity on the ships that send it. */
export function systemRows(ship: Pick<Ship, 'power'> | null): SystemRow[] {
  const sent = new Map((ship?.power ?? []).map((p) => [p.label, p.on]));
  const list = sent.has('Gravity') ? [...SYSTEMS, ['Gravity', 'Gravity', 'Gravity', ICON.gravity] as (typeof SYSTEMS)[number]] : SYSTEMS;
  return list.map(([key, name, short, icon]) => ({ key, name, short, icon, on: sent.get(key) ?? null }));
}

export type CabinRow = { key: 'gear' | 'lights' | 'doors'; name: string; icon: string; value: string };
/** Gear, lights and doors. The game sends lights only while they are on, so "Off" needs a ship that reports power. */
export function cabinRows(ship: Pick<Ship, 'chips' | 'power'> | null): CabinRow[] {
  const chips = ship?.chips ?? [];
  const door = chips.find((c) => c.startsWith('Doors '))?.slice(6);
  const lock = chips.find((c) => /locked$/i.test(c))?.toLowerCase();
  const doors = [door === 'opened' ? 'open' : door, lock].filter(Boolean).join(', ');
  return [
    { key: 'lights', name: 'Lights', icon: ICON.bulb, value: chips.includes('Lights on') ? 'On' : ship?.power.length ? 'Off' : '—' },
    { key: 'doors', name: 'Doors', icon: ICON.door, value: doors ? doors[0].toUpperCase() + doors.slice(1) : '—' },
  ];
}

export type GunRow = { name: string; count: number; icon: string; text: string; state: 'ready' | 'powered' | 'off' | 'locked' };
const GUN_WORD = { ready: 'Ready', powered: 'Powered', off: 'No power', locked: 'Locked' } as const;
/** One row per gun type and state, types in the order the game lists them: a powered and an unpowered gun stay told apart. */
export function gunRows(ship: Pick<Ship, 'weapons'> | null): GunRow[] {
  const all = ship?.weapons ?? [];
  return [...new Set(all.map((g) => g.name))].flatMap((name) =>
    (['ready', 'powered', 'off', 'locked'] as const).flatMap((state): GunRow[] => {
      const count = all.filter((g) => g.name === name && g.state === state).reduce((n, g) => n + g.count, 0);
      return count ? [{ name, count, icon: IC.target, text: GUN_WORD[state], state }] : [];
    }));
}

export type CmRow = { key: string; name: string; icon: string; value: string; level: '' | 'warn' | 'bad' };
/** Decoys and noise first, then every other countermeasure the ship reports, as plain counts. Not reported reads "—". */
export function cmRows(ship: Pick<Ship, 'cms'> | null): CmRow[] {
  const sent = ship?.cms ?? [];
  const known: [string, string, string][] = [['decoy', 'Decoy', ICON.burst], ['noise', 'Noise', IC.pulse]];
  const rest = sent.map((c) => c.label).filter((l) => !known.some(([k]) => k === l.toLowerCase()));
  return [...known, ...[...new Set(rest)].map((l): [string, string, string] => [l.toLowerCase(), l, ICON.burst])].map(([key, name, icon]) => {
    const amount = sent.find((c) => c.label.toLowerCase() === key)?.amount;
    return {
      key,
      name,
      icon,
      value: amount === undefined ? '—' : amount ? `${amount}` : 'Empty',
      level: amount === undefined ? '' : amount === 0 ? 'bad' : amount <= 5 ? 'warn' : '',
    };
  });
}

export type TankRow = { key: 'h2' | 'qt' | 'boost'; name: string; icon: string; pct: number | null; level: '' | 'warn' | 'bad' };
/** Hydrogen, quantum fuel and boost. null = not reported: never drawn as an empty tank. */
export function tankRows(ship: Pick<Ship, 'h2' | 'qt' | 'boost'> | null): TankRow[] {
  const tank = (p: number | null) => {
    const l = lvlTank(p);
    return l === 'warn' || l === 'bad' ? l : '';
  };
  const boost = ship?.boost ?? null;
  return [
    { key: 'h2', name: 'Hydrogen', icon: IC.drop, pct: ship?.h2 ?? null, level: tank(ship?.h2 ?? null) },
    { key: 'qt', name: 'Quantum', icon: ICON.atom, pct: ship?.qt ?? null, level: tank(ship?.qt ?? null) },
    // boost refills by itself
    { key: 'boost', name: 'Boost', icon: ICON.chevrons, pct: boost, level: boost !== null && boost < 10 ? 'warn' : '' },
  ];
}
