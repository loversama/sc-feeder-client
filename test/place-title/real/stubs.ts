/** In place of the parts of the app the title window asks, which need the whole app behind them. */
import path from 'node:path';

export const state = { theme: 'default' };
let party: Electron.BrowserWindow | null = null;
export const setPartyWindow = (w: Electron.BrowserWindow) => (party = w);

export const getPreloadPath = (file: string) => path.join(__dirname, 'preload', file.replace(/\.mjs$/, '.cjs'));
export const getPartyOverlaySettings = () => ({ partyOverlayDisplayId: 0 });
export const getPartyOverlayBounds = () => (party && !party.isDestroyed() ? party.getBounds() : null);
export const getOverlayBounds = () => null;
export const gameWindow = () => null;
export const winKeys = () => null;
export const isGameWindow = () => false;
export const error = (_m: string, text: string) => console.error(text);
export const debug = () => {};
export const info = () => {};
export const warn = () => {};
