/** Windows' own joystick reading (winmm), through koffi. Read only: nothing is sent to a device or to the game. */
import type { StickReading } from '../../../shared/location/sticks';

/** Asking for a device that is not there is slow: looked for only this often. */
const FIND_MS = 10_000;
const JOY_RETURNALL = 0xff;

export function loadSticks(koffi: any): () => StickReading[] {
  const winmm = koffi.load('winmm.dll');
  const INFO = koffi.struct('VL_JOYINFOEX', {
    dwSize: 'uint32_t', dwFlags: 'uint32_t', x: 'uint32_t', y: 'uint32_t', z: 'uint32_t', r: 'uint32_t', u: 'uint32_t', v: 'uint32_t',
    buttons: 'uint32_t', buttonNumber: 'uint32_t', pov: 'uint32_t', reserved1: 'uint32_t', reserved2: 'uint32_t',
  });
  const joyGetNumDevs = winmm.func('uint32_t __stdcall joyGetNumDevs()');
  const joyGetPosEx = winmm.func('uint32_t __stdcall joyGetPosEx(uint32_t id, _Inout_ VL_JOYINFOEX *info)');
  const read = (id: number): StickReading | null => {
    const i = { dwSize: koffi.sizeof(INFO), dwFlags: JOY_RETURNALL, x: 0, y: 0, z: 0, r: 0, u: 0, v: 0, buttons: 0, buttonNumber: 0, pov: 0xffff, reserved1: 0, reserved2: 0 };
    return joyGetPosEx(id, i) === 0 ? { id, axes: [i.x, i.y, i.z, i.r, i.u, i.v], buttons: i.buttons, pov: i.pov & 0xffff } : null;
  };
  const known = new Set<number>();
  // ids still to be asked about: one a look, since asking for a missing one takes a moment
  let unasked: number[] = [];
  let foundAt = -Infinity;
  return () => {
    const now = performance.now();
    if (!unasked.length && now - foundAt >= FIND_MS) {
      foundAt = now;
      unasked = Array.from({ length: Math.min(16, joyGetNumDevs()) }, (_, id) => id).filter((id) => !known.has(id));
    }
    const next = unasked.shift();
    if (next !== undefined && read(next)) known.add(next);
    return [...known].flatMap((id) => {
      const r = read(id);
      if (!r) known.delete(id);
      return r ?? [];
    });
  };
}
