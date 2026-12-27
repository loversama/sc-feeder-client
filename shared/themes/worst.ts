import type { Theme } from './types';
import { DEFAULT_THEME } from './default';

/**
 * Test theme for sizes: the widest title letters and the most ornament a theme can ask for. The size
 * tests run it beside Default; what fits here fits in every theme.
 */
export const WORST_THEME: Theme = {
  id: 'test-worst',
  name: 'Test: worst case',
  test: true,
  color: { ...DEFAULT_THEME.color },
  frame: { shape: 'stepped', corners: [true, true, true, true], size: 14, line: 'double' },
  title: { style: 'centred', mark: 'chevron', pattern: 'double-line', wrap: 'stars' },
  keys: { style: 'capsule', selected: 'fill-stars' },
  bars: 'framed',
  lamps: 'capsule',
  capitals: true,
  lowValues: 'boxed',
  graph: 'dots',
  ring: { shape: 'ellipse', line: 'double', turning: true, ticks: 'degree', ornament: 'layers', shields: 'blocks', numbers: 'underlined' },
  face: { title: 'test-wide', value: 'inter', text: 'inter', number: 'inter' },
  ground: 'grid',
  empty: 'rays',
};
