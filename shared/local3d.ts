/**
 * 3D built on this PC from the player's own game files: what the app's pages and the website are told about it, and
 * the words for it (design: one button, one question, one on/off for the whole app). Pure.
 */

/** Why nothing is being built although something waits. */
export type Local3dWait = 'paused' | 'nogame' | 'game' | 'update' | 'memory' | 'disk' | 'helper';

export type Local3dState = {
  /** false: this system has no game, so no button and no settings card. */
  offered: boolean;
  /** The player has said yes once. */
  yes: boolean;
  /** 3D everywhere. Never true without a yes. */
  on: boolean;
  /** The game's archive was found on this PC. */
  found: boolean;
  why: Local3dWait | null;
  /** Of everything there is to build; null before it is known. */
  progress: { done: number; total: number } | null;
  /** The name of what is being built; '' = nothing. */
  current: string;
  /** Bytes the models take on the disk. */
  space: number;
  /** Free bytes on the drive the models go to, and that drive's name ('C:', '' where drives have none). */
  free: number;
  drive: string;
};

export const LOCAL3D_OFF: Local3dState = { offered: false, yes: false, on: false, found: false, why: null, progress: null, current: '', space: 0, free: 0, drive: '' };

/** What the website is told: nothing about the drive or how full it is. */
export type Local3dSiteState = Pick<Local3dState, 'offered' | 'yes' | 'on' | 'found' | 'why' | 'progress' | 'current'>;
export const forSite = ({ offered, yes, on, found, why, progress, current }: Local3dState): Local3dSiteState => ({ offered, yes, on, found, why, progress, current });

// The disk figures: what the question says and asks for, and what a build that is under way is held to.
/** What stays on the disk once everything is built. */
export const MODELS_SIZE_BYTES = 6.6e8;
/** Free disk space needed to begin: below it the question cannot be answered with yes. */
export const MIN_FREE_DISK_BYTES = 2e9;
/**
 * The floor under a build that is under way or carried on. It is far lower than what it takes to begin, because the
 * models written so far take up room themselves.
 */
export const WAIT_BELOW_BYTES = 7e8;

/** Asked before each new piece, station or type: everything that builds goes by this one. */
export const noRoomToBuild = (free: number): boolean => free < WAIT_BELOW_BYTES;
/** Whether a reason to wait also ends what is being built. Too little room does not: what runs may finish. */
export const stopsWhatRuns = (why: Local3dWait | null): boolean => why !== null && why !== 'disk';
/** How much is still missing for a yes. `built`: what lies there already, and makes it a build carried on. */
export const missingToBegin = (free: number, built = 0): number =>
  Math.max(0, (built >= WAIT_BELOW_BYTES ? WAIT_BELOW_BYTES : MIN_FREE_DISK_BYTES) - free);

/** One decimal, in the units the player's system shows (1 GB = 1,000,000,000 bytes). `up`: never says too little. */
export const gigabytes = (bytes: number, up = false): string => `${((up ? Math.ceil : Math.floor)(Math.max(0, bytes) / 1e8) / 10).toFixed(1)} GB`;
export const sizeWords = (bytes: number): string => (bytes >= 1e9 ? gigabytes(bytes) : `${Math.round(bytes / 1e6)} MB`);

export type Local3dStatus = {
  words: string;
  /** Said after the words, and allowed to change without being read out: "3 of 8", "1.8 GB more". */
  number?: string;
  /** 0 to 1 for the line under it; absent: no line, because nothing is measured. */
  done?: number;
  kind: 'building' | 'waits' | 'paused' | 'wrong';
};

const WAITS: Record<Local3dWait, string> = {
  paused: 'Paused',
  game: 'Waits until the game is closed',
  update: 'Waits for the game update',
  memory: 'Waits for free memory',
  disk: 'Waits for disk space',
  helper: "3D can't be built on this PC",
  nogame: "Star Citizen wasn't found",
};

export function waitStatus(why: Local3dWait, free: number): Local3dStatus {
  return {
    words: WAITS[why],
    ...(why === 'disk' && noRoomToBuild(free) ? { number: `${gigabytes(WAIT_BELOW_BYTES - free, true)} more` } : {}),
    kind: why === 'paused' ? 'paused' : why === 'helper' || why === 'nogame' ? 'wrong' : 'waits',
  };
}

/**
 * The status beside a figure's 3D button: only while 3D is on and something of this figure isn't built.
 * `total` pieces belong to the figure, `pending` of them are still missing.
 */
export function figureStatus(state: Local3dState, figure: { total: number; pending: number; own: boolean }): Local3dStatus | null {
  if (!state.on || !figure.pending) return null;
  const total = Math.max(figure.total, figure.pending);
  const done = (total - figure.pending) / total;
  if (state.why) return { ...waitStatus(state.why, state.free), ...(state.why === 'helper' || state.why === 'nogame' ? {} : { done }) };
  return { words: figure.own ? 'Building your gear' : 'Building this gear', number: `${total - figure.pending} of ${total}`, done, kind: 'building' };
}
