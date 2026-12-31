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
import { endShowing, inTime, pickedLook, stillShowing, type Showing } from '../../shared/themes/showing';
import { THEME_LIST } from '../../shared/themes/list';
import { siteColours } from '../../shared/themes/site';
import { SITE_DRESS, type Dress } from '../../shared/themes/dress';
import { getThemeChoice, setThemeChoice } from './config-manager';
import { isOwnPage, isSite, senderIsOwnPage } from './site-guard';
import { setGround } from './theme-ground';
import { readSeat } from './theme-seat';

const LOOK_MS = 1000;
/** While the look doesn't depend on the seat: only so that Auto, once picked, knows the last ship. */
const IDLE_LOOK_MS = 5000;

const devServer = () => (app.isPackaged ? '' : process.env['VITE_DEV_SERVER_URL'] || '');
const folder = () => path.join(app.getAppPath(), devServer() ? 'public' : 'dist', 'themes');

let seat: Seat = NO_SEAT;
let timer: NodeJS.Timeout | null = null;
let every = 0;
/** Just picked, and the card is still open: worn whatever the seat is. */
let showing: Showing | null = null;
let worn = 'default';
const read = new Map<string, string>();
/** For the displays on this PC, which wear the same. */
export const wornTheme = (): string => worn;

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
  showing = inTime(showing, performance.now());
  const next = showing?.id ?? themeNow(getThemeChoice(), seat, THEME_LIST);
  if (next === worn) return;
  worn = next;
  setGround(worn === 'default' ? null : (THEME_LIST.find((t) => t.id === worn)?.color.bg ?? null));
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue;
    if (isOwnPage(wc.getURL()) || isSite(wc.getURL())) wc.send('theme:changed', dressFor(wc.getURL()));
  }
}

function follow(): void {
  const ms = followsSeat(getThemeChoice()) ? LOOK_MS : IDLE_LOOK_MS;
  if (timer && every === ms) return;
  if (timer) clearInterval(timer);
  every = ms;
  timer = setInterval(() => {
    seat = stepSeat(seat, readSeat());
    wear();
  }, ms);
  timer.unref?.();
}

/** Chosen by hand: on at once in every window, also a look for the other seat. `by`: the page with the card. */
function chooseTheme(patch: Partial<ThemeChoice>, by: number): ThemeChoice {
  const choice = setThemeChoice(patch);
  seat = seatedNow(seat, readSeat());
  showing = { id: pickedLook(patch, choice, seat, THEME_LIST, AUTO_READY), by, at: performance.now() };
  follow();
  wear();
  return choice;
}

/** The card is closed: back to the look for the seat. */
function closed(by: number): void {
  showing = endShowing(showing, by);
  wear();
}

/** Before the first window. */
export function registerTheme(): void {
  follow();
  wear();
  ipcMain.on('theme:now', (e) => {
    e.returnValue = e.senderFrame ? dressFor(e.senderFrame.url) : null;
  });
  ipcMain.handle('theme:choice', (e) => (senderIsOwnPage(e) ? { choice: getThemeChoice(), auto: AUTO_READY, worn } : null));
  ipcMain.handle('theme:choose', (e, patch: Partial<ThemeChoice>) => {
    if (!senderIsOwnPage(e)) return null;
    if (showing?.by !== e.sender.id) {
      const by = e.sender.id;
      e.sender.once('destroyed', () => closed(by));
    }
    const choice = chooseTheme(patch, e.sender.id);
    // the settings and What's new may both be open
    for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && wc.id !== e.sender.id && isOwnPage(wc.getURL())) wc.send('theme:choice-changed', choice);
    return { choice, worn };
  });
  ipcMain.on('theme:card', (e, open: unknown) => {
    if (!senderIsOwnPage(e)) return;
    if (open === true) showing = stillShowing(showing, e.sender.id, performance.now());
    else closed(e.sender.id);
  });
}
