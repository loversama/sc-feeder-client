import type { Theme } from '../../../shared/themes/types';

/** Consolidated Outland: a start-up's touch screen. Flat charcoal bands, electric turquoise that runs into lime, a white rim round the header. */
export const CO: Theme = {
  id: 'co',
  name: 'Consolidated Outland',
  color: {
    bg: '#07090b', panel: '#10161a', raise: '#1d272d',
    strong: '#ffffff', text: '#e8eef0', dim: '#afbfc6', faint: '#8fa1aa', title: '#ffffff',
    line: '#45565f', lineSoft: '#263137', track: '#263138',
    acc: '#27dff2', accHi: '#62e9f7', acc2: '#d3f75c', onAcc: '#021316',
    data: '#d3f75c', shield: '#27dff2', heart: '#d3f75c', heartHi: '#ebfbb0', alarm: '#ff5250', alarmInk: '#ffa29c', onAlarm: '#1e0303',
  },
  frame: { shape: 'round', corners: [true, true, true, true], size: 5, line: 'single' },
  title: { style: 'band', mark: 'triangle', pattern: 'none', wrap: 'none' },
  keys: { style: 'filled', selected: 'fill' },
  bars: 'smooth',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'none', shields: 'blocks', numbers: 'plain' },
  face: { title: 'oxanium', value: 'oxanium', text: 'inter', number: 'oxanium' },
  ground: 'none',
  empty: 'strokes',
};
