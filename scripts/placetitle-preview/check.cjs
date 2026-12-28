// Real time: every look goes by itself after 3.8 s, and within a quarter of a second when an alarm cancels it; `done` comes exactly once.
const { chromium } = require(process.env.PW || 'playwright-core'); const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu', '--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); await p.goto('file://' + path.join(__dirname, 'index.html'));
  const out = await p.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const host = document.getElementById('host'); const res = [];
    for (const look of LOOKS) for (const kind of ['arrive', 'jump']) for (const calm of [false, true]) for (const alarm of [true, false]) {
      const t = { name: 'New Babbage', body: 'microTech', system: 'Stanton', kind, look: look.id }; let n = 0; let end = 0; const t0 = performance.now();
      const cancel = look.play(host, t, () => { n++; end = performance.now(); }, { theme: themeById('drake'), calm, keepRight: 0 });
      let from = t0; if (alarm) { await wait(700); from = performance.now(); cancel(); cancel(); }
      await wait(alarm ? 600 : 4300);
      res.push({ what: `${look.id} ${kind}${calm ? ' calm' : ''}${alarm ? ' alarm' : ''}`, ms: Math.round(end - from), ok: n === 1 && host.childElementCount === 0 && (alarm ? end - from < 260 : Math.abs(end - from - 3800) < 250) });
    }
    // a separator only between two parts that are there
    for (const look of LOOKS) for (const kind of ['arrive', 'jump']) for (const [body, system, localTime] of [['microTech', 'Stanton', 'Dusk 18:42'], ['', 'Stanton'], ['microTech', ''], ['', '', 'Dusk 18:42'], ['', ''], ['New Babbage', 'Stanton']]) {
      const cancel = look.play(host, { name: 'New Babbage', body, system, localTime, kind, look: look.id }, () => {}, { theme: themeById('drake'), calm: false, keepRight: 0 });
      const parts = [...host.querySelectorAll('.pt-where, .pt-time')].map((e) => e.textContent); const line = [body === 'New Babbage' ? '' : body, system].filter(Boolean).join(look.id === 'movie' ? ', ' : ' · ');
      res.push({ what: `${look.id} ${kind} words "${parts.join(' | ')}"`, ms: 0, ok: JSON.stringify(parts) === JSON.stringify([line, localTime].filter(Boolean)) && !!host.querySelector('.pt-sub') === parts.length > 0 }); cancel(); await wait(400);
    }
    return res;
  });
  for (const r of out) console.log(r.ok ? 'ok  ' : 'FAIL', r.what, r.ms, 'ms'); await b.close(); process.exit(out.every((r) => r.ok) ? 0 : 1);
})();
