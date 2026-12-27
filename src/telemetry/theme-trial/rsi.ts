import type { Theme } from '../../../shared/themes/types';

/** RSI: the flagship's instrument board. Violet line drawing, one long cut corner, rulers, a line with a dot under every title. */
export const RSI: Theme = {
  id: 'rsi',
  name: 'RSI',
  color: {
    bg: '#0a0815', panel: '#0f0c1f', raise: '#232040',
    strong: '#ffffff', text: '#e9e7fb', dim: '#b7b2ee', faint: '#9a94dc', title: '#ffffff',
    line: '#6660b8', lineSoft: '#302c5c', track: '#2a2650',
    acc: '#918af0', accHi: '#bbb5ff', acc2: '#7a74d0', onAcc: '#0a0718',
    data: '#dedbff', shield: '#a59fff', heart: '#a59fff', heartHi: '#dedbff', alarm: '#ff4655', alarmInk: '#ffa29c', onAlarm: '#1c0206',
  },
  frame: { shape: 'cut', corners: [false, true, false, false], size: 14, line: 'single' },
  title: { style: 'line', mark: 'none', pattern: 'none', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'ticks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'none', shields: 'outline', numbers: 'plain' },
  face: { title: 'chakra-petch', value: 'chakra-petch', text: 'chakra-petch', number: 'chakra-petch' },
  ground: 'none',
  empty: 'plain',
};
