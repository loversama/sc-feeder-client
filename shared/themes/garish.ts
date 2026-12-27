import type { Theme } from './types';

/**
 * Test theme: every colour loud and none of them violet. Whatever is still violet (or grey-black) on a
 * page in this theme is written into the code instead of read from a variable.
 */
export const GARISH_THEME: Theme = {
  id: 'test-garish',
  name: 'Test: garish',
  test: true,
  color: {
    bg: '#004d00',
    panel: '#00335c',
    raise: '#5c4a00',
    strong: '#ffff00',
    text: '#00ffff',
    dim: '#7fff00',
    faint: '#ffb6d9',
    title: '#ff00ff',
    line: '#00ff00',
    lineSoft: '#ff8800',
    track: '#8b0057',
    acc: '#00ff99',
    accHi: '#ccff00',
    acc2: '#ff00aa',
    onAcc: '#002200',
    data: '#ffd000',
    shield: '#00e5ff',
    heart: '#39ff14',
    heartHi: '#b3ff9e',
    alarm: '#ff0000',
    alarmInk: '#ffc2c2',
    onAlarm: '#ffffff',
  },
  frame: { shape: 'square', corners: [true, true, true, true], size: 0, line: 'double' },
  title: { style: 'band', mark: 'square', pattern: 'stripes', wrap: 'angles' },
  keys: { style: 'filled', selected: 'fill-stars' },
  bars: 'outlined',
  lamps: 'capsule',
  capitals: true,
  lowValues: 'boxed',
  graph: 'dots',
  ring: { shape: 'ellipse', line: 'double', turning: true, ticks: 'degree', ornament: 'double', shields: 'blocks', numbers: 'underlined' },
  face: { title: 'inter', value: 'inter', text: 'inter', number: 'inter' },
  ground: 'grid',
  empty: 'box',
};
