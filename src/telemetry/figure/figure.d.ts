import type { KitView } from '../../../shared/telemetry/kit';
import type { GearSet, GearBody, GearFile } from '../../../shared/telemetry/gear-set';
import type { Injuries } from '../../../shared/telemetry/injuries';

export type Zone = 'head' | 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';
export type Hurt = { zone: Zone; tier: 1 | 2 | 3 };
export type { Injuries };
export type Piece = { key: string; id: string; port?: string; loc?: string[]; lit?: boolean; tint?: string };
export type Pose = 'stand' | 'rifle' | 'pistol';
/** A colour per treatment tier; 1 is the worst. */
export const TIER: Record<1 | 2 | 3, string>;
export const YAW: number;
export function fromKit(kit: KitView): Map<string, { cls: string; hand?: boolean }>;
export function outfit(
  state: ReturnType<typeof fromKit>,
  set: GearSet,
  model: (cls: string) => string | false | undefined,
  grip?: boolean,
): { list: Piece[]; pose: Pose };
export function fromInjuries(injuries: Injuries | undefined): Hurt[];
export type Turntable = { frame(angle?: number): HTMLCanvasElement; done(): void };
export class Figure {
  constructor(canvas: HTMLCanvasElement, set: GearSet, opts: { read: (file: string, again?: boolean) => Promise<Uint8Array | null>; ratio?: number; live?: boolean });
  man: GearSet;
  yaw: number;
  injuries(list: Hurt[]): void;
  /** The theme on the page, read again: only colours change. */
  recolour(theme?: string): void;
  look(realColours: boolean): void;
  show(list: Piece[], body?: GearBody, pose?: Pose): Promise<void>;
  resize(width: number, height: number, wide?: number, aside?: number): void;
  draw(): void;
  render(): void;
  turntable(entry: GearFile, paint: string[] | undefined, width: number, height: number, worn?: { body: GearFile; yaw: number }): Promise<Turntable | null>;
  anchor(key: string, zone?: number): [number, number] | null;
  injuryPoint(zone: Zone): [number, number] | null | undefined;
  picture(width: number, height: number, wide?: number, type?: string, quality?: number): Promise<Blob | null>;
  trim(keep: number): void;
  dispose(): void;
}
