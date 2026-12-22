/**
 * The gear you wore last, so that your On foot page has it while the game is off. One file on this PC, for the
 * signed-in account. It is read by your own page and by nothing else: what is shared comes from the live log only.
 */
import fs from 'node:fs';
import type { LastWorn } from '../../shared/telemetry/page-types';
import type { LiveKit } from './kit-store';

type Kept = { userId?: string | null; at?: number; kit?: LiveKit; clearedAt?: number };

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

  /** `seenAt` = when the Game.log that names this gear was last written. */
  save(userId: string | null, kit: LiveKit, seenAt: number): void {
    if (!Object.values(kit.slots).some(Boolean)) return; // not known: what was kept stays
    const kept = this.read();
    // a log written before the account changed tells of the other account
    if (seenAt <= (kept.clearedAt ?? 0)) return;
    const next: Kept = { userId, at: Math.round(seenAt), kit: { ...kit, injuries: {} }, clearedAt: kept.clearedAt };
    if (JSON.stringify(next) !== JSON.stringify(kept)) this.write(next);
  }

  get(userId: string | null): LastWorn | null {
    const { userId: whose, at, kit } = this.read();
    return kit && at && whose === userId ? { at, kit } : null;
  }

  /** Another account: forget it. */
  clear(): void {
    this.write({ clearedAt: this.now() });
  }
}
