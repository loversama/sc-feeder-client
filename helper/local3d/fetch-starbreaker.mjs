// Gets StarBreaker (MIT, see LICENSE-StarBreaker) at the pinned commit into vendor/ and applies our patch.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'https://github.com/diogotr7/StarBreaker';
const REV = '1ce32d1bd82a8554d0be09bcab1aa2aa021839c6';
const here = import.meta.dirname;
const dir = path.join(here, 'vendor', 'StarBreaker');
const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'inherit' });

if (!fs.existsSync(path.join(dir, '.git'))) {
  fs.mkdirSync(dir, { recursive: true });
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('remote', 'add', 'origin', process.env.STARBREAKER_REPO || REPO);
  git('fetch', '-q', '--depth', '1', 'origin', REV);
  git('checkout', '-q', 'FETCH_HEAD');
  git('apply', path.join(here, 'patches', 'starbreaker.patch'));
}
console.log(`StarBreaker ${REV.slice(0, 7)} ready in ${dir}`);
