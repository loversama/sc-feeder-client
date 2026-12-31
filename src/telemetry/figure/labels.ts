/** Where the injury labels of the figure stand: each side its own column, none on another, none past the edges. */
export const LABEL_GAP = 28;
const EDGE = 14;
/** Narrower than this, a label on each side at one height would meet: all go into one column at the left. */
const TWO_SIDES = 170;

/**
 * `x`, `y` = the hurt part in a box of `w` by `h`. Labels of one side keep LABEL_GAP apart; where a side has more
 * than fit, the worst stay (tier 1 first) and the last of them says how many are not named (`more`).
 */
export function placeLabels<T extends { x: number; y: number; tier: number }>(parts: T[], w: number, h: number): (T & { left: boolean; top: number; more: number })[] {
  const room = Math.max(1, Math.floor((h - 2 * EDGE) / LABEL_GAP) + 1);
  return [true, false].flatMap((left) => {
    const side = parts.filter((p) => (w < TWO_SIDES || p.x < w / 2) === left);
    const kept = [...side].sort((a, b) => a.tier - b.tier || a.y - b.y).slice(0, room).sort((a, b) => a.y - b.y);
    const placed = kept.map((p, i) => ({ ...p, left, top: p.y, more: i === kept.length - 1 ? side.length - kept.length : 0 }));
    let next = EDGE;
    for (const l of placed) next = (l.top = Math.max(l.top, next)) + LABEL_GAP;
    let last = Math.max(EDGE, h - EDGE);
    for (const l of [...placed].reverse()) last = (l.top = Math.min(l.top, last)) - LABEL_GAP;
    return placed;
  });
}
