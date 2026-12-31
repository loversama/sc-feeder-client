/**
 * Writing the player's user.cfg (no Electron, tested on real files). Players write-protect it on purpose: the
 * protection is only taken off when the player asks for that, for one write, and always goes back on. The new text is written beside the file and moved
 * over it, so the game never finds an empty or half file.
 */
import { promises as fsp } from 'node:fs';
import { enableCfgFlag, readCfgForEdit } from './user-cfg';

/** A virus scanner or the game may hold the file for a moment. */
const TRIES = 4;
const WAIT_MS = 150;

export async function replaceCfgFile(p: string, text: string, warn: (message: string) => void = () => {}): Promise<void> {
  // a user.cfg that is a link stays one
  const file = await fsp.realpath(p).catch(() => p);
  const mode = await fsp.stat(file).then(
    (s) => s.mode & 0o7777,
    (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    },
  );
  // the Windows read-only attribute shows as a mode without the owner's write bit
  const locked = mode !== null && !(mode & 0o200);
  const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
  try {
    await fsp.writeFile(tmp, text, { flag: 'wx' });
    if (mode !== null) await fsp.chmod(tmp, mode | 0o200);
    if (locked) await fsp.chmod(file, mode | 0o200);
    for (let i = 1; ; i++) {
      try {
        await fsp.rename(tmp, file);
        break;
      } catch (err) {
        if (i >= TRIES) throw err;
        await new Promise((r) => setTimeout(r, WAIT_MS));
      }
    }
  } finally {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    if (locked) await fsp.chmod(file, mode).catch((err) => warn(`Could not write-protect ${file} again: ${err}`));
  }
}

export type CfgWrite = {
  path: string;
  changed: boolean;
  backup?: string;
  /** Not written: the line the player has to add themselves, and why. */
  byHand?: string;
  why?: 'read-only' | 'refused';
};

/** The file carries the write protection (the Windows read-only attribute). A missing file does not. */
export const isWriteProtected = (p: string): Promise<boolean> =>
  fsp.stat(p).then(
    (s) => !(s.mode & 0o200),
    () => false,
  );

/**
 * Set `key=1`. A file that already has it is not touched at all, and a write-protected one only with `unlock` (the
 * player asked). Never throws: not writing is part of the answer.
 */
export async function enableKeyInCfgFile(p: string, key: string, log: { warn(m: string): void; error(m: string): void }, unlock = false): Promise<CfgWrite> {
  try {
    // Only ENOENT means "new file"; any other read error throws (never overwrite without a backup).
    const { text } = await readCfgForEdit(p, (f) => fsp.readFile(f, 'utf8'));
    const { text: next, changed } = enableCfgFlag(text, key);
    if (!changed) return { path: p, changed: false };
    if (!unlock && (await isWriteProtected(p))) return { path: p, changed: false, byHand: `${key}=1`, why: 'read-only' };
    let backup: string | undefined;
    if (text) {
      // written afresh, not copied: a copy would carry the protection with it
      backup = `${p}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
      await fsp.writeFile(backup, text);
    }
    await replaceCfgFile(p, next, log.warn);
    return { path: p, changed: true, backup };
  } catch (err) {
    log.error(`Could not set ${key} in ${p}: ${err}`);
    return { path: p, changed: false, byHand: `${key}=1`, why: 'refused' };
  }
}
