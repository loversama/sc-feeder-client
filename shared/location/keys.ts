/** The keys a player can give to the position and route functions: Windows key code, name. */
export const PICK_KEYS = [[0, 'None'], [0x74, 'F5'], [0x75, 'F6'], [0x76, 'F7'], [0x77, 'F8'], [0x78, 'F9'], [0x79, 'F10'], [0x2d, 'Insert'], [0x24, 'Home'], [0x23, 'End'], [0x21, 'Page Up'], [0x22, 'Page Down'], [0x13, 'Pause']] as const;
export const keyName = (vk: number): string => (vk ? (PICK_KEYS.find(([k]) => k === vk)?.[1] ?? '') : '');
