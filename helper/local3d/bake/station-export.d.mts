import type { startHelper } from './builder.mjs';

export function exportStation(o: {
  helper: ReturnType<typeof startHelper>;
  helperDir: string;
  cache: string;
  source: { container: string; outside?: string; hull?: string; reach?: number };
  step?: (name: 'meshes' | 'materials' | 'pictures', done: number, total: number) => void;
  raw?: boolean; shared?: object; nearMin?: number; levels?: string[];
}): Promise<{ placements: string; failed: Record<string, string[]>; rows: number }>;
