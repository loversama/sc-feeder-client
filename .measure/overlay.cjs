// The party overlay with 1 and 5 people: pushed 4 times a second, then nothing new (what animations alone cost), then off.
const path = require('node:path');
const { shot, open, measure, report, sleep, main } = require('./lib.cjs');
main(async () => {
  for (const people of [1, 5]) {
    const p = await open(path.join(__dirname, 'out/overlay/index.html'), {}, 340, 900);
    for (const [what, code] of [['pushed 4/s', `__run(${people})`], ['nothing new', `__run(${people}, 0)`], ['pushed, effects off', `__run(${people}, 4, 'off')`], ['switched off', '__off()']]) {
      await p.js(code);
      await sleep(1500);
      report(`overlay ${people} ${what}`, { ...(await measure(p, 7)), animations: await p.js('document.getAnimations().length'), heightReports: await p.js('__heights') }, p.errors);
    }
    await p.js(`__run(${people}, 0)`);
    await sleep(500);
    await shot(p, `overlay-${people}`);
    p.win.destroy();
  }
});
