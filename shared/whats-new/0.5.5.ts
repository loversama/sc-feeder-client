import type { Release } from './types';

export const V055: Release = {
  version: '0.5.5',
  topics: [
    { on: true, title: 'A steadier live position', text: 'Your position on the map stays live, in space, at stations and on foot.', pictures: [] },
    { on: true, title: 'The map follows your flight more closely', text: 'Also when you brake, turn, climb or dive.', pictures: [] },
    { on: true, title: 'A compass for open space', text: 'Away from planets, its numbers count from the sun.', more: 'Planets, moons and jump gates show on it by themselves, with their distance.', pictures: [] },
    { on: true, title: 'Your people and markers on the compass', text: 'Party, org members who share their position, your route and markers, with the distance.', more: 'Choose what it shows in Settings, under Telemetry & Overlay.', pictures: [] },
  ],
  also: [{ on: true, text: 'The compass scale now matches the number in the middle.' }],
};
