// The telemetry page while the game streams at the app's rate (5 a second): cost per second and per frame.
const path = require('node:path');
const { shot, open, measure, report, main } = require('./lib.cjs');
const PAGE = path.join(__dirname, 'out/telemetry/index.html');
main(async () => {
  for (const [view, extra] of [['pilot', {}], ['crew', {}], ['party', { n: '4' }], ['org', { n: '20' }]]) {
    for (const play of ['5', '']) {
      const p = await open(PAGE, { scene: 'flight', view, ...extra, ...(play ? { play } : {}) }, 1920, 1080);
      const r = await measure(p, 6);
      report(`telemetry ${view} ${play ? 'streaming' : 'still'}`, { ...r, msPerFrame: play ? +(r.msPerSecond.all / 5).toFixed(1) : undefined }, p.errors);
      if (play) await shot(p, `telemetry-${view}`);
      p.win.destroy();
    }
  }
});
