// Every settings category left open: what it asks the main process for, and what that costs.
const path = require('node:path');
const { shot, open, measure, report, sleep, main } = require('./lib.cjs');
main(async () => {
  const p = await open(path.join(__dirname, 'out/overlay-preview/settings-window.html'), { bodycam: '1' }, 1100, 800);
  const ids = await p.js(`[...document.querySelectorAll('[data-test^="cat-"]')].map((e) => e.dataset.test)`);
  for (const id of ids) {
    await p.js(`document.querySelector('[data-test="${id}"]').click()`);
    await sleep(800);
    const from = await p.js('window.__calls.length');
    const r = await measure(p, 6);
    const calls = await p.js(`window.__calls.slice(${from}).reduce((a, c) => ((a[c.channel] = (a[c.channel] || 0) + 1), a), {})`);
    report(`settings ${id}`, { ...r, callsIn6s: calls }, p.errors);
    p.errors.clear();
    await shot(p, `settings-${id}`);
  }
});
