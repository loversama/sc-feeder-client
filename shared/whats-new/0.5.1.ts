import type { Release } from './types';

export const V051: Release = {
  version: '0.5.1',
  topics: [
    { on: true, title: 'Place names on arrival', text: 'Its name appears on screen, as in a film. Four styles and an off switch in Settings.', pictures: [] },
    { on: true, title: 'Nearest places on the compass', text: 'The three nearest places on your planet or moon. Choose 1, 3, 5 or none.', pictures: [] },
    { on: true, title: 'Incoming missile', text: 'A flashing missile in a red ring shows on the party overlay.', pictures: [] },
    { on: true, title: 'Your colours', text: "The person drawn on your Pilot page takes your theme's colours.", pictures: [] },
  ],
  also: [
    { on: true, text: 'Your position is more accurate after a jump and while you climb or descend.' },
    { on: true, text: 'Compass directions and HDG show only where your heading is real.' },
    { on: true, text: 'Markers placed or shared with you appear on the compass at once.' },
    { on: true, text: 'Overlays stay on the game\'s screen, and switched off ones are gone completely.' },
    { on: true, text: 'Distances are measured like the game\'s own markers.' },
    { on: true, text: 'A calmer compass that stays up while the game\'s menu is open.' },
    { on: true, text: 'Spending updates by itself.' },
    { on: true, text: 'More places are recognised by name in the feed.' },
    { on: true, text: 'Automatic position types more carefully, and on foot only once your chat has answered.' },
  ],
};
