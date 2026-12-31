/**
 * Which body parts the game last reported as injured, from Game.log. Pure and without imports.
 * Feed every line of the current session, from its first; `reader.injuries` is the result.
 *
 * A part that is absent means nothing is known about it, never that it is fine. The game does not always write a
 * line when an injury is treated (5.0 has none), so anything that may have healed it drops it, and an old report
 * runs out by itself (`currentInjuries`).
 *
 * The game's own telemetry is the better witness where it is on: it lowers the maximum health while somebody is
 * injured. While a fresh reading says so, nothing runs out and nothing that merely may have healed clears
 * (the bed's hint, a new body); once the maximum is back to full for a few seconds, everything was treated.
 */
export type BodyPart = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR';
/** The game's treatment tier: 1 is the worst, 3 the mildest. */
export type InjuryTier = 1 | 2 | 3;
export type Injuries = Partial<Record<BodyPart, { tier: InjuryTier; at: string }>>;

/** After this long a report no longer says how the player is now. */
export const INJURY_KEPT_MS = 60 * 60_000;
/** A maximum health under this is injured, from this on full. The game sends 100 unhurt, about 95 with one injury. */
export const FULL_HEALTH = 99.5;
/** A reading older than this says nothing about now (the game's stream is often silent for up to 14 s). */
export const HEALTH_FRESH_MS = 60_000;
/** Full again for this long = treated. */
export const TREATED_MS = 3000;
/** A fall of the maximum waits this long for its report in the log, and one this young explains it. */
export const REPORT_WAIT_MS = 10_000;

const PARTS: Record<string, BodyPart> = { Head: 'head', Torso: 'torso', 'Left arm': 'armL', 'Right arm': 'armR', 'Left leg': 'legL', 'Right leg': 'legR' };
/** The names in the med bed's own line (written up to 4.10). */
const TREATED: Record<string, BodyPart> = { head: 'head', torso: 'torso', leftArm: 'armL', rightArm: 'armR', leftLeg: 'legL', rightLeg: 'legR' };

const INJURY = '"(?:Minor|Moderate|Severe) Injury Detected - (Head|Torso|Left arm|Right arm|Left leg|Right leg) - Tier ([123]) ';
const NOTICE = new RegExp(`^<([^>]+)> \\[Notice\\] <SHUDEvent_OnNotification> Added notification ${INJURY}`);
/** The same report once more, when the game comes to show it: a second chance where the first line is missing. */
const SHOWN = new RegExp(`^<([^>]+)> \\[Notice\\] <UpdateNotificationItem> Notification ${INJURY}[^"]*" \\[\\d+\\], Action: Next\\b`);
const BED_HINT = /^<[^>]+> \[Notice\] <SHUDEvent_OnNotification> Added notification "Medical Bed:/;
const BED_TREATED = /^<[^>]+> \[Notice\] <MED BED HEAL> Actor: (\S+) .*Perform surgery event Success/;
const DIED = /^<[^>]+> \[Notice\] <\[ActorState\] Dead>.*?Actor '([^']+)'/;
const SPAWNED = /<AttachmentReceived> Player\[[^\]]+\] Attachment\[[^\]]*\] Status\[(?!local)\w+\] Port\[Body_ItemPort\]/;
const OWN_ITEM = /<AttachmentReceived> Player\[([^\]]+)\]/;
const LOGIN = /<AccountLoginCharacterStatus_Character>.*?\bgeid (\d+)\b.*?\bname (\S+) -/;
const GAME_MODE = /Loading GameModeRecord='([^']*)'/;
const NEW_SESSION = /--system-trace-env-id='[a-z]+-sc-alpha-/;

export class InjuryReader {
  injuries: Injuries = {};
  private handle: string | null = null;
  private character: string | null = null;
  private mode: string | null = null;
  /** The last fresh maximum health and when; full since when; under full since the last clearing. */
  private max: { value: number; at: number } | null = null;
  private fullSince: number | null = null;
  private wasLow = false;
  private reportedAt = -Infinity;
  private fall: { from: number; to: number; at: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Back to "nothing known": a new session, another channel. */
  reset(): void {
    this.handle = null;
    this.character = null;
    this.mode = null;
    this.max = null;
    this.reportedAt = -Infinity;
    this.fall = null;
    this.clear();
  }

  /** The player died or respawned. */
  clear(): void {
    this.injuries = {};
    this.fullSince = null;
    this.wasLow = false;
  }

  /** The maximum health the game's telemetry says now. Missing and zero are no reading. True: the injuries changed. */
  health(value: number): boolean {
    if (!Number.isFinite(value) || value <= 0) return false;
    const now = this.now();
    const before = this.max && now - this.max.at < HEALTH_FRESH_MS ? this.max : null;
    this.max = { value, at: now };
    if (value < FULL_HEALTH) {
      this.fullSince = null;
      this.wasLow = true;
      if (before && before.value - value > 0.5 && now - this.reportedAt > REPORT_WAIT_MS) this.fall = { from: before.value, to: value, at: now };
      return false;
    }
    this.fall = null;
    // a silence between two readings is not time the game said "full"
    if (this.fullSince === null || !before) this.fullSince = now;
    if (!this.wasLow || now - this.fullSince < TREATED_MS) return false;
    const had = Object.keys(this.injuries).length > 0;
    this.clear();
    return had;
  }

  /** Is there a fresh reading that says injured? */
  get hurt(): boolean {
    return !!this.max && this.max.value < FULL_HEALTH && this.now() - this.max.at < HEALTH_FRESH_MS;
  }

  /**
   * Does the reading speak for this log line? Only one written about now: the log is also read from its start, and
   * what a bed or a new body did an hour ago is not undone by an injury somebody has now.
   */
  private witnessed(line: string): boolean {
    return this.hurt && this.now() - Date.parse(line.slice(1, line.indexOf('>'))) < HEALTH_FRESH_MS;
  }

  /** What to show: all of it while the game says injured, else the reports still young enough. */
  current(): Injuries {
    return this.hurt ? { ...this.injuries } : currentInjuries(this.injuries, this.now());
  }

  /** Once per fall of the maximum that no report came for: what to note in the app's log, so that the gap is found. */
  unexplained(): string | null {
    const fall = this.fall;
    if (!fall || this.now() - fall.at < REPORT_WAIT_MS) return null;
    this.fall = null;
    return `Health maximum fell from ${fall.from.toFixed(1)} to ${fall.to.toFixed(1)} with no injury report read (${Object.keys(this.current()).length} known)`;
  }

  line(line: string): void {
    let m: RegExpExecArray | null;
    if (line.includes('<SHUDEvent_OnNotification>')) {
      m = NOTICE.exec(line);
      if (m) this.report(PARTS[m[2]], Number(m[3]) as InjuryTier, m[1]);
      // The bed's hint says to treat injuries there; whether that was done may never be written. It also comes on
      // lying down without treatment: the maximum health tells.
      else if (BED_HINT.test(line) && !this.witnessed(line)) this.clear();
    } else if (line.includes('<UpdateNotificationItem>')) {
      m = SHOWN.exec(line);
      if (m) this.report(PARTS[m[2]], Number(m[3]) as InjuryTier, m[1], true);
    } else if (line.includes('<AttachmentReceived>')) {
      if (SPAWNED.test(line) && !this.witnessed(line)) this.clear();
      if ((m = OWN_ITEM.exec(line))) this.handle = m[1];
    } else if (line.includes('<MED BED HEAL>')) {
      m = BED_TREATED.exec(line);
      if (!m || m[1] !== this.handle) return;
      for (const [name, part] of Object.entries(TREATED)) if (line.includes(` ${name}: true`)) delete this.injuries[part];
    } else if (line.includes('[ActorState] Dead')) {
      m = DIED.exec(line);
      if (m && m[1] === this.handle) this.clear();
    } else if ((m = GAME_MODE.exec(line))) {
      if (m[1] !== this.mode) this.clear();
      this.mode = m[1];
    } else if (NEW_SESSION.test(line)) {
      this.reset();
    } else if ((m = LOGIN.exec(line))) {
      if (this.character && m[1] !== this.character) this.clear();
      this.character = m[1];
      this.handle = m[2];
    }
  }

  /** The worst report of a part stands until it is treated or runs out. `again` = the same report shown once more. */
  private report(part: BodyPart, tier: InjuryTier, at: string, again = false): void {
    const had = this.injuries[part];
    const witnessed = this.hurt && this.now() - Date.parse(at) < HEALTH_FRESH_MS;
    const stands = had && (witnessed || Date.parse(at) - Date.parse(had.at) < INJURY_KEPT_MS);
    if (stands && (had.tier < tier || (again && had.tier === tier))) return;
    this.reportedAt = this.now();
    this.fall = null;
    this.fullSince = null;
    this.injuries[part] = { tier, at };
  }
}

/** The reports still young enough to show. The page shows their age ("12 min ago") from `at`. */
export function currentInjuries(all: Injuries, now: number): Injuries {
  return Object.fromEntries(Object.entries(all).filter(([, i]) => now - Date.parse(i.at) < INJURY_KEPT_MS));
}
