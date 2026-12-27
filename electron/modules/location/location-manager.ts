/** Wires the position to the app: clipboard (read only), game detection and telemetry. */
import { clipboard } from 'electron';
import { getTelemetrySettings } from '../config-manager';
import { isGameRunning, watchGame, unwatchGame } from '../game-state';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import type { LivePosition } from '../../../shared/location/carry';
import { LocationService } from './location-service';
import { motionOf } from './motion';

const streaming = () => getTelemetryService()?.status === 'streaming';

const service = new LocationService({
  readClipboard: () => clipboard.readText(),
  enabled: () => getTelemetrySettings().locationFromClipboard,
  gameRunning: isGameRunning,
  streaming,
  motion: (now) => {
    const s = getTelemetryService();
    if (!s) return null;
    const stage = s.local.snapshot(now).trip?.stage;
    return motionOf(s.state, now, stage === 'travelling');
  },
  system: (now) => {
    const id = getTelemetryService()?.local.snapshot(now).where?.path[0]?.id?.toLowerCase() ?? '';
    return ['stanton', 'pyro', 'nyx'].find((n) => id.includes(n)) ?? null;
  },
});

export function initLocation(): void {
  getTelemetryService()?.on('status', (status: string) => {
    if (status === 'streaming') watchGame('location');
    else unwatchGame('location');
  });
  service.start();
}

export function stopLocation(): void {
  service.stop();
  unwatchGame('location');
}

/** The player's own position now; null when there is nothing honest to say. */
export const getLivePosition = (): LivePosition | null => service.position();
