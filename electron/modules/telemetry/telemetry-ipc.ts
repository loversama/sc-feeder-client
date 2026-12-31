/** IPC for telemetry / overlay / Game.log diff (used by the Settings page). */
import { app, clipboard, ipcMain, dialog, shell } from 'electron';
import * as logger from '../logger';
import { getCurrentLogPath } from '../config-manager';
import type { TelemetrySettings } from '../config-manager';
import { getChannelsState, initChannels, selectGameRoot } from '../channel-manager';
import { applyGameRootChange } from '../log-watcher';
import { getGameRoot } from '../config-manager';
import {
  applyTelemetrySettings,
  getTelemetryRecorder,
  enableTelemetryInUserCfg,
  isShownCfgPath,
  cfgManual,
  addToCfgForMe,
  getLogDiffTracker,
  getOverlayState,
  getUserCfgStatus,
} from './telemetry-manager';
import { getTelemetrySettings } from '../config-manager';
import { registerOwnMap } from './own-map';
import { registerTelemetryPageIpc, tellFigureColours } from './page-ipc';
import { syncOverlayFeature, toggleOverlay, isGameRunning } from './overlay-window';
import { gameDetectionSummary } from '../game-state';
import { getPartyOverlaySettings } from '../config-manager';
import { applyPartyOverlaySettings, getPartyOverlayFeed, listPartyOverlayDisplays, syncPartyOverlay, testPartyOverlay, togglePartyOverlay } from '../overlay/party-overlay-window';
import { renderMarkdown } from '../log-diff/log-diff-tracker';
import fsp from 'node:fs/promises';
import path from 'node:path';
import fs from 'node:fs';
import { TELEMETRY_CFG_KEY, TRIGGER_CFG_KEY } from './user-cfg';

const MODULE_NAME = 'TelemetryIPC';

/** The folder dialog for the Star Citizen folder; null when it was closed without a folder. */
export async function chooseGameRoot() {
  const r = await dialog.showOpenDialog({ title: 'Select your Star Citizen folder (the one containing LIVE, PTU, ...)', defaultPath: getGameRoot() || undefined, properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const res = await selectGameRoot(r.filePaths[0]);
  if (res.ok) await applyGameRootChange();
  return { ...res, state: getChannelsState() };
}

export function registerTelemetryIpc(): void {
  registerTelemetryPageIpc();
  registerOwnMap();
  ipcMain.handle('telemetry:get-settings', () => getTelemetrySettings());
  ipcMain.handle('telemetry:set-settings', (_e, patch: Partial<TelemetrySettings>) => {
    const s = applyTelemetrySettings(patch ?? {});
    syncOverlayFeature();
    if (patch?.compassOverlay !== undefined || patch?.compassOrg !== undefined) syncPartyOverlay(); // the compass reads the rosters
    if (patch?.figureColours !== undefined) tellFigureColours();
    return s;
  });
  ipcMain.handle('telemetry:get-state', () => ({
    ...getOverlayState({ maxRowsPerSection: 200 }),
    gameRunning: isGameRunning(),
    gameDetection: gameDetectionSummary(),
    recording: { dir: path.join(app.getPath('userData'), 'telemetry-recordings'), active: !!getTelemetryRecorder()?.active, file: getTelemetryRecorder()?.sessionFile ?? null },
  }));
  ipcMain.handle('telemetry:open-recordings', async () => {
    const dir = path.join(app.getPath('userData'), 'telemetry-recordings');
    await fsp.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    return err ? { ok: false, error: err, dir } : { ok: true, dir };
  });

  // --- Star Citizen channels (LIVE / PTU / ...) ---
  ipcMain.handle('channels:get', () => getChannelsState());
  ipcMain.handle('channels:select-root', () => chooseGameRoot());
  ipcMain.handle('channels:rescan', async () => {
    await initChannels();
    return getChannelsState();
  });
  ipcMain.handle('telemetry:toggle-overlay', () => toggleOverlay());

  // --- In-game party / org overlay ---
  ipcMain.handle('party-overlay:get-settings', () => getPartyOverlaySettings());
  ipcMain.handle('party-overlay:set-settings', (_e, patch) => applyPartyOverlaySettings(patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('party-overlay:toggle', () => togglePartyOverlay());
  ipcMain.handle('party-overlay:displays', () => listPartyOverlayDisplays());
  ipcMain.handle('party-overlay:status', () => {
    const s = getPartyOverlayFeed()?.current;
    if (!s) return null;
    const online = (r: { members: { status: string }[] } | null) => r?.members.filter((m) => m.status !== 'offline').length ?? 0;
    return {
      status: s.status,
      message: s.message ?? null,
      source: s.source,
      sections: s.sections.map((x) => ({ source: x.source, online: online(x.roster) })),
      party: s.party,
      selfId: s.party?.selfId ?? s.selfId ?? null,
      online: online(s.roster),
    };
  });
  // null = could not load (offline / older server); [] = no verified orgs.
  ipcMain.handle('party-overlay:orgs', async () => (await getPartyOverlayFeed()?.refreshOrgs()) ?? null);
  ipcMain.handle('party-overlay:party', async (_e, req: { action?: unknown }) => {
    const feed = getPartyOverlayFeed();
    if (!feed) return { ok: false, error: 'Overlay not ready' };
    if (req?.action !== 'get' && req?.action !== 'leave') return { ok: false, error: 'bad action' };
    return feed.party(req.action);
  });
  ipcMain.handle('party-overlay:test', () => testPartyOverlay());
  ipcMain.handle('telemetry:user-cfg-status', () => getUserCfgStatus());
  ipcMain.handle('telemetry:enable-user-cfg', async (_e, channel?: string) => {
    try {
      return { ok: true, ...(await enableTelemetryInUserCfg(typeof channel === 'string' && channel ? channel : 'all')) };
    } catch (err) {
      logger.error(MODULE_NAME, `enable user.cfg failed: ${err}`);
      return { ok: false, error: (err as Error).message };
    }
  });

  // For the player who adds the line by hand. Only files the app itself has shown, only our two lines.
  const cfgKey = (k: unknown) => (k === TRIGGER_CFG_KEY ? TRIGGER_CFG_KEY : TELEMETRY_CFG_KEY);
  ipcMain.handle('telemetry:cfg-copy-line', (_e, key?: unknown) => clipboard.writeText(`${cfgKey(key)}=1`));
  ipcMain.handle('telemetry:cfg-open-folder', async (_e, p?: unknown) => {
    if (!isShownCfgPath(p)) return false;
    if (fs.existsSync(p)) shell.showItemInFolder(p);
    else return !(await shell.openPath(path.dirname(p)));
    return true;
  });
  ipcMain.handle('telemetry:cfg-manual', (_e, paths?: unknown) => cfgManual(paths));
  ipcMain.handle('telemetry:cfg-add', (_e, p?: unknown, control?: unknown) => addToCfgForMe(p, control === true));

  ipcMain.handle('logdiff:get-report', () => getLogDiffTracker()?.report() ?? null);
  ipcMain.handle('logdiff:export', async () => {
    const t = getLogDiffTracker();
    if (!t) return null;
    const p = await t.exportReport();
    shell.showItemInFolder(p);
    return p;
  });
  /** Pick a baseline Game.log and compare it with the current one (or a second picked file). */
  ipcMain.handle('logdiff:compare-files', async (_e, opts?: { pickCurrent?: boolean }) => {
    const t = getLogDiffTracker();
    if (!t) return null;
    const dir = path.dirname(getCurrentLogPath());
    const pick = async (title: string) => {
      const r = await dialog.showOpenDialog({ title, defaultPath: path.join(dir, 'logbackups'), properties: ['openFile'], filters: [{ name: 'Logs', extensions: ['log', 'txt'] }] });
      return r.canceled ? null : r.filePaths[0];
    };
    const base = await pick('Baseline (older) Game.log');
    if (!base) return null;
    const cur = opts?.pickCurrent ? await pick('Current (newer) Game.log') : getCurrentLogPath();
    if (!cur) return null;
    const report = await t.compareFiles(base, cur);
    const out = path.join(path.dirname(await t.exportReport()), `compare-${Date.now()}.md`);
    await fsp.writeFile(out, renderMarkdown(report));
    shell.showItemInFolder(out);
    return { path: out, counts: report.counts, lost: report.patterns.filter((p) => p.status === 'lost').map((p) => p.name) };
  });
}
