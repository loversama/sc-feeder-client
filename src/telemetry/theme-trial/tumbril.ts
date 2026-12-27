import type { Theme } from '../../../shared/themes/types';

/** Tumbril: an off-road dashboard. A hot orange rim round the whole page, rust plates for titles and keys, cool blue instruments between. */
export const TUMBRIL: Theme = {
  id: 'tumbril',
  name: 'Tumbril',
  color: {
    bg: '#0c0805', panel: '#0f1a21', raise: '#192730',
    strong: '#ffffff', text: '#eaf0f2', dim: '#a9c0cb', faint: '#88a4b2', title: '#ffffff',
    line: '#46687a', lineSoft: '#263a45', track: '#223743',
    acc: '#74bfdd', accHi: '#9ad5ec', acc2: '#ff8a2e', onAcc: '#04131a',
    data: '#8acce6', shield: '#74bfdd', heart: '#f0c3a2', heartHi: '#fbe3d1', alarm: '#ff4b50', alarmInk: '#ffa29c', onAlarm: '#1e0203',
  },
  frame: { shape: 'cut', corners: [true, true, true, true], size: 6, line: 'single' },
  title: { style: 'band', mark: 'diamond', pattern: 'none', wrap: 'none' },
  keys: { style: 'filled', selected: 'fill' },
  bars: 'blocks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'plain', ornament: 'none', shields: 'solid', numbers: 'plain' },
  face: { title: 'rubik', value: 'rubik', text: 'inter', number: 'rubik' },
  ground: 'none',
  empty: 'strokes',
};
