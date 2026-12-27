/** Writes `<id>.css` for every maker's theme, and the font files beside them (or inside, with `embed`). */
export function buildThemes(out: string, options?: { embed?: boolean }): Promise<void>
