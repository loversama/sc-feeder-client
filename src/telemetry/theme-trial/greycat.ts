import type { Theme } from '../../../shared/themes/types';

/** Greycat: a workshop drawing. No colour at all but light grey: every title on a raised tab, white corner marks, hatching, crosses. */
export const GREYCAT: Theme = {
  id: 'greycat',
  name: 'Greycat',
  color: {
    bg: '#08090b', panel: '#121418', raise: '#1f2329',
    strong: '#ffffff', text: '#e8eaee', dim: '#b8bdc6', faint: '#969ca7', title: '#ffffff',
    line: '#666d78', lineSoft: '#30343b', track: '#2a2e35',
    acc: '#d3d9e2', accHi: '#e4e8ee', acc2: '#8a929e', onAcc: '#0b0d10',
    data: '#dfe4eb', shield: '#dfe4eb', heart: '#dfe4eb', heartHi: '#ffffff', alarm: '#ff5049', alarmInk: '#ffa29c', onAlarm: '#1e0302',
  },
  frame: { shape: 'notch', corners: [true, false, false, false], size: 14, line: 'single' },
  title: { style: 'tab', mark: 'none', pattern: 'hatch', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'ticks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'none', shields: 'outline', numbers: 'plain' },
  face: { title: 'tomorrow', value: 'tomorrow', text: 'inter', number: 'tomorrow' },
  ground: 'none',
  empty: 'strokes',
};
