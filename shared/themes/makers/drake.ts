import type { Theme } from '../types';

/** Drake: an old computer terminal. Copper lines, cream letters, `< TITLE >` between double lines, outlined blocks. */
export const DRAKE: Theme = {
  id: 'drake',
  name: 'Drake',
  color: {
    bg: '#100c08', panel: '#15100a', raise: '#261b0f',
    strong: '#ffe4b5', text: '#f7cf95', dim: '#d9a666', faint: '#c08a4c', title: '#ffd896',
    line: '#7d552a', lineSoft: '#4a331b', track: '#7d552a',
    acc: '#e09a45', accHi: '#f0b566', acc2: '#a8743a', onAcc: '#1a1006',
    data: '#ffcf8a', shield: '#ffe4b5', heart: '#ffe4b5', heartHi: '#fff1d6', alarm: '#ff5548', alarmInk: '#ffa29c', onAlarm: '#1d0402',
  },
  figure: '#b3936f', // copper
  frame: { shape: 'square', corners: [false, false, false, false], size: 0, line: 'double' },
  title: { style: 'centred', mark: 'none', pattern: 'double-line', wrap: 'angles' },
  keys: { style: 'outline', selected: 'fill-stars' },
  bars: 'outlined',
  lamps: 'cell',
  capitals: true,
  lowValues: 'boxed',
  graph: 'dots',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'degree', ornament: 'double', shields: 'blocks', numbers: 'underlined' },
  face: { title: 'term-label', value: 'term', text: 'term-text', number: 'term' },
  ground: 'scanlines',
  empty: 'dashes',
};
