/**
 * The gear you wore last, so that your On foot page has it while the game is off. One file on this PC. It is read by
 * your own page and by nothing else: what is shared comes from the live log only.
 *
 * It belongs to the last account that signed in (to nobody while nobody ever did). Signed out, or starting without a
 * network, it is only not shown. It is emptied when a different account signs in.
 */
import fs from 'node:fs';
import type { LastWorn } from '../../shared/telemetry/page-types';
import type { LiveKit } from './kit-store';

type Kept = { owner?: string; at?: number; kit?: LiveKit; clearedAt?: number };

export class LastWornStore {
  constructor(private readonly file: string, private readonly now: () => number = Date.now) {}

  private read(): Kept {
    try {
      return (JSON.parse(fs.readFileSync(this.file, 'utf8')) as Kept | null) ?? {};
    } catch {
      return {};
    }
  }

  private write(kept: Kept): void {
    try {
      fs.writeFileSync(`${this.file}.part`, JSON.stringify(kept));
      fs.renameSync(`${this.file}.part`, this.file);
    } catch {
      /* the next change tries again */
    }
  }

  /** The file as it stands for whoever is signed in; null = signed out, and it is somebody's. */
  private for(userId: string | null): Kept | null {
    let kept = this.read();
    if (!userId) return kept.owner ? null : kept;
    if (kept.owner !== userId) {
      // another account than the file's: forget it. A guest's gear goes to whoever signs in first.
      kept = kept.owner ? { owner: userId, clearedAt: this.now() } : { ...kept, owner: userId };
      this.write(kept);
    }
    return kept;
  }

  /**
   * `seenAt` = when the log that names this gear was last written. `proven` = the log itself names this account's
   * player, so its age says nothing about whose it is.
   */
  save(userId: string | null, kit: LiveKit, seenAt: number, proven = false): void {
    const kept = this.for(userId);
    if (!kept) return;
    if (!Object.values(kit.slots).some(Boolean)) return; // not known: what was kept stays
    // a log written before the account changed tells of the other account
    if (!proven && seenAt <= (kept.clearedAt ?? 0)) return;
    const next: Kept = { owner: kept.owner, at: Math.round(seenAt), kit: { ...kit, injuries: {} }, clearedAt: kept.clearedAt };
    if (JSON.stringify(next) !== JSON.stringify(kept)) this.write(next);
  }

  get(userId: string | null): LastWorn | null {
    const { at, kit } = this.for(userId) ?? {};
    return kit && at ? { at, kit } : null;
  }
}
