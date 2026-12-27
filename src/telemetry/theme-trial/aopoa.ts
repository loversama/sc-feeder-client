import type { Theme } from '../../../shared/themes/types';

/** Aopoa: a calm alien ship. Glass in teal, gold fretwork on every corner, light letters, thick glass shield sides with gold seals between. */
export const AOPOA: Theme = {
  id: 'aopoa',
  name: 'Aopoa',
  color: {
    bg: '#071316', panel: '#0d2126', raise: '#152c31',
    strong: '#f6fffd', text: '#e0f1ee', dim: '#a3c9c5', faint: '#8ab0ad', title: '#f6fffd',
    line: '#3d7a7b', lineSoft: '#21474b', track: '#1c3b40',
    acc: '#86e3d3', accHi: '#aef2e6', acc2: '#cfa95e', onAcc: '#05211d',
    data: '#aef2e6', shield: '#86e3d3', heart: '#aef2e6', heartHi: '#e2fffa', alarm: '#ff5a55', alarmInk: '#ffa29c', onAlarm: '#200403',
  },
  frame: { shape: 'round', corners: [true, true, true, true], size: 5, line: 'single' },
  title: { style: 'line', mark: 'square', pattern: 'none', wrap: 'none' },
  keys: { style: 'outline', selected: 'outline' },
  bars: 'ticks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'plain', ornament: 'none', shields: 'cased-arcs', numbers: 'plain' },
  face: { title: 'sofia-sans', value: 'sofia-sans', text: 'inter', number: 'sofia-sans' },
  ground: 'none',
  empty: 'brackets',
};
