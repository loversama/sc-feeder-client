import type { LiveKit } from '../../electron/modules/kit-store';
import type { LastWorn } from '../../shared/telemetry/page-types';
import type { GearSet } from '../../shared/telemetry/gear-set';
import type { Local3dState, Local3dWait } from '../../shared/local3d';
import type { PersonFrame, TelemetryPageFrame, TelemetryPerson } from '../../shared/telemetry/page-types';

/** `window.voidlogTelemetry` (electron/preload.ts). */
export interface VoidlogTelemetryApi {
  get(): Promise<TelemetryPageFrame | null>;
  /** The player's own gear and reported injuries, from this PC's Game.log. `onKit` follows it; ask once with `kit` first. */
  kit(): Promise<LiveKit>;
  /** The gear as last seen, for your own page while the game is off. */
  lastWorn(): Promise<LastWorn | null>;
  onKit(cb: (kit: LiveKit) => void): () => void;
  /** The figure's models for these item classes (main fetches and keeps them), then one of their files. */
  /** `mine`: they are on your own figure (false: somebody else's, built after your own). */
  gear(classes: string[], body?: 'm' | 'f', mine?: boolean): Promise<GearSet>;
  /** Your male/female choice, kept with your account (null: never chose). */
  body?(): Promise<'m' | 'f' | null>;
  chooseBody?(body: 'm' | 'f'): Promise<void>;
  /** The choice the page kept by itself before the update. */
  oldBody?(body: 'm' | 'f'): Promise<void>;
  onBody?(cb: (body: 'm' | 'f' | null) => void): () => void;
  /** Development only: models built on this PC arrived (figure/built.ts). */
  onGearBuilt?(cb: (classes: string[]) => void): () => void;
  /** Development only as well: `cls.body` of what has no model yet and is going to get one (and a missing body). */
  onGearPending?(cb: (keys: string[]) => void): () => void;
  /** Why the builder waits, or null. */
  onGearWaiting?(cb: (why: Local3dWait | null) => void): () => void;
  gearFile(name: string, again?: boolean): Promise<Uint8Array | null>;
  figureColours(): Promise<'voidlog' | 'real'>;
  onFigureColours(cb: (colours: 'voidlog' | 'real') => void): () => void;
  wikiPaths(classes: string[]): Promise<Record<string, string>>;
  openWiki(page: string): Promise<boolean>;
  /** Your party, or an org's overlay layout, on the website inside the app. */
  sitePage(page: string): Promise<boolean>;
  ownParty(): Promise<import('../../shared/overlay/log-party').LogParty | null>;
  accountHandle(): Promise<string | null>;
  /** The signed-in account, to keep choices per account; null signed out or as guest. */
  accountId(): Promise<string | null>;
  notMe(name: string): Promise<boolean>;
  subscribe(visible: boolean): void;
  unsubscribe(): void;
  onFrame(cb: (f: TelemetryPageFrame) => void): () => void;
  open(person: TelemetryPerson | null): Promise<boolean>;
  takePending(): Promise<TelemetryPerson | null>;
  /** A possible ship service: yes / no / undo (null). Stays on this PC. */
  answerService?(id: string, answer: 'yes' | 'no' | null): Promise<boolean>;
  onShow(cb: (person: TelemetryPerson | null) => void): () => void;
  live(): Promise<boolean>;
  onLive(cb: (live: boolean) => void): () => void;
  people(): Promise<TelemetryPerson[]>;
  /** `resting`: nobody is looking for now; who the window shows stays remembered. */
  watch(person: TelemetryPerson | null, resting?: boolean): Promise<void>;
  onPerson(cb: (f: PersonFrame) => void): () => void;
  /** Body cams widget shown / hidden: stills are only fetched while shown. */
  cams?(visible: boolean): void;
  /** The body cam wall's requests and socket, through the main process. */
  wall?: import('../telemetry/cams/app-host').WallApi & { self(): Promise<import('../../shared/telemetry/bodycam-types').SelfCam | null> };
  onCams?(cb: (w: import('../../shared/telemetry/bodycam-types').CamWall) => void): () => void;
  onCamLive?(cb: (l: import('../../shared/telemetry/bodycam-types').CamLive | null) => void): () => void;
  camWatch?(userId: string): Promise<void>;
  camUnwatch?(): Promise<void>;
  /** Org / Party view on screen (null = neither); `tag` = the org picked, '' = the main one. */
  lastShipLive?(on: boolean): void;
  onLastShipLive?(cb: (s: import('../../shared/telemetry/last-ship').LiveShip | null) => void): () => void;
  crew?(on: boolean): void;
  onCrew?(cb: (c: import('../../shared/telemetry/crew').CrewMate[]) => void): () => void;
  roster?(kind: import('../../shared/telemetry/roster-types').RosterKind | null, tag: string): void;
  onRoster?(cb: (r: import('../../shared/telemetry/roster-types').Roster) => void): () => void;
  /** Another separate window, opening on the tab and person shown here. */
  popout(tab?: string, person?: TelemetryPerson | null): Promise<boolean>;
  popoutState(): Promise<{ open: boolean; onTop: boolean }>;
  setOnTop(on: boolean): Promise<boolean>;
  onPopoutChanged(cb: (open: boolean) => void): () => void;
}

/** 3D from the player's own game files, for the app's own pages (electron/preload.ts). */
export type VoidlogLocal3d = {
  state(): Promise<Local3dState | null>;
  onState(cb: (state: Local3dState) => void): () => void;
  /** Opens the one question. */
  ask(): Promise<void>;
  setOn(on: boolean): Promise<void>;
  pause(paused: boolean): Promise<void>;
  retry(): Promise<void>;
  remove(): Promise<void>;
  chooseFolder(): Promise<{ ok: boolean } | null>;
  picture(cls: string): Promise<Uint8Array | null>;
  yes(): Promise<void>;
  close(): void;
  link(which: 'tos' | 'eula'): void;
};
