/**
 * The local player's own body item ids this session.
 *
 * The game writes a CSCActorCorpseUtils list for any body it processes, not only the player's own.
 * A list is the player's own death only when its body item is one of these. Gear is not enough: a gun
 * handed to a friend, or looted, would turn their death into the player's. Ids are learned from
 * AttachmentReceived lines, which only ever name the local player.
 */
const MAX_BODIES = 8; // a respawn can bring a new body id
const MAX_AGE_MS = 24 * 3600_000;

const OWN_BODY = /^<([^>]+)> \[Notice\] <AttachmentReceived> Player\[[^\]]+\] Attachment\[[^,]+,\s*[^,]+,\s*(\d+)\] Status\[\w+\] Port\[Body_ItemPort\]/;
const LISTED_BODY = /^<([^>]+)> \[Notice\] <Adding non kept item \[CSCActorCorpseUtils::PopulateItemPortForItemRecoveryEntitlement\]>\s+Item '[^']*?_(\d+) - Class\(.*?Port Name 'Body_ItemPort'/;

export class OwnKit {
  /** Body item id -> time of the log line that last showed it on the player; oldest first. */
  private readonly bodies = new Map<string, number>();

  /** Remembers the body of an AttachmentReceived line; other lines are ignored. */
  note(line: string): void {
    if (!line.includes('<AttachmentReceived>')) return;
    const m = OWN_BODY.exec(line);
    if (!m) return;
    this.bodies.delete(m[2]);
    this.bodies.set(m[2], Date.parse(m[1]));
    if (this.bodies.size > MAX_BODIES) this.bodies.delete(this.bodies.keys().next().value as string);
  }

  /** True on the body line of the player's own list; a list has one. */
  claimsDeath(line: string): boolean {
    if (!line.includes('CSCActorCorpseUtils')) return false;
    const m = LISTED_BODY.exec(line);
    if (!m) return false;
    const seen = this.bodies.get(m[2]);
    return seen !== undefined && Math.abs(Date.parse(m[1]) - seen) <= MAX_AGE_MS;
  }

  clear(): void {
    this.bodies.clear();
  }
}
