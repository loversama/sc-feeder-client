/** How wide a line of the card's capitals is, measured, so that nothing is left out that would have fitted. */
let pen: CanvasRenderingContext2D | null | undefined;

export function textWidth(text: string, px: number, weight: number, spacing: number): number {
  pen ??= typeof document === 'undefined' ? null : (document.createElement?.('canvas')?.getContext('2d') ?? null);
  const upper = text.toUpperCase();
  if (!pen) return upper.length * px * (0.7 + spacing);
  pen.font = `${weight} ${px}px Inter, 'Segoe UI', system-ui, sans-serif`;
  return pen.measureText(upper).width + upper.length * px * spacing;
}
