/** Words for a ship service: which kinds it was, and what changed. Never an amount. */
export type ServiceRose = Partial<Record<'hydrogen' | 'quantum' | 'hull' | 'decoy' | 'noise', { from: number; to: number }>>;

export function serviceKinds(rose: ServiceRose): string[] {
  return [...(rose.hull ? ['Repair'] : []), ...(rose.hydrogen || rose.quantum ? ['Refuel'] : []), ...(rose.decoy || rose.noise ? ['Restock'] : [])];
}

/** "Repair, refuel and restock" */
export function serviceTitle(rose: ServiceRose): string {
  const k = serviceKinds(rose).map((x, i) => (i ? x.toLowerCase() : x));
  return k.length > 1 ? `${k.slice(0, -1).join(', ')} and ${k[k.length - 1]}` : k[0] ?? '';
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
/** "Hull 72% to 100%, fuel 34% to 100%, 12 decoys" */
export function serviceChanges(rose: ServiceRose): string {
  const out: string[] = [];
  const span = (name: string, r?: { from: number; to: number }) => r && out.push(`${name} ${pct(r.from)} to ${pct(r.to)}`);
  const count = (one: string, r?: { from: number; to: number }) => r && out.push(`${r.to - r.from} ${one}${r.to - r.from === 1 ? '' : 's'}`);
  span('hull', rose.hull);
  span('fuel', rose.hydrogen);
  span('quantum fuel', rose.quantum);
  count('decoy', rose.decoy);
  count('noise round', rose.noise);
  const s = out.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
