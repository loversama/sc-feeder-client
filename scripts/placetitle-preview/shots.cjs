// node shots.cjs stills|film <out dir>   (PW = path of playwright-core)
const { chromium } = require(process.env.PW || 'playwright-core'); const fs = require('fs'); const path = require('path'); const { spawn } = require('child_process');
const [mode, out, only] = process.argv.slice(2);
const P = {
  title: { name: 'New Babbage', body: 'microTech', system: 'Stanton', localTime: 'Dusk 18:42', kind: 'arrive', look: 'title' },
  caption: { name: 'New Babbage', body: 'microTech', system: 'Stanton', localTime: 'Dusk 18:42', kind: 'arrive', look: 'caption' },
  movie: { name: 'New Babbage', body: 'microTech', system: 'Stanton', localTime: 'Dusk 18:42', kind: 'arrive', look: 'movie' },
  jump: { name: 'Crusader', body: '', system: 'Stanton', kind: 'jump', look: 'jump' },
};
const long = { name: "Samson & Son's Salvage Center", body: 'Wala', system: 'Stanton' };
const THEMES = ['default', 'drake', 'origin', 'aegis']; const SCENE = { title: 'snow', caption: 'snow', jump: 'cockpit', movie: 'snow' };
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu', '--allow-file-access-from-files'] });
  const open = async (w, h) => { const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto('file://' + path.join(__dirname, 'index.html')); return p; };
  if (mode === 'stills') {
    const jobs = [];
    for (const [n, w, h, s, x] of [['snow', 1920, 1080, 'snow', {}], ['space', 1920, 1080, 'space', { localTime: undefined }], ['long', 1920, 1080, 'sky', { ...long, localTime: undefined }], ['cockpit', 2560, 1440, 'cockpit', {}], ['wide', 3440, 1440, 'snow', {}]]) for (const t of ['default', 'drake']) jobs.push([`movie-${n}-${t}`, w, h, { p: { ...P.movie, ...x }, theme: t, scene: s }, 3000]);
    for (const l of ['title', 'caption']) for (const s of ['sky', 'space']) for (const t of THEMES) jobs.push([`${s}-${l}-${t}`, 1920, 1080, { p: P[l], theme: t, scene: s }, 3000]);
    for (const t of THEMES) jobs.push([`snow-jump-${t}`, 1920, 1080, { p: { ...P.jump, name: 'microTech', body: '' }, theme: t, scene: 'snow' }, 3000]);
    for (const l of Object.keys(P)) for (const t of THEMES) jobs.push([`${l}-${t}`, 1920, 1080, { p: P[l], theme: t, scene: SCENE[l] }, 3000]);
    for (const l of Object.keys(P)) for (const t of ['default', 'drake']) jobs.push([`long-${l}-${t}`, 1920, 1080, { p: { ...P[l], ...long }, theme: t, scene: 'space', party: 7 }, 3000]);
    for (const l of Object.keys(P)) for (const s of ['1440', 'wide']) jobs.push([`${s}-${l}`, s === 'wide' ? 3440 : 2560, 1440, { p: P[l], theme: 'default', scene: l === 'jump' ? 'space' : 'cockpit' }, 3000]);
    for (const ms of [850, 1000, 1200, 1500]) jobs.push([`moment-jump-${ms}`, 1920, 1080, { p: P.jump, theme: 'default', scene: 'cockpit' }, ms]);
    for (const [n, w, h, o, ms] of jobs) { if (only && !n.includes(only)) continue; const p = await open(w, h); await p.evaluate((x) => window.setup(x), o); await p.evaluate((x) => window.at(x), ms); await p.screenshot({ path: `${out}/${n}.png` }); await p.close(); }
  } else {
    for (const l of Object.keys(P)) { if (only && l !== only) continue;
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '19', '-threads', '3', '-c:a', 'aac', '-movflags', '+faststart', `${out}/${l}.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
      const p = await open(1280, 720);
      for (const t of ['default', 'drake']) { await p.evaluate((x) => window.setup(x), { p: P[l], theme: t, scene: l === 'movie' && t === 'drake' ? 'space' : SCENE[l] }); const n = await p.evaluate(() => window.total); for (let ms = 0; ms < n; ms += 1000 / 30) { await p.evaluate((x) => window.at(x), ms); const f = await p.screenshot({ type: 'jpeg', quality: 93 }); if (!ff.stdin.write(f)) await new Promise((r) => ff.stdin.once('drain', r)); } }
      ff.stdin.end(); await new Promise((r) => ff.on('close', r)); await p.close(); }
  }
  await b.close();
})();
