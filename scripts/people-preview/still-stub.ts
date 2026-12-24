/**
 * Stand-in for figure/still.ts in this preview: a figure that fills its picture from helmet to boots, so that its
 * place can be measured without any model. With ?models= the real one draws.
 */
import * as real from '../../src/telemetry/figure/still.ts';

const real3d = new URLSearchParams(location.search).has('models');
function silhouette(colour: string) {
  const c = Object.assign(document.createElement('canvas'), { width: 100, height: 220 });
  const g = c.getContext('2d')!;
  g.fillStyle = colour;
  g.fillRect(35, 0, 30, 34);
  g.fillRect(0, 40, 100, 80);
  g.fillRect(20, 120, 22, 100);
  g.fillRect(58, 120, 22, 100);
  return c.toDataURL('image/png');
}
export const withoutHeads = real.withoutHeads;
export const stillOf: typeof real.stillOf = (...a) => (real3d ? real.stillOf(...a) : Promise.resolve(silhouette('#8486d8')));
export const shapeOf: typeof real.shapeOf = (...a) => (real3d ? real.shapeOf(...a) : Promise.resolve(silhouette('#4b4966')));
export const useStill: typeof real.useStill = (wanted, from, drawn, draw = stillOf) => real.useStill(wanted, from, drawn, draw);
