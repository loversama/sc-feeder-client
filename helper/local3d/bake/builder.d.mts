import type { Builder } from '../../../electron/modules/gear-build';

export function openBuilder(work: string, options?: { program?: string; archive?: string; workerFile?: string; helper?: unknown; baker?: unknown }): Promise<Builder>;
