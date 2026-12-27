import type { Theme } from '../../../shared/themes/types';

/** MISC: a well kept working machine. Champagne gold bands and values, mint for everything you can press or switch. */
export const MISC: Theme = {
  id: 'misc',
  name: 'MISC',
  color: {
    bg: '#0a0e12', panel: '#10161b', raise: '#1f2324',
    strong: '#fbe6bd', text: '#ece3d0', dim: '#c0b294', faint: '#a09478', title: '#fbe3b4',
    line: '#7d6a45', lineSoft: '#343330', track: '#2f2e2a',
    acc: '#6fe3b4', accHi: '#7eeabd', acc2: '#e6c88c', onAcc: '#04150e',
    data: '#f0d7a2', shield: '#f3dfb4', heart: '#6fe3b4', heartHi: '#c4f6e0', alarm: '#ff5653', alarmInk: '#ffa29c', onAlarm: '#1e0303',
  },
  frame: { shape: 'cut', corners: [true, false, true, false], size: 9, line: 'single' },
  title: { style: 'band', mark: 'chevron', pattern: 'none', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'framed',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'fine', ornament: 'none', shields: 'solid', numbers: 'plain' },
  face: { title: 'mplus-1p', value: 'mplus-1p', text: 'mplus-1p', number: 'mplus-1p' },
  ground: 'none',
  empty: 'brackets',
};
