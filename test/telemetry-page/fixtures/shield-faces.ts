/**
 * Shield faces and hull as 5.0 telemetry sends them (schema 5.0.202.205), with MADE-UP values.
 *
 * Shape checked against the Dec 2026 recordings (paths only):
 *  - `vehicle.state.shields = { level, faces }`; faces are plain 0..1 numbers, never objects (no name, no index field).
 *  - Bubble ships send exactly one face (`faces[0]`); quadrant ships send four (`faces[0]` .. `faces[3]`).
 *    faces.length is the face count.
 *  - Hull is one overall ratio, `vehicle.state.health`; there is no per-part hull.
 *
 * ORDER OF THE FOUR FACES: NOT VERIFIED. In every recording so far the four faces were equal (no hits on a quadrant
 * ship), so which index is front / right / rear / left is unknown. The app assumes clockwise from the nose
 * (FACE_LABELS in shared/telemetry/live-model.ts). Whoever records a quadrant ship taking hits on one side: put the
 * real order in QUADRANT_ORDER_VERIFIED below and in FACE_LABELS, and the test will hold both to it.
 */
export const QUADRANT_ORDER_VERIFIED: string[] | null = null;

/** A bubble ship (one face), slightly down. Class name invented. */
export const bubbleShip = {
  vehicle: {
    state: {
      class_name: 'TEST_Bubble_Fighter',
      manufacturer: 'Test Maker',
      name: 'Test Bubble',
      health: 0.85,
      shields: { level: 0.6, faces: [0.6] },
    },
  },
};

/** A quadrant ship (four faces) at uneven levels, so each index can be told apart. Class name invented. */
export const quadrantShip = {
  vehicle: {
    state: {
      class_name: 'TEST_Quadrant_Frigate',
      manufacturer: 'Test Maker',
      name: 'Test Quadrant',
      health: 0.7,
      shields: { level: 0.55, faces: [0.9, 0.6, 0.3, 0.4] },
    },
  },
};

/** The flattened paths the recorder writes for these snapshots (values as flatten() prints them). */
export const bubblePaths: Array<[string, string]> = [
  ['vehicle.state.health', '0.85'],
  ['vehicle.state.shields.level', '0.60'],
  ['vehicle.state.shields.faces[0]', '0.60'],
];
export const quadrantPaths: Array<[string, string]> = [
  ['vehicle.state.health', '0.70'],
  ['vehicle.state.shields.level', '0.55'],
  ['vehicle.state.shields.faces[0]', '0.90'],
  ['vehicle.state.shields.faces[1]', '0.60'],
  ['vehicle.state.shields.faces[2]', '0.30'],
  ['vehicle.state.shields.faces[3]', '0.40'],
];
