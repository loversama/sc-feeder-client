/** The jump under way, followed by the location tick and read by the app's own map. Stays on this PC. */
import { JumpWatch, type Arrival, type JumpLine, type JumpReading } from '../../../shared/location/jump-target';

const watch = new JumpWatch();
let line: { jump: JumpLine; at: number } | null = null;
/** Without a tick for this long there is no line. */
const STALE_MS = 5000;

/** One location tick. Returns where the player now is, once, when a jump ends as worked out. */
export function stepJump(reading: JumpReading): Arrival | null {
  const out = watch.step(reading);
  line = out.line ? { jump: out.line, at: reading.now } : null;
  return out.arrived;
}

export const jumpLine = (now: number): JumpLine | null => (line && now - line.at < STALE_MS ? line.jump : null);
