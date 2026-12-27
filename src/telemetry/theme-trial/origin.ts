import type { Theme } from '../../../shared/themes/types';

/** Origin: ice-blue lines on black glass, round corners, a slanted right side, chevrons, one lime key. */
export const ORIGIN: Theme = {
  id: 'origin',
  name: 'Origin',
  color: {
    bg: '#03070a', panel: '#070e13', raise: '#13222f',
    strong: '#ffffff', text: '#e6eef8', dim: '#a9c4e6', faint: '#7f9fc6', title: '#ffffff',
    line: '#4a6a92', lineSoft: '#22354a', track: '#1b2b3d',
    acc: '#9cc4ff', accHi: '#b9d5ff', acc2: '#d2f22c', onAcc: '#04101d',
    data: '#a9ccff', shield: '#a9ccff', heart: '#a9ccff', heartHi: '#d6e6ff', alarm: '#ff4d57', alarmInk: '#ffa29c', onAlarm: '#1d0204',
  },
  frame: { shape: 'slanted', corners: [true, true, true, true], size: 8, line: 'double' },
  title: { style: 'line', mark: 'bar', pattern: 'stripes', wrap: 'none' },
  keys: { style: 'slanted', selected: 'fill' },
  bars: 'slanted',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'chevrons', shields: 'blocks', numbers: 'underlined' },
  face: { title: 'barlow-semi-condensed', value: 'barlow-semi-condensed', text: 'barlow-semi-condensed', number: 'barlow-condensed' },
  ground: 'none',
  empty: 'strokes',
};
