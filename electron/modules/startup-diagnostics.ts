/** Debug page only: says how "start with the computer" stands. It changes nothing. */
import { app } from 'electron';
import * as logger from './logger';
import { getLaunchOnStartup } from './config-manager';
import { osStartupEnabled } from './enhanced-startup-manager';

const MODULE_NAME = 'StartupDiagnostics';

export interface StartupDiagnosticResult {
  isConfigured: boolean;
  osRegistered: boolean;
  pathExists: boolean;
  errors: string[];
  warnings: string[];
  recommendations: string[];
  platformDetails: { platform: string; isPackaged: boolean; execPath: string };
}

export async function diagnoseStartupSystem(): Promise<StartupDiagnosticResult> {
  const result: StartupDiagnosticResult = {
    isConfigured: getLaunchOnStartup(),
    osRegistered: osStartupEnabled(),
    pathExists: true,
    errors: [],
    warnings: [],
    recommendations: [],
    platformDetails: { platform: process.platform, isPackaged: app.isPackaged, execPath: process.execPath },
  };
  if (result.isConfigured !== result.osRegistered) {
    result.warnings.push(`The setting is ${result.isConfigured ? 'on' : 'off'}, the system's entry is ${result.osRegistered ? 'on' : 'off'}`);
    result.recommendations.push('Switch "Start with the computer" off and on again');
  }
  return result;
}

export async function testStartupFunctionality(): Promise<void> {
  const d = await diagnoseStartupSystem();
  logger.info(MODULE_NAME, `setting ${d.isConfigured ? 'on' : 'off'}, system ${d.osRegistered ? 'on' : 'off'}`);
}
