/**
 * What the game's own display taught about how far a body's turn is off, kept on this PC across restarts: body and
 * degrees, with the day and the game's version, never a place. Another game version throws it away. No Electron import.
 */
export type LearnedTurn = { degrees: number; date: string; game: string };
export type LearnedTurns = Record<string, LearnedTurn>;

export type KeptTurns = { get(body: string): number | null; set(body: string, degrees: number): void; delete(body: string): void };

export type TurnStoreDeps = {
  read(): LearnedTurns;
  write(all: LearnedTurns): void;
  /** The running game: LIVE and PTU are kept apart. null = not known yet. */
  game(): { channel: string; version: string } | null;
  now?(): number;
};

export function turnStore(d: TurnStoreDeps): KeptTurns {
  let all: LearnedTurns | null = null;
  /** Learned while the game's version was not known: for this run only. */
  const unversioned = new Map<string, number>();
  const stored = () => (all ??= { ...d.read() });
  const save = () => d.write(stored());
  return {
    get(body) {
      const game = d.game();
      if (!game) return unversioned.get(body) ?? null;
      const key = `${game.channel}:${body}`;
      const entry = stored()[key];
      if (!entry) return unversioned.get(body) ?? null;
      if (entry.game === game.version && Number.isFinite(entry.degrees)) return entry.degrees;
      delete stored()[key];
      save();
      return null;
    },
    set(body, degrees) {
      const game = d.game();
      if (!game) return void unversioned.set(body, degrees);
      unversioned.delete(body);
      stored()[`${game.channel}:${body}`] = { degrees, date: new Date(d.now?.() ?? Date.now()).toISOString().slice(0, 10), game: game.version };
      save();
    },
    delete(body) {
      unversioned.delete(body);
      const game = d.game();
      if (!game || !stored()[`${game.channel}:${body}`]) return;
      delete stored()[`${game.channel}:${body}`];
      save();
    },
  };
}

/** For a run without a place to keep it. */
export function runTurns(): KeptTurns {
  const turns = new Map<string, number>();
  return { get: (b) => turns.get(b) ?? null, set: (b, v) => void turns.set(b, v), delete: (b) => void turns.delete(b) };
}
