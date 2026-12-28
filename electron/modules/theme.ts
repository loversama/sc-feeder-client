/**
 * The app's look (Settings, "Appearance"). Decided here once and sent to every window at the same moment.
 *
 * Which theme is on, and that it can follow the ship, stays on this PC: nothing here writes to the log. The website's
 * pages get the colours, never the name, and nothing they ask the server for depends on them.
 */
import { app, ipcMain, webContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUTO_READY, followsSeat, NO_SEAT, seatedNow, stepSeat, themeNow, type Seat, type ThemeChoice } from '../../shared/themes/choice';
import { THEME_LIST } from '../../shared/themes/list';
import { siteColours } from '../../shared/themes/site';
import { SITE_DRESS, type Dress } from '../../shared/themes/dress';
import { getThemeChoice, setThemeChoice } from './config-manager';
import { isOwnPage, isSite, senderIsOwnPage } from './site-guard';
import { setGround } from './theme-ground';
import { readSeat } from './theme-seat';

const LOOK_MS = 1000;

const devServer = () => (app.isPackaged ? '' : process.env['VITE_DEV_SERVER_URL'] || '');
const folder = () => path.join(app.getAppPath(), devServer() ? 'public' : 'dist', 'themes');

let seat: Seat = NO_SEAT;
let timer: NodeJS.Timeout | null = null;
let worn = 'default';
const read = new Map<string, string>();

function cssOf(id: string): string {
  if (id === 'default') return '';
  let css = devServer() ? undefined : read.get(id);
  if (css === undefined) {
    try {
      css = fs.readFileSync(path.join(folder(), `${id}.css`), 'utf8');
      read.set(id, css);
    } catch {
      css = ''; // the file is missing: Default
    }
  }
  return css;
}

/** What a page puts on. The website's pages get colours only, and no word about which theme they belong to. */
function dressFor(url: string): Dress {
  if (isOwnPage(url)) {
    const css = cssOf(worn);
    return { id: css ? worn : 'default', css, base: devServer() ? new URL('themes/', devServer()).href : pathToFileURL(folder() + path.sep).href };
  }
  const theme = isSite(url) ? THEME_LIST.find((t) => t.id === worn && t.id !== 'default') : undefined;
  return theme ? { id: SITE_DRESS, css: siteColours(theme.color), base: 'about:blank' } : { id: 'default', css: '', base: 'about:blank' };
}

function wear(): void {
  const next = themeNow(getThemeChoice(), seat, THEME_LIST);
  if (next === worn) return;
  worn = next;
  setGround(worn === 'default' ? null : (THEME_LIST.find((t) => t.id === worn)?.color.bg ?? null));
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue;
    if (isOwnPage(wc.getURL()) || isSite(wc.getURL())) wc.send('theme:changed', dressFor(wc.getURL()));
  }
}

/** The seat is looked at only while the choice depends on it. */
function follow(): void {
  const wanted = followsSeat(getThemeChoice());
  if (wanted && !timer) {
    timer = setInterval(() => {
      seat = stepSeat(seat, readSeat());
      wear();
    }, LOOK_MS);
    timer.unref?.();
  } else if (!wanted && timer) {
    clearInterval(timer);
    timer = null;
    seat = NO_SEAT;
  }
}

/** Chosen by hand: on at once, wherever the player sits now. */
export function chooseTheme(patch: Partial<ThemeChoice>): ThemeChoice {
  const choice = setThemeChoice(patch);
  if (followsSeat(choice) && !timer) seat = seatedNow(readSeat());
  follow();
  wear();
  return choice;
}

/** Before the first window. */
export function registerTheme(): void {
  follow();
  wear();
  ipcMain.on('theme:now', (e) => {
    e.returnValue = e.senderFrame ? dressFor(e.senderFrame.url) : null;
  });
  ipcMain.handle('theme:choice', (e) => (senderIsOwnPage(e) ? { choice: getThemeChoice(), auto: AUTO_READY } : null));
  ipcMain.handle('theme:choose', (e, patch: Partial<ThemeChoice>) => {
    if (!senderIsOwnPage(e)) return null;
    const choice = chooseTheme(patch);
    // the settings and What's new may both be open
    for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && wc.id !== e.sender.id && isOwnPage(wc.getURL())) wc.send('theme:choice-changed', choice);
    return choice;
  });
}
