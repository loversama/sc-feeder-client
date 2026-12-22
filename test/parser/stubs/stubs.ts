// Stand-ins for the Electron-bound modules log-parser.ts imports, so the parser runs under plain node.
export const emitted: Array<{ event: any; level: number }> = [];
/** Deaths the parser handed on for matching with a ship loss: what would put a name on that loss. */
export const deaths: string[] = [];
export const clearEmitted = () => { emitted.length = 0; deaths.length = 0; };
