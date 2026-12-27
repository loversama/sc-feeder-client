import type { Theme } from '../../../shared/themes/types';

/** Mirai: MISC's racing sister. Spring green, everything leans forward: slanted plates, arrows, speed lines, italic numbers. */
export const MIRAI: Theme = {
  id: 'mirai',
  name: 'Mirai',
  color: {
    bg: '#060d10', panel: '#0b161a', raise: '#122429',
    strong: '#fff0cd', text: '#ebe8d8', dim: '#b3c2b4', faint: '#8ea898', title: '#d8ffec',
    line: '#2f9c74', lineSoft: '#1d3a38', track: '#17302e',
    acc: '#58f2ae', accHi: '#7df6c1', acc2: '#e79ab4', onAcc: '#03150c',
    data: '#58f2ae', shield: '#58f2ae', heart: '#e79ab4', heartHi: '#f6cddb', alarm: '#ff5046', alarmInk: '#ffa29c', onAlarm: '#1e0302',
  },
  frame: { shape: 'cut', corners: [true, false, true, false], size: 10, line: 'single' },
  title: { style: 'plate', mark: 'none', pattern: 'arrow', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'slanted',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'fine', ornament: 'none', shields: 'solid', numbers: 'plain' },
  face: { title: 'kanit-italic', value: 'kanit-italic', text: 'inter', number: 'kanit-italic' },
  ground: 'none',
  empty: 'strokes',
};
