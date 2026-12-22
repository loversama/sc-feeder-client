/**
 * Which body parts the game last reported as injured, from Game.log. Pure and without imports.
 * Feed every line of the current session, from its first; `reader.injuries` is the result.
 *
 * A part that is absent means nothing is known about it, never that it is fine. The game does not always write a
 * line when an injury is treated (5.0 has none), so anything that may have healed it drops it, and an old report
 * runs out by itself (`currentInjuries`).
 */
export type BodyPart = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR';
/** The game's treatment tier: 1 is the worst, 3 the mildest. */
export type InjuryTier = 1 | 2 | 3;
export type Injuries = Partial<Record<BodyPart, { tier: InjuryTier; at: string }>>;

/** After this long a report no longer says how the player is now. */
export const INJURY_KEPT_MS = 60 * 60_000;

const PARTS: Record<string, BodyPart> = { Head: 'head', Torso: 'torso', 'Left arm': 'armL', 'Right arm': 'armR', 'Left leg': 'legL', 'Right leg': 'legR' };
/** The names in the med bed's own line (written up to 4.10). */
const TREATED: Record<string, BodyPart> = { head: 'head', torso: 'torso', leftArm: 'armL', rightArm: 'armR', leftLeg: 'legL', rightLeg: 'legR' };

const NOTICE = /^<([^>]+)> \[Notice\] <SHUDEvent_OnNotification> Added notification "(?:Minor|Moderate|Severe) Injury Detected - (Head|Torso|Left arm|Right arm|Left leg|Right leg) - Tier ([123]) /;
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

  /** Back to "nothing known": a new session, another channel. */
  reset(): void {
    this.handle = null;
    this.character = null;
    this.mode = null;
    this.clear();
  }

  /** The player died or respawned. */
  clear(): void {
    this.injuries = {};
  }

  line(line: string): void {
    let m: RegExpExecArray | null;
    if (line.includes('<SHUDEvent_OnNotification>')) {
      m = NOTICE.exec(line);
      if (m) this.report(PARTS[m[2]], Number(m[3]) as InjuryTier, m[1]);
      // The bed's hint says to treat injuries there; whether that was done may never be written.
      else if (BED_HINT.test(line)) this.clear();
    } else if (line.includes('<AttachmentReceived>')) {
      if (SPAWNED.test(line)) this.clear();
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

  /** The worst report of a part stands until it is treated or runs out. */
  private report(part: BodyPart, tier: InjuryTier, at: string): void {
    const had = this.injuries[part];
    if (had && had.tier < tier && Date.parse(at) - Date.parse(had.at) < INJURY_KEPT_MS) return;
    this.injuries[part] = { tier, at };
  }
}

/** The reports still young enough to show. The page shows their age ("12 min ago") from `at`. */
export function currentInjuries(all: Injuries, now: number): Injuries {
  return Object.fromEntries(Object.entries(all).filter(([, i]) => now - Date.parse(i.at) < INJURY_KEPT_MS));
}
