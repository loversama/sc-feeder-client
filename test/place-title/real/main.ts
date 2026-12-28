/**
 * The real title window, pages and preloads on a virtual screen, beside the compass with its route box and the party
 * list. Without a compositor a see-through window cannot be photographed on the screen, so each is captured by itself
 * and compose.py lays them over a drawn scene in the order the app stacks them.
 */
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cancelPlaceTitle, preparePlaceTitle, registerPlaceTitleWindow, showPlaceTitle } from '../../../electron/modules/title/place-title-window';
import { compassBounds } from '../../../electron/modules/location/compass-place';
import { partyOverlayBounds } from '../../../electron/modules/overlay/party-overlay-settings';
import { SCENES as ROUTES } from '../../../scripts/compass-preview/route-scenes';
import { previewParty, previewRoster } from '../../../scripts/overlay-preview/fixtures';
import { partyView } from '../../../shared/overlay/party-view';
import { state, setPartyWindow } from './stubs';

const here = __dirname;
const out = process.argv.filter((a) => !a.startsWith('--')).at(-1)!;
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

ipcMain.on('theme:now', (e) => {
  const id = state.theme;
  const folder = path.join(here, 'dist/themes');
  e.returnValue = id === 'default' ? { id, css: '', base: 'about:blank' } : { id, css: fs.readFileSync(path.join(folder, `${id}.css`), 'utf8'), base: pathToFileURL(folder + path.sep).href };
});
// as the app does: the list's window is only as tall as what is in it
ipcMain.on('party-overlay:content-height', (e, h: number) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (w && h > 0) w.setBounds({ ...w.getBounds(), height: Math.min(Math.ceil(h) + 2, screen.getPrimaryDisplay().bounds.height - 136) });
});

const partyState = (roster: typeof previewParty) => {
  const section = { source: { scope: 'party' as const, id: 'p1', label: 'Party' }, selfId: 'u-bo', layout: null, roster };
  return { status: 'live', partySection: section, view: partyView(section, null, [], Date.now()), orgOn: false, sections: [], source: null, roster: null, layout: null, selfId: 'u-bo', effects: 'off' };
};

async function overlay(page: string, preload: string, bounds: Electron.Rectangle): Promise<BrowserWindow> {
  const w = new BrowserWindow({ ...bounds, show: false, frame: false, transparent: true, backgroundColor: '#00000000', focusable: false, alwaysOnTop: true, enableLargerThanScreen: true, webPreferences: { preload: path.join(here, 'preload', `${preload}.cjs`), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  await w.loadFile(path.join(here, 'dist', `${page}.html`));
  w.showInactive();
  return w;
}
const shot = async (w: BrowserWindow, name: string) => {
  fs.writeFileSync(path.join(out, `${name}.png`), (await w.webContents.capturePage()).toPNG());
  return { file: `${name}.png`, ...w.getBounds() };
};
const titleWindow = () => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'VOIDLOG.GG Place');
const until = async (ok: () => boolean, most = 8000) => { const t = Date.now(); while (!ok() && Date.now() - t < most) await sleep(5); return Date.now() - t; };

app.whenReady().then(async () => {
  fs.mkdirSync(out, { recursive: true });
  registerPlaceTitleWindow();
  const area = screen.getPrimaryDisplay().bounds;
  const times: Record<string, number> = {};
  const layers: Record<string, unknown> = {};
  for (const theme of ['default', 'drake']) {
    state.theme = theme;
    const to = compassBounds(area, 520, 250);
    const compass = await overlay('compass', 'compass-preload', to);
    const scene = ROUTES.find((s) => s.title === 'Reading there, flying')!;
    compass.webContents.send('compass-state', { compass: scene.compass, route: scene.route, note: null, less: false, zoom: to.zoom });
    const party = await overlay('party-overlay', 'party-overlay-preload', partyOverlayBounds(area, { partyOverlayScale: 1, partyOverlayOffsetY: 18 }));
    party.webContents.send('party-overlay-state', partyState(previewParty));
    setPartyWindow(party);
    await sleep(1500);
    const cases = [
      ['arrive', { name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' as const, look: 'title' }],
      ['long', { name: "Samson & Son's Salvage Center", body: 'Wala', system: 'Stanton', kind: 'arrive' as const, look: 'title' }],
      ['caption', { name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' as const, look: 'caption' }],
      ['jump', { name: 'Crusader', body: '', system: 'Stanton', kind: 'jump' as const, look: 'title' }],
      ['movie', { name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' as const, look: 'movie' }],
      // a long list reaching low: the film caption stands to its left
      ['caption-full-list', { name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' as const, look: 'caption' }],
    ] as const;
    for (const [name, title] of cases) {
      if (name === 'caption-full-list') {
        party.webContents.send('party-overlay-state', partyState({ ...previewRoster, scope: 'party' }));
        await sleep(800);
      }
      showPlaceTitle(title, true);
      await until(() => !!titleWindow()?.isVisible());
      await sleep(1900);
      const behind = await shot(titleWindow()!, `${name}-${theme}-title`);
      layers[`${name}-${theme}`] = { width: area.width, height: area.height, layers: [behind, await shot(party, `${name}-${theme}-party`), await shot(compass, `${name}-${theme}-compass`)] };
      await until(() => !titleWindow());
    }
    // how long until a name is on screen, with the window made for it and made ahead
    let t = Date.now();
    showPlaceTitle(cases[0][1], true);
    await until(() => !!titleWindow()?.isVisible());
    times[`${theme}: shown, from nothing (ms)`] = Date.now() - t;
    await sleep(1200);
    t = Date.now();
    cancelPlaceTitle();
    await until(() => !titleWindow());
    times[`${theme}: gone after an alarm (ms)`] = Date.now() - t;
    preparePlaceTitle();
    await sleep(2000);
    t = Date.now();
    showPlaceTitle(cases[3][1], true);
    await until(() => !!titleWindow()?.isVisible());
    times[`${theme}: shown, window made ahead (ms)`] = Date.now() - t;
    cancelPlaceTitle();
    await until(() => !titleWindow());
    compass.destroy();
    party.destroy();
  }
  fs.writeFileSync(path.join(out, 'layers.json'), JSON.stringify(layers));
  console.log(JSON.stringify(times));
  app.quit();
});
