// The baker on a thread of its own: baking is long synchronous work, and it has to end at once when the helper stops.
import { parentPort, workerData } from 'node:worker_threads';
import { createBaker } from './gear.mjs';

const baker = createBaker(workerData.work);
// everything it needs is loaded: the packaged app's smoke test waits for this
parentPort.postMessage({ ready: true });
parentPort.on('message', async ({ piece, textures }) => {
  try {
    parentPort.postMessage({ made: await baker.bake(piece, textures), manifest: baker.manifest });
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
});
