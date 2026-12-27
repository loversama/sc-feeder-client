/** Rules of the Settings > Sharing grid: which columns there are and what one tick saves. */
export type ShareKind = 'telemetry' | 'location' | 'contracts' | 'status' | 'spending' | 'gear';
export type ShareSide = { orgs: string[]; party: boolean };

export const SHARE_COLUMNS: ReadonlyArray<{ id: ShareKind | 'bodycam'; label: string; hint?: string }> = [
  { id: 'telemetry', label: 'Live telemetry', hint: 'Health, ship and flight data' },
  { id: 'bodycam', label: 'Body-cam', hint: 'Pictures of your game window' },
  { id: 'location', label: 'Location and travel', hint: 'Where you are and your trips, on the star map' },
  { id: 'contracts', label: 'Contracts', hint: 'Objectives and rewards' },
  { id: 'status', label: 'Ships and health', hint: 'Deliveries, med beds, rescue calls' },
  { id: 'spending', label: 'Spending', hint: 'What you buy and where' },
  { id: 'gear', label: 'Gear and injuries' },
];

/** A server from before gear sharing sends none: no column for it. */
export const shareColumns = (sharing: { gear?: ShareSide } | null) => SHARE_COLUMNS.filter((c) => c.id !== 'gear' || !!sharing?.gear);

/** What a tick saves. A party box names no orgs: sending the list would end "every org, also ones joined later". */
export function sharePatch(kind: ShareKind, side: ShareSide, who: { party: true } | { org: string }, on: boolean) {
  if ('party' in who) return { [kind]: { party: on } };
  const rest = side.orgs.filter((t) => t !== who.org);
  return { [kind]: { orgs: on ? [...rest, who.org] : rest, party: side.party } };
}

/** Gear only goes along with live telemetry: without it for this audience its box is off. */
export function isShared(sharing: Partial<Record<ShareKind, ShareSide>>, kind: ShareKind, who: { party: true } | { org: string }): boolean {
  const has = (side?: ShareSide) => ('party' in who ? side?.party === true : !!side?.orgs.includes(who.org));
  return has(sharing[kind]) && (kind !== 'gear' || has(sharing.telemetry));
}

/** The whole save for one tick: ticking gear also ticks live telemetry, unticking live telemetry also unticks gear. */
export function tickPatch(sharing: Partial<Record<ShareKind, ShareSide>>, kind: ShareKind, who: { party: true } | { org: string }, on: boolean) {
  const patch = sharePatch(kind, sharing[kind]!, who, on);
  if (kind === 'gear' && on && sharing.telemetry && !('party' in who ? sharing.telemetry.party : sharing.telemetry.orgs.includes(who.org))) Object.assign(patch, sharePatch('telemetry', sharing.telemetry, who, true));
  if (kind === 'telemetry' && !on && isShared(sharing, 'gear', who)) Object.assign(patch, sharePatch('gear', sharing.gear!, who, false));
  return patch;
}

/** This PC's body-cam choices; null: not read (yet). */
export type CamChoice = { enabled: boolean; orgs: string[]; party?: boolean } | null;
/** A body-cam box: ticked or not, or null while unknown. Unknown is never drawn as "off", so it is never saved as one. */
export function camTick(cam: CamChoice, who: { party: true } | { org: string }): boolean | null {
  if (!cam) return null;
  return cam.enabled && ('party' in who ? cam.party === true : cam.orgs.includes(who.org));
}
