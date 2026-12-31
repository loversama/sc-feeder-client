/**
 * Which body parts the game last reported as injured, from Game.log. Pure and without imports.
 * Feed every line of the current session, from its first; `reader.injuries` is the result.
 *
 * A part that is absent means nothing is known about it, never that it is fine. A treatment in the med bed writes a
 * line naming the parts (MED BED HEAL), but not every way of healing does, so an old report also runs out by itself
 * (`currentInjuries`), and a new body or a death drops all. The medical bed's notice clears nothing: the bed refills
 * health, the injuries stay until treated. They may be treated there though, so what was reported before a notice the
 * telemetry says nothing about runs out by age again.
 *
 * The game's own telemetry is the better witness where it is on: it lowers the maximum health while somebody is
 * injured. While a fresh reading says so, nothing runs out and a new body line clears nothing; once the maximum is
 * back to full for a few seconds, everything was treated.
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
/** The names in the med bed's own line. */
const TREATED: Record<string, BodyPart> = { head: 'head', torso: 'torso', leftArm: 'armL', rightArm: 'armR', leftLeg: 'legL', rightLeg: 'legR' };

const INJURY = '"(?:Minor|Moderate|Severe) Injury Detected - (Head|Torso|Left arm|Right arm|Left leg|Right leg) - Tier ([123]) ';
const NOTICE = new RegExp(`^<([^>]+)> \\[Notice\\] <SHUDEvent_OnNotification> Added notification ${INJURY}`);
/**
 * The same notice once more (UpdateNotificationItem: Next, StartFade, Remove; or repeated without a tag): a second
 * chance where the first line is missing. It never clears, and right after a clearing it brings nothing back.
 */
const AGAIN = /"(?:Minor|Moderate|Severe) Injury Detected - (Head|Torso|Left arm|Right arm|Left leg|Right leg) - Tier ([123])\b/;
const AGAIN_AFTER_CLEAR_MS = 30_000;
const BED_HINT = /^<[^>]+> \[Notice\] <SHUDEvent_OnNotification> Added notification "Medical Bed:/;
const STAMP = /^<(\d{4}-[^>]+)>/;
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
  private treatedAt = -Infinity;
  /** Reported before a bed's notice nobody can vouch for: the maximum health no longer keeps these from running out. */
  private readonly doubtful = new Set<BodyPart>();
  /** A change of the maximum that no line of the log explains yet. */
  private step: { from: number; to: number; at: number } | null = null;
  /** The time of the last line that had one, and of the last clearing, both as the log writes it. */
  private lineAt = 0;
  private clearedAt = -Infinity;

  constructor(private readonly now: () => number = Date.now) {}

  /** Back to "nothing known": a new session, another channel. */
  reset(): void {
    this.handle = null;
    this.character = null;
    this.mode = null;
    this.max = null;
    this.reportedAt = -Infinity;
    this.treatedAt = -Infinity;
    this.step = null;
    this.clear();
  }

  /** The player died or respawned. */
  clear(): void {
    this.clearedAt = this.lineAt;
    this.injuries = {};
    this.doubtful.clear();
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
      // lower: a report explains it; higher and still not full: the med bed's treatment line does
      const change = before ? value - before.value : 0;
      if (Math.abs(change) > 0.5 && now - (change < 0 ? this.reportedAt : this.treatedAt) > REPORT_WAIT_MS) this.step = { from: before!.value, to: value, at: now };
      return false;
    }
    this.step = null;
    // a silence between two readings is not time the game said "full"
    if (this.fullSince === null || !before) this.fullSince = now;
    if (!this.wasLow || now - this.fullSince < TREATED_MS) return false;
    const had = Object.keys(this.injuries).length > 0;
    this.lineAt = now;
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
    const young = currentInjuries(this.injuries, this.now());
    if (!this.hurt) return young;
    return Object.fromEntries(Object.entries(this.injuries).filter(([part]) => !this.doubtful.has(part as BodyPart) || part in young));
  }

  /** Once per change of the maximum that the log did not explain: what to note in the app's log, so the gap is found. */
  unexplained(): string | null {
    const step = this.step;
    if (!step || this.now() - step.at < REPORT_WAIT_MS) return null;
    this.step = null;
    const what = step.to < step.from ? `fell from ${step.from.toFixed(1)} to ${step.to.toFixed(1)} with no injury report read` : `rose from ${step.from.toFixed(1)} to ${step.to.toFixed(1)} without reaching full: which part was treated is not known, all kept`;
    return `Health maximum ${what} (${Object.keys(this.current()).length} known)`;
  }

  line(line: string): void {
    let m: RegExpExecArray | null;
    const stamp = STAMP.exec(line);
    if (stamp) this.lineAt = Date.parse(stamp[1]);
    if (line.includes('Injury Detected - ')) {
      if ((m = NOTICE.exec(line))) this.report(PARTS[m[2]], Number(m[3]) as InjuryTier, m[1]);
      // a line without a time stands where the last one did
      else if ((m = AGAIN.exec(line)) && this.lineAt - this.clearedAt >= AGAIN_AFTER_CLEAR_MS) this.report(PARTS[m[1]], Number(m[2]) as InjuryTier, stamp?.[1] ?? new Date(this.lineAt).toISOString(), true);
    } else if (BED_HINT.test(line)) {
      if (!this.witnessed(line)) for (const part of Object.keys(this.injuries)) this.doubtful.add(part as BodyPart);
    } else if (line.includes('<AttachmentReceived>')) {
      if (SPAWNED.test(line) && !this.witnessed(line)) this.clear();
      if ((m = OWN_ITEM.exec(line))) this.handle = m[1];
    } else if (line.includes('<MED BED HEAL>')) {
      m = BED_TREATED.exec(line);
      if (!m || m[1] !== this.handle) return;
      for (const [name, part] of Object.entries(TREATED)) if (line.includes(` ${name}: true`)) delete this.injuries[part];
      this.treatedAt = this.now();
      this.clearedAt = this.lineAt;
      if (this.step && this.step.to > this.step.from) this.step = null;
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
    const witnessed = this.hurt && !this.doubtful.has(part) && this.now() - Date.parse(at) < HEALTH_FRESH_MS;
    // a new report, not the old one shown again: the doubt is gone
    if (!again) this.doubtful.delete(part);
    const stands = had && (witnessed || Date.parse(at) - Date.parse(had.at) < INJURY_KEPT_MS);
    if (stands && (had.tier < tier || (again && had.tier === tier))) return;
    this.reportedAt = this.now();
    this.step = null;
    this.fullSince = null;
    this.injuries[part] = { tier, at };
  }
}

/** The reports still young enough to show. The page shows their age ("12 min ago") from `at`. */
export function currentInjuries(all: Injuries, now: number): Injuries {
  return Object.fromEntries(Object.entries(all).filter(([, i]) => now - Date.parse(i.at) < INJURY_KEPT_MS));
}
