import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { userAgent } from '../../electron/modules/user-agent';

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []));

test('the User-Agent is the app, its version and the system, nothing else', () => {
  assert.equal(userAgent('1.2.3', 'win32'), 'VoidLogClient-1.2.3 (Windows)');
  assert.equal(userAgent('1.2.3', 'linux'), 'VoidLogClient-1.2.3 (Linux)');
  assert.equal(userAgent('1.2.3', 'darwin'), 'VoidLogClient-1.2.3 (macOS)');
  assert.ok(!userAgent('1.2.3', process.platform).includes(os.hostname()));
});

test('every request takes its User-Agent from there or says a fixed text', () => {
  const found: string[] = [];
  for (const file of sources('electron'))
    for (const [, value] of fs.readFileSync(file, 'utf8').matchAll(/['"]user-agent['"]\s*:\s*('[^'\n]*'|[^,}\n]+)/gi)) found.push(value.trim());
  assert.ok(found.length > 5);
  for (const value of found) assert.match(value, /^(getDetailedUserAgent\(\)|'[^'$]*')$/);
  // and no connection puts anything of ours into its address
  for (const file of sources('electron')) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\bquery:\s*(this\.|\(|\{)/, file);
});

test('no address of ours carries the sign-in token, and a second start is not written to the log', () => {
  for (const file of sources('electron')) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /client-init|[?&]token=/, file);
  assert.doesNotMatch(fs.readFileSync('electron/app-main.ts', 'utf8'), /commandLine/);
});
