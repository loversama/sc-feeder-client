import type { Theme } from '../types';

/** Argo: a tug's work light. No outlines at all: dark plates held by two heavy orange brackets, an orange line under every title. */
export const ARGO: Theme = {
  id: 'argo',
  name: 'Argo',
  color: {
    bg: '#0b0a07', panel: '#20211b', raise: '#292720',
    strong: '#ffffff', text: '#f0ebe1', dim: '#c9bca6', faint: '#a89a82', title: '#ffffff',
    line: '#7a4a1c', lineSoft: '#37302a', track: '#3a2a18',
    acc: '#ff951f', accHi: '#ffac52', acc2: '#ff7a14', onAcc: '#1a0c00',
    data: '#ffd6a6', shield: '#ffe6c8', heart: '#ffe6c8', heartHi: '#fff3e2', alarm: '#ff4f58', alarmInk: '#ffa29c', onAlarm: '#1e0205',
  },
  figure: '#b9a27e', // sand
  frame: { shape: 'brackets', corners: [true, false, true, false], size: 0, line: 'single' },
  title: { style: 'line', mark: 'none', pattern: 'none', wrap: 'none' },
  keys: { style: 'outline', selected: 'fill' },
  bars: 'blocks',
  lamps: 'cell',
  capitals: false,
  lowValues: 'boxed',
  graph: 'area',
  ring: { shape: 'circle', line: 'single', turning: true, ticks: 'fine', ornament: 'none', shields: 'solid', numbers: 'plain' },
  face: { title: 'archivo-narrow', value: 'archivo-narrow', text: 'inter', number: 'archivo-narrow' },
  ground: 'none',
  empty: 'brackets',
};
