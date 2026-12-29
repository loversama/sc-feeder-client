import type { Theme } from '../types';

/** Vanduul: a raider's blade. Wine-black ground, hollow-ground corners, torn title tabs with splinters, a ring with spikes, bone-white values. */
export const VANDUUL: Theme = {
  id: 'vanduul',
  name: 'Vanduul',
  color: {
    bg: '#070202', panel: '#130506', raise: '#200a0b',
    strong: '#fff8f4', text: '#f4e4e4', dim: '#d3a3a5', faint: '#b98487', title: '#fff4f0',
    line: '#8a272c', lineSoft: '#4a1518', track: '#3b1113',
    acc: '#eab3b6', accHi: '#f7d3d5', acc2: '#b2353b', onAcc: '#250406',
    data: '#efe3da', shield: '#efe3da', heart: '#f2c3c5', heartHi: '#fde6e7', alarm: '#ff4246', alarmInk: '#ffa29c', onAlarm: '#1c0102',
  },
  figure: '#a3868f', // dull wine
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
