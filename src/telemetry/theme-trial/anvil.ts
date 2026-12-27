import type { Theme } from '../../../shared/themes/types';

/** Anvil: army equipment. One field green for everything, heavy square lines, solid title bands, blocks in boxes. */
export const ANVIL: Theme = {
  id: 'anvil',
  name: 'Anvil',
  color: {
    bg: '#040d08', panel: '#07150e', raise: '#12281e',
    strong: '#dcffe8', text: '#c4ecd2', dim: '#93c2a5', faint: '#79a88b', title: '#d2fbe0',
    line: '#5a9474', lineSoft: '#264a37', track: '#183126',
    acc: '#b0f3c9', accHi: '#bdf6d2', acc2: '#5a9474', onAcc: '#04130a',
    data: '#b0f3c9', shield: '#b0f3c9', heart: '#b0f3c9', heartHi: '#d2fbe0', alarm: '#ff4c43', alarmInk: '#ffa29c', onAlarm: '#1c0302',
  },
  frame: { shape: 'square', corners: [false, false, false, false], size: 0, line: 'single' },
  title: { style: 'band', mark: 'none', pattern: 'double-line', wrap: 'angles' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'framed',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'dots',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'degree', ornament: 'none', shields: 'blocks', numbers: 'plain' },
  face: { title: 'jetbrains-mono', value: 'jetbrains-mono', text: 'barlow-semi-condensed', number: 'jetbrains-mono' },
  ground: 'scanlines',
  empty: 'box',
};
