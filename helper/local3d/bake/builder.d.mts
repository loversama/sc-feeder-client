import type { Builder } from '../../../electron/modules/gear-build';

export function openBuilder(work: string, options?: { program: string; archive: string; workerFile: string }): Promise<Builder>;

export function startHelper(work: string, options?: { program: string; archive: string }): {
  pid?: number;
  started: Promise<void>;
  send(lines: string[]): Promise<Array<{ ok: boolean; data?: unknown; textures?: Record<string, number> }>>;
  close(): Promise<void>;
  abort(): Promise<void>;
};
