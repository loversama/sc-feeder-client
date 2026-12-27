import type { Theme } from '../../../shared/themes/types';

/** Vanduul: a raider's blade. Wine-black ground, hollow-ground corners, torn title tabs with splinters, a ring with spikes, bone-white values. */
export const VANDUUL: Theme = {
  id: 'vanduul',
  name: 'Vanduul',
  color: {
    bg: '#070204', panel: '#13050b', raise: '#200a13',
    strong: '#fff8f4', text: '#f4e4e4', dim: '#d3a3ae', faint: '#b98493', title: '#fff4f0',
    line: '#8a2743', lineSoft: '#4a1526', track: '#3b1120',
    acc: '#eab3bd', accHi: '#f7d3d8', acc2: '#b23558', onAcc: '#25040e',
    data: '#efe3da', shield: '#efe3da', heart: '#f2c3cb', heartHi: '#fde6ea', alarm: '#ff4246', alarmInk: '#ffa29c', onAlarm: '#1c0103',
  },
  frame: { shape: 'cut', corners: [true, false, true, false], size: 14, line: 'single' },
  title: { style: 'tab', mark: 'none', pattern: 'arrow', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'slanted',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'pointed', ornament: 'spikes', shields: 'solid', numbers: 'plain' },
  face: { title: 'goldman', value: 'gemunu-libre', text: 'inter', number: 'gemunu-libre' },
  ground: 'plates',
  empty: 'rays',
};
