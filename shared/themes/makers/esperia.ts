import type { Theme } from '../types';

/** Esperia: an old alien war machine rebuilt. Oxblood ground, rust-red lines, a wide title on a dark red tab, eight-sided lamps. */
export const ESPERIA: Theme = {
  id: 'esperia',
  name: 'Esperia',
  color: {
    bg: '#0b0404', panel: '#1b0907', raise: '#28100c',
    strong: '#ffffff', text: '#fbeee6', dim: '#dcb3a0', faint: '#c08f7b', title: '#ffffff',
    line: '#96412b', lineSoft: '#54241a', track: '#48201a',
    acc: '#f5b48c', accHi: '#ffcfae', acc2: '#b34f33', onAcc: '#240a02',
    data: '#ffd9bd', shield: '#ffdcc2', heart: '#ffc7a6', heartHi: '#ffe6d6', alarm: '#ff4a4e', alarmInk: '#ffa29c', onAlarm: '#200203',
  },
  figure: '#c0ab8e', // bone
  frame: { shape: 'cut', corners: [true, false, true, false], size: 11, line: 'single' },
  title: { style: 'tab', mark: 'none', pattern: 'line', wrap: 'none' },
  keys: { style: 'outline', selected: 'bracket' },
  bars: 'blocks',
  lamps: 'eight',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'plain', ornament: 'none', shields: 'solid', numbers: 'plain' },
  face: { title: 'michroma', value: 'rajdhani', text: 'inter', number: 'rajdhani' },
  ground: 'scanlines',
  empty: 'brackets',
};
