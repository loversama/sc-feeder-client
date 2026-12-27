import type { Theme } from '../../../shared/themes/types';

/** Aegis: a targeting screen. Cold teal, bright brackets on the corners of everything, fine tick bars, crosshairs. */
export const AEGIS: Theme = {
  id: 'aegis',
  name: 'Aegis',
  color: {
    bg: '#030b0e', panel: '#07151a', raise: '#11272c',
    strong: '#f1fffd', text: '#d9ebea', dim: '#a0c2c1', faint: '#7ba3a2', title: '#f1fffd',
    line: '#2f686a', lineSoft: '#1b393d', track: '#17333a',
    acc: '#62dfdc', accHi: '#93ebe8', acc2: '#62dfdc', onAcc: '#021314',
    data: '#62dfdc', shield: '#62dfdc', heart: '#62dfdc', heartHi: '#b4f3f0', alarm: '#ff5252', alarmInk: '#ffa29c', onAlarm: '#1d0203',
  },
  frame: { shape: 'brackets', corners: [true, true, true, false], size: 10, line: 'single' },
  title: { style: 'band', mark: 'diamond', pattern: 'none', wrap: 'none' },
  keys: { style: 'bracket', selected: 'outline' },
  bars: 'ticks',
  lamps: 'bracket',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'none', shields: 'bracket', numbers: 'underlined' },
  face: { title: 'titillium', value: 'titillium', text: 'inter', number: 'titillium' },
  ground: 'grid',
  empty: 'brackets',
};
