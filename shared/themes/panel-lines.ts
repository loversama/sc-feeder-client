/**
 * Kruger's long lines through the ship panel: they come out of the panel's left edge, run round the dial and back into
 * the edge, so that the dial and the figures sit in one shape. They belong to the panel and not to the dial, so they are
 * computed from where the dial and the figures really stand. Pure numbers and paths; PanelLines.vue measures and draws.
 */
export interface PanelBox {
  /** the panel, in px */
  w: number; h: number;
  /** the lower edge of the title row */
  head: number;
  /** the middle of the dial and the width of its picture (234 of its own units, see dials.ts) */
  dial: { x: number; y: number; size: number };
  /** the figures, if there are any */
  info: { left: number; top: number; bottom: number } | null;
}
export interface PanelLines { line: string; hatch: string; pitch: number }

/** The lines keep this far from the dial's middle, in its own units: clear of the compass letters at 107. */
const AROUND = 118;
const GAP = 8;
const f = (n: number) => Number(n.toFixed(1));

/** The themes with such lines. */
export const hasPanelLines = (theme: string) => theme === 'kruger';

export function panelLines({ w, h, head, dial, info }: PanelBox): PanelLines {
  const r = (dial.size / 234) * AROUND, { x: cx, y: cy } = dial;
  /** a point in radii from the dial's middle */
  const p = (x: number, y: number) => `${f(cx + x * r)} ${f(cy + y * r)}`;
  const round = (sweep: 0 | 1, x: number, y: number) => `A${f(r)} ${f(r)} 0 0 ${sweep} ${p(x, y)}`;

  // from the left edge up (s = -1) or down (s = 1) onto the circle
  const enter = (s: 1 | -1) => `M0 ${f(cy + s * 0.669 * r)}L${p(-1, s * 0.669)}C${p(-0.84, s * 0.669)} ${p(-0.72, s * 0.713)} ${p(-0.588, s * 0.809)}`;

  // over the figures into the right edge: as near under the title as the concept, but never on it
  const flat = Math.max(cy - 1.035 * r, head + Math.max(12, 0.1 * r)), up = cy - 0.775 * r;
  // steeper than in the concept where the figures begin high or near the dial
  const slope = Math.min(1.5, Math.max(0.76, info ? (up - info.top + GAP + 2) / Math.max(1, info.left - GAP - cx - 0.89 * r) : 0));
  const turn = flat + 0.05 * r, turnX = cx + 0.89 * r + (up - turn) / slope;
  const atFigures = info ? Math.max(flat, up - slope * Math.max(0, info.left - GAP - cx - 0.89 * r)) : 0;
  const downAt = info ? cy + 0.84 * r + Math.max(-0.03 * r, 1.18 * (info.left - cx - 1.005 * r)) : 0;
  const beside = !!info && w >= 360 && info.left > cx + 0.95 * r;
  const wide = beside && up - turn > 0.05 * r && turnX + 0.14 * r < w && info!.top - GAP > atFigures && info!.bottom + GAP < downAt;

  let line: string;
  if (wide) {
    line = `${enter(-1)}${round(1, 0.6115, -0.791)}C${p(0.67, -0.746)} ${p(0.69, -0.74)} ${p(0.754, -0.74)}S${p(0.845, -0.775 + 0.045 * slope)} ${p(0.89, -0.775)}`
      + `L${f(turnX)} ${f(turn)}C${f(turnX + 0.05 * r)} ${f(flat + 0.012 * r)} ${f(turnX + 0.08 * r)} ${f(flat)} ${f(turnX + 0.14 * r)} ${f(flat)}H${f(w)}`
      + `${enter(1)}${round(0, 0.6115, 0.791)}C${p(0.67, 0.746)} ${p(0.71, 0.722)} ${p(0.775, 0.722)}S${p(0.94, 0.763)} ${p(1.005, 0.84)}`
      + `L${f(cx + 1.005 * r + (h - cy - 0.84 * r) / 1.18)} ${f(h)}`;
  } else if (!beside) {
    // the figures stand under the dial: both lines run on to the right edge
    const leave = (s: 1 | -1) => `${round(s < 0 ? 1 : 0, 0.588, s * 0.809)}C${p(0.72, s * 0.713)} ${p(0.84, s * 0.669)} ${p(1, s * 0.669)}H${f(w)}`;
    line = `${enter(-1)}${leave(-1)}${enter(1)}${leave(1)}`;
  } else {
    // the figures beside the dial leave no room for the way back: the two flat ends close round its left side
    line = `M0 ${f(cy - 0.669 * r)}L${p(-0.86, -0.669)}Q${p(-0.75, -0.669)} ${p(-0.81, -0.586)}${round(0, -0.81, 0.586)}Q${p(-0.75, 0.669)} ${p(-0.86, 0.669)}L0 ${f(cy + 0.669 * r)}`;
  }
  if (wide || (!beside)) line += `M${p(-0.819, -0.574)}${round(0, -0.819, 0.574)}`;

  // two blocks of upright strokes between the edge and that arc, cut off along it
  const pitch = Math.max(4, 0.0216 * r), clear = 1.04;
  let hatch = '';
  for (let x = Math.max(5, 0.05 * r); x < cx - 0.85 * r; x += pitch) {
    const d = (cx - x) / r, from = Math.max(0.03, d < clear ? Math.sqrt(clear * clear - d * d) : 0);
    if (from < 0.56) for (const s of [-1, 1]) hatch += `M${f(x)} ${f(cy + s * from * r)}V${f(cy + s * 0.59 * r)}`;
  }
  return { line, hatch, pitch: f(pitch) };
}
