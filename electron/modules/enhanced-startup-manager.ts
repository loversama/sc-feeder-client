/** "Start with the computer": keeps the system's entry in step with the setting. */
import { isTestBuild } from './test-build';
import { app } from 'electron';
import os from 'node:os';
import * as logger from './logger';
import { getLaunchOnStartup, setLaunchOnStartup } from './config-manager';
import { isLinuxAutostart, isLinuxAutostartSync, setLinuxAutostart, autostartPath, autostartTarget } from './linux-autostart';
import { applyLoginItem, isLoginItem, switchedOffInSystem, START_ARGS, type LoginApi } from './login-item';

const MODULE_NAME = 'EnhancedStartupManager';

export interface StartupConfiguration {
  success: boolean;
  enabled: boolean;
  method: 'standard' | 'disabled';
  path?: string;
  args?: string[];
  errors: string[];
  warnings: string[];
}

export const loginApi: LoginApi = {
  get: (query) => app.getLoginItemSettings(query),
  set: (settings) => app.setLoginItemSettings(settings),
};
export const linuxDeps = () => ({ home: os.homedir(), env: process.env, execPath: process.execPath });

/** Is the app registered to start with the computer (per OS)? */
export const osStartupEnabled = (): boolean => (process.platform === 'linux' ? isLinuxAutostartSync(linuxDeps()) : isLoginItem(loginApi, process.execPath));

async function apply(enabled: boolean, byPlayer: boolean): Promise<StartupConfiguration> {
  if (isTestBuild()) return { success: true, enabled: false, method: 'disabled', errors: [], warnings: ['Test build - startup disabled'] };
  // an unpackaged run would register the development Electron
  if (!app.isPackaged || process.env.NODE_ENV === 'development') {
    return { success: true, enabled: false, method: 'disabled', errors: [], warnings: ['Development mode - startup disabled'] };
  }
  try {
    let on: boolean;
    let off = false;
    if (process.platform === 'linux') {
      const deps = linuxDeps();
      await setLinuxAutostart(enabled, deps, !byPlayer);
      on = await isLinuxAutostart(deps);
      off = enabled && !byPlayer && !on;
      logger.info(MODULE_NAME, `Linux autostart ${on ? 'on' : 'off'}: ${autostartPath(deps)}`);
    } else {
      off = enabled && !byPlayer && switchedOffInSystem(loginApi, process.execPath);
      on = applyLoginItem(loginApi, process.execPath, enabled, byPlayer);
      logger.info(MODULE_NAME, `Login item ${on ? 'on' : 'off'}`);
    }
    if (off) logger.info(MODULE_NAME, 'Switched off in the system: left as it is');
    const ok = on === enabled || off;
    return {
      success: ok,
      enabled: on,
      method: 'standard',
      path: process.platform === 'linux' ? autostartTarget(linuxDeps()) : process.execPath,
      args: START_ARGS,
      errors: ok ? [] : [`Start with the computer should be ${enabled ? 'on' : 'off'} and is not`],
      warnings: [],
    };
  } catch (error) {
    const msg = `Could not set start with the computer: ${error}`;
    logger.error(MODULE_NAME, msg);
    return { success: false, enabled: false, method: 'disabled', errors: [msg], warnings: [] };
  }
}

/** At every start of the app. */
export async function initializeStartupSystem(): Promise<StartupConfiguration> {
  return apply(getLaunchOnStartup(), false);
}

/** The player's own switch. */
export async function updateStartupSetting(enabled: boolean): Promise<StartupConfiguration> {
  logger.info(MODULE_NAME, `Updating startup setting to: ${enabled}`);
  setLaunchOnStartup(enabled);
  return apply(enabled, true);
}

/** Started by the system (or asked to): stay in the tray. */
export function shouldStartMinimized(): boolean {
  const item = app.getLoginItemSettings();
  const minimize = (item.wasOpenedAtLogin && item.wasOpenedAsHidden) || ['--hidden', '--minimized', '--start-minimized'].some((a) => process.argv.includes(a));
  logger.info(MODULE_NAME, `Start in the tray: ${minimize}`);
  return minimize;
}

export function getStartupStatus(): { configStored: boolean; osRegistered: boolean; inSync: boolean; isOperationInProgress: boolean; loginItemSettings: any } {
  const configStored = getLaunchOnStartup();
  const osRegistered = osStartupEnabled();
  return {
    configStored,
    osRegistered,
    inSync: configStored === osRegistered,
    isOperationInProgress: false,
    loginItemSettings: app.getLoginItemSettings({ path: process.execPath, args: START_ARGS }),
  };
}
