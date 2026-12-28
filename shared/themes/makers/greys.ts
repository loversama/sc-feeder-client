import type { Theme } from '../types';

/** Grey's Market: built from what was left over. Plates that don't match, lapped and riveted, weld seams, titles on torn tape. */
export const GREYS: Theme = {
  id: 'greys',
  name: "Grey's Market",
  color: {
    bg: '#0f0e0c', panel: '#24221e', raise: '#2c2924',
    strong: '#f6f0e2', text: '#e3dccb', dim: '#bfb7a4', faint: '#a59d8b', title: '#f6f0e2',
    line: '#7b7362', lineSoft: '#413d34', track: '#3a362e',
    acc: '#cfc3a4', accHi: '#e2d8bd', acc2: '#8fb0a0', onAcc: '#1b1812',
    data: '#a9c6b4', shield: '#a9c6b4', heart: '#a9c6b4', heartHi: '#d5e6da', alarm: '#ff5a52', alarmInk: '#ffa8a2', onAlarm: '#1e0302',
  },
  figure: '#a5a27f', // khaki
  frame: { shape: 'notch', corners: [false, false, true, true], size: 12, line: 'single' },
  title: { style: 'plate', mark: 'none', pattern: 'dashes', wrap: 'none' },
  keys: { style: 'filled', selected: 'fill' },
  bars: 'blocks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'plain', ornament: 'none', shields: 'blocks', numbers: 'plain' },
  face: { title: 'rajdhani', value: 'rajdhani', text: 'inter', number: 'rajdhani' },
  ground: 'none',
  empty: 'plain',
};
