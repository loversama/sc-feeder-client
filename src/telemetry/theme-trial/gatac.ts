import type { Theme } from '../../../shared/themes/types';

/** Gatac: an angular alien ship. An eight-sided ring in layers, cut violet plates, circuit lines, slanted blocks, cyan values. */
export const GATAC: Theme = {
  id: 'gatac',
  name: 'Gatac',
  color: {
    bg: '#0a0612', panel: '#150c22', raise: '#22143a',
    strong: '#ffffff', text: '#f0e9fa', dim: '#c1afd9', faint: '#a18cc0', title: '#ffffff',
    line: '#6d4a9c', lineSoft: '#38255a', track: '#2f1f4b',
    acc: '#c583ff', accHi: '#d9b1ff', acc2: '#7fe0f5', onAcc: '#170528',
    data: '#8ee6f8', shield: '#c583ff', heart: '#e0a3ff', heartHi: '#f0d2ff', alarm: '#ff4d55', alarmInk: '#ffa29c', onAlarm: '#200205',
  },
  frame: { shape: 'cut', corners: [true, false, true, false], size: 9, line: 'single' },
  title: { style: 'tab', mark: 'none', pattern: 'circuit', wrap: 'none' },
  keys: { style: 'filled', selected: 'bracket' },
  bars: 'slanted',
  lamps: 'cell',
  capitals: true,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'plain', ornament: 'layers', shields: 'blocks', numbers: 'plain' },
  face: { title: 'bruno-ace', value: 'tektur', text: 'inter', number: 'tektur' },
  ground: 'plates',
  empty: 'strokes',
};
