import type { Theme } from '../../../shared/themes/types';

/** Kruger: a fine instrument maker. Mint title plates outlined in ivory, a double-ringed dial, louvres, capsules. */
export const KRUGER: Theme = {
  id: 'kruger',
  name: 'Kruger',
  color: {
    bg: '#050909', panel: '#0a1112', raise: '#16211f',
    strong: '#fbf8ec', text: '#eae8db', dim: '#a9b8b0', faint: '#84958c', title: '#d9f7e6',
    line: '#3e514c', lineSoft: '#22302d', track: '#1d2b28',
    acc: '#45e0a0', accHi: '#6cebb6', acc2: '#efe3c4', onAcc: '#04150d',
    data: '#efe3c4', shield: '#45e0a0', heart: '#45e0a0', heartHi: '#a9f5d2', alarm: '#ff3d3d', alarmInk: '#ffa29c', onAlarm: '#1c0202',
  },
  frame: { shape: 'cut', corners: [true, false, true, false], size: 9, line: 'single' },
  title: { style: 'plate', mark: 'none', pattern: 'louvre', wrap: 'none' },
  keys: { style: 'capsule', selected: 'fill' },
  bars: 'framed',
  lamps: 'capsule',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'degree', ornament: 'contour', shields: 'cased-arcs', numbers: 'underlined' },
  face: { title: 'inter', value: 'inter', text: 'inter', number: 'inter' },
  ground: 'none',
  empty: 'box',
};
