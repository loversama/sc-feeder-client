/** Keys for people, ships and events on a display: made with a secret of this run, so they say nothing and end with the app. */
import { createHmac, randomBytes } from 'node:crypto';
import type { KeyOf } from '../../../shared/display/clean';

export function sessionKeys(secret: Uint8Array = randomBytes(32)): KeyOf {
  const digest = (kind: string, id: string) => BigInt(`0x${createHmac('sha256', secret).update(`${kind} ${id}`).digest('hex').slice(0, 24)}`);
  return {
    person: (id) => `p${digest('person', id).toString(36).padStart(16, '0').slice(-16)}`,
    entity: (id) => (digest('entity', id) % 1_000_000_000_000n).toString().padStart(12, '1'),
  };
}
