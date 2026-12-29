// node all.cjs <out dir>: every theme, big title and out of the jump, half over snow
const { chromium } = require(process.env.PW || 'playwright-core'); const path = require('path'); const out = process.argv[2];
(async () => { const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu', '--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } }); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto('file://' + path.join(__dirname, 'index.html'));
  for (const id of await p.evaluate(() => THEME_IDS)) for (const look of ['title', 'jump', 'caption']) {
    await p.evaluate((o) => window.setup(o), { p: { name: look === 'jump' ? "Samson & Son's Salvage Center" : 'New Babbage', body: look === 'jump' ? 'Wala' : 'microTech', system: 'Stanton', localTime: 'Dusk 18:42', kind: 'arrive', look }, theme: id, scene: look === 'jump' ? 'space' : 'snow', bare: true }); await p.evaluate(() => window.at(3000));
    await p.screenshot({ path: `${out}/all-${id}-${look}.png`, clip: look === 'caption' ? { x: 1180, y: 700, width: 740, height: 260 } : { x: 260, y: 210, width: 1400, height: 350 } }); }
  await b.close(); })();
