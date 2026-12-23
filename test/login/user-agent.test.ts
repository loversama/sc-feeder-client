import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linkQuery, userAgent } from '../../electron/modules/user-agent';

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : []));

test('the User-Agent is the app, its version and the system, nothing else', () => {
  assert.equal(userAgent('1.2.3', 'win32'), 'VoidLogClient-1.2.3 (Windows)');
  assert.equal(userAgent('1.2.3', 'linux'), 'VoidLogClient-1.2.3 (Linux)');
  assert.equal(userAgent('1.2.3', 'darwin'), 'VoidLogClient-1.2.3 (macOS)');
  assert.ok(!userAgent('1.2.3', process.platform).includes(os.hostname()));
});

test('the address of the live connection has no PC name', () => {
  assert.deepEqual(linkQuery('00000000-0000-0000-0000-000000000000'), { clientId: '00000000-0000-0000-0000-000000000000' });
});

test('every request takes its User-Agent from there or says a fixed text', () => {
  const found: string[] = [];
  for (const file of sources('electron'))
    for (const [, value] of fs.readFileSync(file, 'utf8').matchAll(/['"]user-agent['"]\s*:\s*('[^'\n]*'|[^,}\n]+)/gi)) found.push(value.trim());
  assert.ok(found.length > 5);
  for (const value of found) assert.match(value, /^(getDetailedUserAgent\(\)|'[^'$]*')$/);
  // and the live connection takes its query from linkQuery
  assert.match(fs.readFileSync('electron/modules/server-connection.ts', 'utf8'), /query: \(\) => linkQuery\(/);
});

test('no address of ours carries the sign-in token, and a second start is not written to the log', () => {
  for (const file of sources('electron')) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /client-init|[?&]token=/, file);
  assert.doesNotMatch(fs.readFileSync('electron/app-main.ts', 'utf8'), /commandLine/);
});
