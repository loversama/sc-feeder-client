/**
 * Party rows and org rows are one look and one motion: the same script (scripts/overlay-preview/film.ts) is played
 * through both, side by side, and after every change the two lists must be the same markup with the same animations.
 *   npm run test:overlay-parity   (under xvfb-run where there is no screen)
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCENES = ['move', 'hits', 'foot', 'nav', 'move&compact=1'];

/** The rows of each column as drawn, and what moves on them. */
const LOOK = `(() => [...document.querySelectorAll('.col')].map((col) => {
  const lists = [...col.querySelectorAll('.list')];
  // the header's words differ, its height, baselines and where the rows start do not
  const top = col.getBoundingClientRect().y;
  const box = (e) => { const r = e.getBoundingClientRect(); return Math.round((r.y - top) * 100) / 100 + '+' + Math.round(r.height * 100) / 100; };
  return {
    head: [...col.querySelectorAll('.head, .head .label, .head .count'), ...lists].slice(0, 4).map(box).join(' '),
    html: lists.map((l) => l.innerHTML.replace(/<!--[^>]*-->/g, '').replace(/(sc-dial-[a-z-]+?)-v-?\\d+/g, '$1')).join(''),
    moving: lists.flatMap((l) => l.getAnimations({ subtree: true }).map((a) => (a.animationName || 'fx') + ':' + a.effect.target.className + ':' + a.effect.getTiming().duration)).sort(),
  };
}))()`;

/** The jump bar, the spool ring and the distance left glide on each box's own clock: compared to within 1 %; all else exactly. */
const GLIDE = /(scaleX\(|stroke-dasharray="|>)([\d.]+)(?=\)| 100"| [MG]? ?km)/g;
const steady = (html) => html.replace(GLIDE, '$1');
const glides = (html) => [...html.matchAll(GLIDE)].map((m) => Number(m[2]) * (m[1] === 'scaleX(' ? 100 : 1));
function same(a, b) {
  const [x, y] = [glides(a.html), glides(b.html)];
  return steady(a.html) === steady(b.html) && x.every((v, i) => Math.abs(v - y[i]) <= Math.max(0.5, v / 100)) && a.head === b.head && a.moving.join() === b.moving.join();
}

app.whenReady().then(async () => {
  let failed = 0;
  await Promise.all(SCENES.map(async (scene) => {
    const win = new BrowserWindow({ width: 720, height: 720, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
    await win.loadFile(path.join(__dirname, '.out', 'film.html'), { search: `as=both&scene=${scene}` });
    let looks = 0;
    let moved = 0;
    let differs = null;
    // the jump script: what the dials showed on the way
    const jump = { full: false, running: false, ring: false, arcs: false, way: false, late: 0, arrivedAt: 0 };
    for (let done = false; !done && !differs; ) {
      await sleep(100);
      // read twice: a look taken in the middle of a redraw is not a difference
      let [party, org] = await win.webContents.executeJavaScript(LOOK);
      if (!same(party, org)) {
        await sleep(60);
        [party, org] = await win.webContents.executeJavaScript(LOOK);
        if (!same(party, org)) differs = { party, org, at: await win.webContents.executeJavaScript(`document.getElementById('caption').textContent`) };
      }
      looks++;
      if (scene.startsWith('nav')) {
        const html = party.html;
        const caption = await win.webContents.executeJavaScript(`document.getElementById('caption').textContent`);
        jump.full ||= caption.startsWith('Lining up') && html.includes('spool full') && !html.includes('qtring');
        jump.running ||= /align[^"]* run/.test(html);
        jump.ring ||= html.includes('qtring');
        // Ava's ship keeps its old shield values through the jump: none of them may be drawn
        jump.arcs ||= await win.webContents.executeJavaScript(`[...document.querySelectorAll('.dial')].some((d) => d.querySelector('[data-fx="quantum"]:not(.qt-leave-active)') && d.querySelector('.dial-svg [stroke-width="5"]'))`);
        jump.way ||= html.includes('data-fx="way"');
        if (caption === 'Arrived') {
          jump.arrivedAt ||= Date.now();
          if (Date.now() - jump.arrivedAt > 800 && html.includes('qtring')) jump.late++;
        }
      }
      moved += party.moving.length ? 1 : 0;
      done = await win.webContents.executeJavaScript('!!window.done');
    }
    const wrong = !scene.startsWith('nav')
      ? []
      : [!jump.full && 'no full still ring while lining up', !jump.running && 'arrows not running in the jump', !jump.ring && 'no ring in the jump', jump.arcs && 'shield arcs in a jump', jump.way && 'the way is drawn on the dial', jump.late && 'the ring stays after arriving'].filter(Boolean);
    if (wrong.length) console.log(`FAIL ${scene}: ${wrong.join(', ')}`);
    const ok = !differs && !wrong.length && looks > 20 && moved > 0;
    if (!ok) failed++;
    console.log(`${ok ? 'ok' : 'FAIL'} ${scene}: ${looks} looks, something moving in ${moved}`);
    if (differs) {
      const [a, b] = [differs.party.html, differs.org.html].map(steady);
      let n = 0;
      while (n < a.length && a[n] === b[n]) n++;
      console.log(`  at "${differs.at}"\n  party header: ${differs.party.head}\\n  org header:   ${differs.org.head}\\n  party moving: ${differs.party.moving}\n  org moving:   ${differs.org.moving}\n  party: …${a.slice(n - 250, n + 250)}\n  org:   …${b.slice(n - 250, n + 250)}`);
    }
  }));
  app.exit(failed ? 1 : 0);
});
