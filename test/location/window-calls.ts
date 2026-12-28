/**
 * The real Windows calls on a stand-in window of our own (a small form made by PowerShell; never the game, and
 * nothing named like it). Windows only, by hand: npm run test:window-calls.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { windowCalls } from '../../electron/modules/location/game-window-calls';

const FORM = `
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object Windows.Forms.Form
$f.Text = 'VOIDLOG window stand-in'
$f.StartPosition = 'Manual'
$f.SetBounds(120, 140, 640, 400)
$f.Show()
[Windows.Forms.Application]::DoEvents()
[Console]::Out.WriteLine($f.Handle.ToInt64())
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ($line -eq 'minimise') { $f.WindowState = 'Minimized' }
  if ($line -eq 'restore') { $f.WindowState = 'Normal' }
  if ($line -eq 'move') { $f.Left = 420 }
  if ($line -eq 'hide') { $f.Hide() }
  if ($line -eq 'show') { $f.Show() }
  if ($line -eq 'close') { $f.Close(); $f.Dispose() }
  [Windows.Forms.Application]::DoEvents()
  [Console]::Out.WriteLine('ok')
}
`;

async function main() {
  if (process.platform !== 'win32') return console.log('skipped: Windows only');
  const ask = windowCalls(createRequire(path.resolve('package.json'))('koffi'));
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`& {${FORM}}`, 'utf16le').toString('base64')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: ps.stdout })[Symbol.asyncIterator]();
  const said = async () => String((await lines.next()).value).trim();
  const tell = async (word: string) => (ps.stdin.write(`${word}\n`), await said());
  try {
    const hwnd = Number(await said());
    assert.ok(hwnd > 0, 'the stand-in opened');
    const first = ask(hwnd);
    assert.ok(first && !first.hidden, 'seen');
    console.log('stand-in picture', first.area);
    assert.ok(first.area.width > 300 && first.area.width <= 1280 && first.area.height > 150 && first.area.height <= 800);
    await tell('move');
    const moved = ask(hwnd);
    assert.ok(moved && !moved.hidden && moved.area.x > first.area.x, 'follows the window');
    await tell('minimise');
    assert.deepEqual(ask(hwnd), { hidden: true }, 'minimised');
    await tell('restore');
    assert.equal(ask(hwnd)?.hidden, false);
    await tell('hide');
    assert.deepEqual(ask(hwnd), { hidden: true }, 'not visible');
    await tell('show');
    await tell('close');
    assert.equal(ask(hwnd), null, 'gone');
    console.log('window calls: all as expected');
  } finally {
    ps.stdin.end();
    ps.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
