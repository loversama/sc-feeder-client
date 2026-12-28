import type { Release } from './types';
import { AUTO_READY } from '../themes/choice';

const look = (id: string, name: string) => ({ id, name, picture: `theme-${id}.webp` });

export const V050: Release = {
  version: '0.5.0',
  themes: {
    on: true,
    title: 'Themes',
    text: AUTO_READY ? 'VOIDLOG wears the look of the ship you sit in. Pick another look, or Default, in Settings.' : 'Dress VOIDLOG like your favourite ship maker.',
    first: 'drake',
    // Default and Auto, then the makers by name. A maker is added when its look is finished.
    choices: [
      look('default', 'Default'),
      ...(AUTO_READY ? [look('auto', 'Auto by ship')] : []),
      look('aegis', 'Aegis'),
      look('anvil', 'Anvil'),
      look('aopoa', 'Aopoa'),
      look('argo', 'Argo'),
      look('banu', 'Banu'),
      look('co', 'Consolidated Outland'),
      look('crusader', 'Crusader'),
      look('drake', 'Drake'),
      look('esperia', 'Esperia'),
      look('gatac', 'Gatac'),
      look('greycat', 'Greycat'),
      look('greys', "Grey's Market"),
      look('kruger', 'Kruger'),
      look('mirai', 'Mirai'),
      look('misc', 'MISC'),
      look('origin', 'Origin'),
      look('rsi', 'RSI'),
      look('tumbril', 'Tumbril'),
      look('vanduul', 'Vanduul'),
    ],
  },
  topics: [
    { on: true, title: 'Landing display', text: 'Your ship from the side, its height, and the seconds to touchdown.', pictures: ['landing.webp'] },
    { on: true, title: 'Delamar and GrimHEX in 3D', text: 'Built on your PC from your own game files.', pictures: ['delamar.webp', 'grimhex.webp'] },
    { on: true, title: 'The compass stays up', text: 'In your ship and on foot, with your party and how far away they are.', pictures: ['compass.webp'], keep: 'top' },
    { on: true, title: 'Mission goals on the compass', text: "Up to three, on the planet or moon you're on. Only you see them.", pictures: ['goals.webp'], keep: 'top' },
    { on: true, title: 'Routes keep up with you', text: 'The next step comes as soon as your jump ends.', pictures: ['route.webp'], keep: 'top' },
    { on: true, title: 'Flat map', text: 'See a whole planet or moon at once. Switch between Globe and Flat.', pictures: ['flat.webp'] },
    { on: true, title: 'Your ship and where you died', text: 'Marked on your map for a day. Only you see them.', pictures: ['died.webp'] },
  ],
  also: [
    { on: true, text: 'Telemetry connects by itself the first time.' },
    { on: true, text: 'Your position keeps up by itself, also after a jump.' },
    { on: true, text: 'QV Breaker stations in 3D, also from your own game files.' },
    { on: true, text: 'Sign in with Discord.' },
    { on: true, text: 'Your own map markers on the compass.' },
    { on: true, text: 'Smoother changes between tabs.' },
  ],
};
