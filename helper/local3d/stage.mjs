// Puts what the app's installer takes into dist/: the built helper, StarBreaker's licence, and the licence texts of
// every Rust package built into it. Run after `cargo build --release`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const dist = path.join(here, 'dist');
const program = process.platform === 'win32' ? 'voidlog-local3d.exe' : 'voidlog-local3d';
const built = path.join(process.env.CARGO_TARGET_DIR ?? path.join(here, 'target'), 'release', program);

const cargo = (...args) => execFileSync('cargo', args, { cwd: here, encoding: 'utf8', maxBuffer: 64e6 });
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (\S+)/m)[1];
const metadata = JSON.parse(cargo('metadata', '--format-version', '1', '--locked', '--filter-platform', host));

// only what goes into the program: no build scripts' or tests' packages
const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
const inside = new Set([metadata.resolve.root]);
for (const id of inside) {
  for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) inside.add(dep.pkg);
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;
const texts = metadata.packages
  .filter((p) => inside.has(p.id) && p.id !== metadata.resolve.root)
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  .map((p) => {
    const folder = path.dirname(p.manifest_path);
    const files = fs.readdirSync(folder).filter((f) => LICENCE_FILE.test(f) && fs.statSync(path.join(folder, f)).isFile());
    // StarBreaker's crates keep no copy of their licence each: it is beside this file as LICENSE-StarBreaker
    const licence = p.license ?? (p.name.startsWith('starbreaker-') ? 'MIT (LICENSE-StarBreaker)' : 'see the package');
    return [`## ${p.name} ${p.version}: ${licence}`, p.repository ?? '', ...files.sort().map((f) => fs.readFileSync(path.join(folder, f), 'utf8').trim())]
      .filter(Boolean)
      .join('\n\n');
  });

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(built, path.join(dist, program));
fs.chmodSync(path.join(dist, program), 0o755);
fs.copyFileSync(path.join(here, 'LICENSE-StarBreaker'), path.join(dist, 'LICENSE-StarBreaker'));
// the C++ library inside the meshopt package carries its own notice, which the package leaves out
const meshoptimizer = fs.readFileSync(path.join(here, 'LICENSE-meshoptimizer'), 'utf8').trim();
fs.writeFileSync(path.join(dist, 'THIRD-PARTY-NOTICES.txt'), `Software built into ${program}\n\n${[...texts, `## ${meshoptimizer}`].join('\n\n')}\n`);
console.log(`staged ${program} (${(fs.statSync(built).size / 1e6).toFixed(1)} MB) and notices for ${texts.length} packages in ${dist}`);
