/**
 * "Start with the computer" on Linux. Electron's setLoginItemSettings does nothing there, so the app writes an
 * XDG autostart entry: ${XDG_CONFIG_HOME:-~/.config}/autostart/voidlog.gg.desktop (read by GNOME, KDE, Xfce,
 * Cinnamon, MATE, LXQt...). It starts the AppImage itself ($APPIMAGE), or the executable when not run from one.
 * No Electron imports, so it is tested with a temporary folder.
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

export const AUTOSTART_FILE = 'voidlog.gg.desktop';

export type AutostartDeps = { home: string; env?: Record<string, string | undefined>; execPath: string };

export function autostartPath(deps: AutostartDeps): string {
  const config = deps.env?.XDG_CONFIG_HOME || nodePath.posix.join(deps.home, '.config');
  return nodePath.posix.join(config, 'autostart', AUTOSTART_FILE);
}

/** What to start: the AppImage when running from one (the mounted execPath changes every run). */
export function autostartTarget(deps: AutostartDeps): string {
  return deps.env?.APPIMAGE || deps.execPath;
}

/** Desktop Entry spec quoting for one Exec argument. */
export function quoteExecArg(arg: string): string {
  return `"${arg.replace(/["`$\\]/g, (c) => `\\${c}`)}"`;
}

/** Without FUSE 2 an AppImage only starts unpacked; the entry has to say so too. */
const EXTRACT = 'APPIMAGE_EXTRACT_AND_RUN';

export function desktopEntry(target: string, extract = false): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=VOIDLOG.GG',
    'Comment=Star Citizen companion',
    `Exec=${extract ? `env ${EXTRACT}=1 ` : ''}${quoteExecArg(target)} --hidden`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

const switchedOff = (text: string) => /^Hidden\s*=\s*true\s*$/im.test(text) || /^X-GNOME-Autostart-enabled\s*=\s*false\s*$/im.test(text);

/** `keepOff`: at a start of the app, an entry the player switched off in their desktop's settings stays as it is. */
export async function setLinuxAutostart(enabled: boolean, deps: AutostartDeps, keepOff = false): Promise<void> {
  const file = autostartPath(deps);
  if (!enabled) {
    await fs.rm(file, { force: true });
    return;
  }
  const before = await fs.readFile(file, 'utf8').catch(() => '');
  if (keepOff && switchedOff(before)) return;
  const extract = !!deps.env?.APPIMAGE && (!!deps.env[EXTRACT] || before.includes(`${EXTRACT}=1`));
  await fs.mkdir(nodePath.posix.dirname(file), { recursive: true });
  await fs.writeFile(file, desktopEntry(autostartTarget(deps), extract), { mode: 0o644 });
}

/** On = our entry starts what we would start now, and is not switched off (Hidden=true / GNOME's toggle). */
export function entryIsOn(text: string, deps: AutostartDeps): boolean {
  if (switchedOff(text)) return false;
  const exec = /^Exec=(.*)$/m.exec(text)?.[1] ?? '';
  return exec.replace(`env ${EXTRACT}=1 `, '').startsWith(quoteExecArg(autostartTarget(deps)));
}

export async function isLinuxAutostart(deps: AutostartDeps): Promise<boolean> {
  try {
    return entryIsOn(await fs.readFile(autostartPath(deps), 'utf8'), deps);
  } catch {
    return false;
  }
}

export function isLinuxAutostartSync(deps: AutostartDeps): boolean {
  try {
    return entryIsOn(readFileSync(autostartPath(deps), 'utf8'), deps);
  } catch {
    return false;
  }
}
