import type { startHelper } from './builder.mjs';

/** For each job line of one batch, the `[archive entry, sum]` pairs that are its own. */
export function sound(matrix: Array<Array<number | null>>): boolean;
export function readsByLine(lines: string[], reads: Array<[string, unknown]>): Array<Array<[string, unknown]>>;

/** The description at the head of a .glb file. */
export function glbHeader(file: string): { meshes?: unknown[]; accessors?: unknown[] };

export function exportStation(o: {
  helper: ReturnType<typeof startHelper>;
  helperDir: string;
  cache: string;
  /** `containers`: many read in one pass instead of `container`; each gets its own placements file. */
  source: { container?: string; containers?: string[]; outside?: string; hull?: string; reach?: number; lamps?: boolean };
  step?: (name: 'meshes' | 'materials' | 'pictures', done: number, total: number) => void;
  raw?: boolean;
  /** One object for all stations built into one cache: what they share is read once. */
  shared?: Record<string, unknown>;
  /** The paint file's or its family's `nearMin`: no narrower mesh is painted with its own material. */
  nearMin?: number;
  /** Which coarser meshes of the large parts are read too. */
  levels?: string[];
}): Promise<{ placements: string; containers?: Record<string, { placements: string; rows: number }>; failed: Record<string, string[]>; rows: number; /** With `shared`: `[archive entry, sum]` of everything this station is made from. */ reads?: Array<[string, unknown]> }>;

/** The helper's `[container, [x, y, z], [r, g, b]]` lamps as placement rows without a mesh. */
export function lampRows(lamps?: unknown[]): Array<[string, string, number[][], number[]]>;
export function inFrame(whole: unknown[][], shell: unknown[][], name: string): any[][];
