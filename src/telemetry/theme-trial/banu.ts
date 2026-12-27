import type { Theme } from '../../../shared/themes/types';

/** Banu: a trader's old ship. Honeycomb on deep green, copper lines, raised title tabs, a ring with eight knobs and pointed shield sides, lime for everything that runs. */
export const BANU: Theme = {
  id: 'banu',
  name: 'Banu',
  color: {
    bg: '#030d0c', panel: '#071816', raise: '#12241f',
    strong: '#fffaf0', text: '#f3ebdf', dim: '#d0b7a4', faint: '#ab9382', title: '#fff6ea',
    line: '#c05a30', lineSoft: '#2f4a42', track: '#26392f',
    acc: '#bfe86a', accHi: '#d5f294', acc2: '#ec8850', onAcc: '#122003',
    data: '#d5f294', shield: '#c9ec86', heart: '#ffc6a5', heartHi: '#ffe4d2', alarm: '#ff4848', alarmInk: '#ffa29c', onAlarm: '#1e0202',
  },
  frame: { shape: 'cut', corners: [true, true, true, true], size: 7, line: 'single' },
  title: { style: 'tab', mark: 'none', pattern: 'none', wrap: 'none' },
  keys: { style: 'filled', selected: 'outline' },
  bars: 'framed',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'plain', ornament: 'contour', shields: 'wedge', numbers: 'plain' },
  face: { title: 'k2d', value: 'k2d', text: 'inter', number: 'k2d' },
  ground: 'honeycomb',
  empty: 'box',
};
