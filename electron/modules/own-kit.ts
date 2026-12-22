/**
 * The item ids the local player wore or carried this session.
 *
 * The game writes a CSCActorCorpseUtils list for any body it processes, not only the player's own.
 * A list is the player's own death only when one of its item ids is in here. Ids are learned from
 * AttachmentReceived lines, which only ever name the local player.
 */
const MAX_IDS = 2000; // a session has shown at most about 150
const MAX_AGE_MS = 24 * 3600_000;
/** The lines of one body list are written within milliseconds of each other. */
const ONE_LIST_MS = 5000;

const ATTACHMENT = /^<([^>]+)> \[Notice\] <AttachmentReceived> Player\[[^\]]+\] Attachment\[[^,]+,\s*[^,]+,\s*(\d+)\]/;
const BODY_LIST_ITEM = /^<([^>]+)> \[Notice\] <Adding non kept item \[CSCActorCorpseUtils::PopulateItemPortForItemRecoveryEntitlement\]>\s+Item '[^']*?_(\d+) - Class\(/;

export class OwnKit {
  /** Item id -> time of the log line that last showed it on the player; oldest first. */
  private readonly ids = new Map<string, number>();
  private claimedAt: number | null = null;

  /** Remembers the item of an AttachmentReceived line; other lines are ignored. */
  note(line: string): void {
    if (!line.includes('<AttachmentReceived>')) return;
    const m = ATTACHMENT.exec(line);
    if (!m) return;
    this.ids.delete(m[2]);
    this.ids.set(m[2], Date.parse(m[1]));
    if (this.ids.size > MAX_IDS) this.ids.delete(this.ids.keys().next().value as string);
  }

  /** True once per body list, on the first line that names one of the player's own items. */
  claimsDeath(line: string): boolean {
    if (!line.includes('CSCActorCorpseUtils')) return false;
    const m = BODY_LIST_ITEM.exec(line);
    if (!m) return false;
    const at = Date.parse(m[1]);
    const seen = this.ids.get(m[2]);
    if (seen === undefined || Math.abs(at - seen) > MAX_AGE_MS) return false;
    if (this.claimedAt !== null && Math.abs(at - this.claimedAt) <= ONE_LIST_MS) return false;
    this.claimedAt = at;
    return true;
  }

  clear(): void {
    this.ids.clear();
    this.claimedAt = null;
  }
}
