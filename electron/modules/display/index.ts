/** The local link for VOIDLOG displays (iCUE widgets), put together with the app: its telemetry, sign-in and Settings. */
import path from 'node:path';
import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { cleanEvents, cleanLocal, cleanSnapshot } from '../../../shared/display/clean';
import type { OwnFrame } from '../../../shared/display/protocol';
import type { TelemetryPageFrame } from '../../../shared/telemetry/page-types';
import { getAccountHandle, getAuthStatus } from '../auth-manager';
import { figureBody, onFigureBody } from '../body-choice-app';
import { getDisplaysOn, getTelemetrySettings, setDisplaysOn } from '../config-manager';
import { nameOfItem } from '../item-names';
import { kitStore } from '../kit-live';
import { local3dForDisplays, local3dGear } from '../local3d';
import * as logger from '../logger';
import { senderIsOwnPage } from '../site-guard';
import { pageForDisplays } from '../telemetry/page-ipc';
import { wornTheme } from '../theme';
import { changeMarker, listMarkers } from '../location/own-markers';
import { routeForDisplay, setRouteFromDisplay } from '../location/route-manager';
import { DisplayActs } from './acts';
import { DisplayAnswers } from './answers';
import { DisplayEveryone } from './everyone';
import { DisplayFigure } from './figure';
import { sessionKeys } from './keys';
import { DisplayLink } from './link';
import { DisplayStore } from './store';

const MODULE_NAME = 'Displays';

export function registerDisplays(): void {
  const key = sessionKeys();
  const figure = new DisplayFigure({
    kit: () => kitStore.kit, name: nameOfItem, body: () => figureBody().current(), real: () => getTelemetrySettings().figureColours === 'real',
    on: local3dForDisplays.on, pending: local3dForDisplays.pending, models: local3dGear,
  });
  const answers = new DisplayAnswers({ figure, name: nameOfItem, isSignedIn: () => getAuthStatus().isAuthenticated, get: pageForDisplays.get, getBytes: pageForDisplays.getBytes, key });

  const frame = (f: TelemetryPageFrame): OwnFrame => {
    const who = getAuthStatus();
    return {
      t: 'me', at: f.at, status: f.status, cfg: f.setup.cfgEnabled, channel: f.channel, fps: f.fps, lastFrameAt: f.lastFrameAt,
      name: who.username ?? getAccountHandle() ?? '', account: who.isAuthenticated && who.userId ? key.person(who.userId) : '', look: wornTheme(),
      snapshot: cleanSnapshot(f.snapshot, key), local: cleanLocal(f.local, key), figure: figure.rev,
      ...(f.events ? { events: cleanEvents(f.events, key, true) } : {}),
    };
  };
  const everyone = new DisplayEveryone({ account: () => (getAuthStatus().isAuthenticated ? getAuthStatus().userId : null), get: pageForDisplays.get, key, changed: () => link.roleChanged() });
  const link: DisplayLink = new DisplayLink({
    store: new DisplayStore(path.join(app.getPath('userData'), 'displays.json')),
    answers, everyone,
    acts: new DisplayActs({ isSignedIn: () => getAuthStatus().isAuthenticated, route: routeForDisplay, setRoute: setRouteFromDisplay, markers: listMarkers, change: changeMarker }),
    whole: () => {
      const f = pageForDisplays.whole();
      return f && frame(f);
    },
    follow: (on) => pageForDisplays.follow(on ? (f) => link.push(frame(f)) : null),
    appVersion: app.getVersion(),
    warn: (m) => logger.warn(MODULE_NAME, m),
  });
  pageForDisplays.onAccount(() => {
    answers.forget();
    everyone.forget(); // the next look (Settings, or a display that wants it) asks for the new account
    link.accountChanged();
  });

  // told also while no telemetry comes in; changes close together are told as one
  let telling: ReturnType<typeof setTimeout> | null = null;
  const figureChanged = () => {
    figure.changed();
    telling ??= setTimeout(() => {
      telling = null;
      const f = pageForDisplays.whole();
      if (f) link.push(frame(f));
    }, 250);
  };
  kitStore.onChange(figureChanged);
  onFigureBody(figureChanged);
  pageForDisplays.onFigureColours(figureChanged);
  local3dForDisplays.onChange(figureChanged);

  // our own Settings only, never a website shown in the app
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (!senderIsOwnPage(e)) throw new Error('Not available here');
      return fn(...args);
    });
  handle('displays:state', () => {
    if (link.state().displays.length) void everyone.look();
    return link.state();
  });
  handle('displays:on', async (on) => {
    setDisplaysOn(on === true);
    await link.setOn(on === true);
    return link.state();
  });
  handle('displays:pair', async (on) => {
    await link.pair(on === true);
    return link.state();
  });
  handle('displays:allow', (id) => {
    if (typeof id === 'number') link.allow(id);
    return link.state();
  });
  handle('displays:may', (to) => {
    const { id, what, on } = (to ?? {}) as { id?: unknown; what?: unknown; on?: unknown };
    if (typeof id === 'string' && (what === 'acts' || what === 'everyone')) link.setMay(id, what, on === true);
    return link.state();
  });
  handle('displays:remove', async (id) => {
    if (typeof id === 'string') await link.remove(id);
    return link.state();
  });

  void link.setOn(getDisplaysOn());
  app.on('before-quit', () => void link.stop());
}
