import type { Theme } from '../../../shared/themes/types';

/** Crusader: an airliner's cockpit at night. Slate blue, rounded, silver title plates, a line that ends in a small light. */
export const CRUSADER: Theme = {
  id: 'crusader',
  name: 'Crusader',
  color: {
    bg: '#0a161f', panel: '#122330', raise: '#192d3b',
    strong: '#ffffff', text: '#e2edf3', dim: '#a9c3d2', faint: '#89a9bb', title: '#e6eff4',
    line: '#41677f', lineSoft: '#274354', track: '#233f50',
    acc: '#7fd0f6', accHi: '#a9e1fb', acc2: '#c3d0d9', onAcc: '#06151f',
    data: '#7fd0f6', shield: '#7fd0f6', heart: '#7fd0f6', heartHi: '#c9ecfc', alarm: '#ff5b57', alarmInk: '#ffa29c', onAlarm: '#1e0304',
  },
  frame: { shape: 'round', corners: [true, true, true, true], size: 8, line: 'single' },
  title: { style: 'plate', mark: 'none', pattern: 'line-dot', wrap: 'none' },
  keys: { style: 'slanted', selected: 'fill' },
  bars: 'slanted',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'double', turning: true, ticks: 'fine', ornament: 'none', shields: 'arcs', numbers: 'plain' },
  face: { title: 'exo-2', value: 'exo-2', text: 'inter', number: 'exo-2' },
  ground: 'none',
  empty: 'strokes',
};
