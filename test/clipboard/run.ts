/**
 * The player's clipboard around a try, on real Windows clipboard formats. Runs in Electron on a build machine only:
 * it writes the clipboard of the computer it runs on. `npm run test:clipboard`
 */
import { app, clipboard, nativeImage } from 'electron';
import { execFileSync } from 'node:child_process';
import { clipboardEmpty, saveClipboard } from '../../electron/modules/location/clipboard-guard';
import { winKeys } from '../../electron/modules/location/win-keys';

/** PowerShell in a process of its own, as another program would copy. */
const ps = (script: string) =>
  execFileSync('powershell', ['-NoProfile', '-STA', '-Command', `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms, System.Drawing; ${script}`], { encoding: 'utf8' }).trim();

// opaque, as a screenshot is
const BITMAP = `$b = New-Object Drawing.Bitmap 320, 200; $r = New-Object Random 7; $g = [Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::FromArgb(255, 30, 60, 90)); $g.Dispose();
for ($x = 0; $x -lt 320; $x += 4) { for ($y = 0; $y -lt 200; $y += 4) { $b.SetPixel($x, $y, [Drawing.Color]::FromArgb(255, $r.Next(256), $r.Next(256), $r.Next(256))) } }`;

/** Size and pixels of the picture, as another program reads them. */
const PIXELS = `$i = [Windows.Forms.Clipboard]::GetImage(); if ($i -eq $null) { 'no picture' } else {
$c = New-Object Drawing.Bitmap $i.Width, $i.Height, ([Drawing.Imaging.PixelFormat]::Format24bppRgb); $g = [Drawing.Graphics]::FromImage($c); $g.DrawImageUnscaled($i, 0, 0); $g.Dispose();
$m = New-Object IO.MemoryStream; $c.Save($m, [Drawing.Imaging.ImageFormat]::Bmp); "$($i.Width)x$($i.Height) " + [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($m.ToArray())) }`;

let failed = 0;
const check = (ok: boolean, what: string, extra = '') => {
  console.log(`${ok ? 'ok' : 'not ok'} - ${what}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
};

async function main() {
  await app.whenReady();
  const win = winKeys();
  if (!win) throw new Error('the Windows calls did not load');
  const listed = () => `${win.clipboardFormatNames()?.join(', ')} | ${clipboard.availableFormats().join(', ')}`;

  /** Saved, overwritten by our command, given back: `read` must say the same before and after. */
  const givenBack = (what: string, read: () => string) => {
    const before = read(), kinds = listed();
    const saved = saveClipboard(win);
    if (!saved) return check(false, `${what}: taken`, kinds);
    clipboard.writeText('/showlocation');
    const same = saved.restore();
    const after = read();
    check(same !== false && after === before, `${what}: given back the same`, `${before.slice(0, 24)} -> ${after.slice(0, 24)} | ${kinds}`);
  };
  const refused = (what: string) => check(saveClipboard(win) === null, `${what}: nothing is typed`, listed());
  const picture = () => ps(PIXELS);

  ps(`${BITMAP}; [Windows.Forms.Clipboard]::SetImage($b)`);
  givenBack('a bitmap another program copied', picture);

  ps(`${BITMAP}; $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $d = New-Object Windows.Forms.DataObject; $d.SetImage($b); $d.SetData('PNG', $false, $m); [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  givenBack('a bitmap with a PNG beside it', picture);

  // the Print Screen key itself; a build machine may have no screen to take
  clipboard.clear();
  ps(`Add-Type -Name K -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);'; [W.K]::keybd_event(0x2C, 0, 0, [UIntPtr]::Zero); [W.K]::keybd_event(0x2C, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 1500`);
  if (clipboard.availableFormats().includes('image/png')) givenBack('Print Screen', picture);
  else console.log(`# skipped: Print Screen put no picture here (${listed()})`);

  // a solid picture copied from a web page comes with its HTML
  const solid = Buffer.alloc(64 * 64 * 4);
  for (let i = 0; i < solid.length; i += 4) solid.set([(i / 4) % 256, 20, 10, 255], i);
  clipboard.write({ image: nativeImage.createFromBitmap(solid, { width: 64, height: 64 }), html: '<img src="x.png">' });
  givenBack('a solid picture copied with its HTML', () => `${clipboard.readImage().toBitmap().toString('base64')}|${clipboard.readHTML()}`);

  // See-through pictures (cut-outs from paint programs and browsers) come back as they were, too
  const half = Buffer.from(solid);
  for (let i = 0; i < half.length; i += 4) half[i + 3] = (i / 4) % 256;
  clipboard.write({ image: nativeImage.createFromBitmap(half, { width: 64, height: 64 }), html: '<img src="x.png">' });
  givenBack('a see-through picture copied with its HTML', () => `${clipboard.readImage().toBitmap().toString('base64')}|${clipboard.readHTML()}`);
  // only every fourth pixel drawn, the rest see-through, with a PNG beside the bitmap
  ps(`$b = New-Object Drawing.Bitmap 320, 200; for ($x = 0; $x -lt 320; $x += 4) { $b.SetPixel($x, 8, [Drawing.Color]::Red) }; $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $d = New-Object Windows.Forms.DataObject; $d.SetImage($b); $d.SetData('PNG', $false, $m); [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  givenBack('a see-through cut-out with a PNG beside its bitmap', picture);

  ps(`$f = New-Object Collections.Specialized.StringCollection; [void]$f.Add("$env:WINDIR\\win.ini"); [Windows.Forms.Clipboard]::SetFileDropList($f)`);
  refused('copied files');
  ps(`${BITMAP}; $d = New-Object Windows.Forms.DataObject; $d.SetImage($b); $d.SetData('SomethingOfItsOwn', 'x'); [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  givenBack('a picture with a kind of content of its own', () => `${picture()} ${ps("[Windows.Forms.Clipboard]::ContainsData('SomethingOfItsOwn')")}`);
  ps(`${BITMAP}; $d = New-Object Windows.Forms.DataObject; $d.SetImage($b); $d.SetData('ExcludeClipboardContentFromMonitorProcessing', 'x'); [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  refused('a picture marked private');

  // the two numbered marks, as the Snipping Tool (1) and a password manager (0) set them
  const notes = (n: number) => ['CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'].map((f) => `$d.SetData('${f}', $false, (New-Object IO.MemoryStream(,[byte[]](${n},0,0,0))));`).join(' ');
  const snip = (n: number) => ps(`${BITMAP}; $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $d = New-Object Windows.Forms.DataObject; $d.SetImage($b); $d.SetData('PNG', $false, $m); ${notes(n)} [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  const note = (n: number) => ps(`$d = New-Object Windows.Forms.DataObject; $d.SetText('a note'); ${notes(n)} [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
  const text = () => ps('[Windows.Forms.Clipboard]::GetText()');
  snip(1);
  check(!win.clipboardPrivate(), 'a picture marked 1 is not private', listed());
  givenBack('a picture marked 1 (as a snip is)', picture);
  snip(0);
  check(win.clipboardPrivate(), 'a picture marked 0 is private', listed());
  refused('a picture marked 0');
  note(1);
  givenBack('text marked 1', text);
  note(0);
  refused('text marked 0 (a password)');
  check(text() === 'a note', 'text marked 0 is left as it was');

  // A bare 32 bit DIB, as an old screenshot key leaves it: whatever its alpha bytes say, they come back as they were
  const dib = () => ps(`$m = [Windows.Forms.Clipboard]::GetData('DeviceIndependentBitmap'); if ($m -eq $null) { 'no DIB' } else { "$($m.Length) " + [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($m.ToArray())) }`);
  for (const [what, alpha] of [['alpha 0 everywhere', '0'], ['alpha mixed', '($i % 256)']]) {
    ps(`$m = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter($m); $w.Write([int]40); $w.Write([int]64); $w.Write([int]64); $w.Write([int16]1); $w.Write([int16]32); foreach ($x in 0..5) { $w.Write([int]0) }; for ($i = 0; $i -lt 4096; $i++) { $w.Write([byte[]]@(10, 20, ($i % 256), ${alpha})) }; $d = New-Object Windows.Forms.DataObject; $d.SetData('DeviceIndependentBitmap', $false, $m); [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
    givenBack(`a bare screenshot, ${what}`, dib);
  }

  // A screen's bitmap handle (CF_BITMAP) and nothing else, as the old screenshot key leaves it: Windows makes the DIBs
  const HANDLE = `Add-Type -Name B -Namespace W -MemberDefinition '[DllImport("gdi32.dll")] public static extern IntPtr CreateBitmap(int w, int h, uint planes, uint bits, byte[] data); [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr o); [DllImport("user32.dll")] public static extern bool EmptyClipboard(); [DllImport("user32.dll")] public static extern IntPtr SetClipboardData(uint f, IntPtr h); [DllImport("user32.dll")] public static extern bool CloseClipboard();';`;
  for (const [what, alpha] of [['alpha 0 everywhere', '0'], ['alpha mixed', '($i % 256)']]) {
    ps(`${HANDLE} $px = New-Object byte[] 16384; for ($i = 0; $i -lt 4096; $i++) { $px[4*$i] = 10; $px[4*$i+1] = 20; $px[4*$i+2] = ($i % 256); $px[4*$i+3] = ${alpha} }; $f = New-Object Windows.Forms.Form; [void][W.B]::OpenClipboard($f.Handle); [void][W.B]::EmptyClipboard(); [void][W.B]::SetClipboardData(2, [W.B]::CreateBitmap(64, 64, 1, 32, $px)); [void][W.B]::CloseClipboard()`);
    const px = clipboard.availableFormats().includes('image/png') ? clipboard.readImage().toBitmap() : Buffer.alloc(0);
    const alphas = new Set<number>();
    for (let i = 3; i < px.length; i += 4) alphas.add(px[i]);
    console.log(`# a bitmap handle, ${what}: ${listed()} | Electron reads ${alphas.size} alpha value(s), first ${[...alphas][0]}`);
    givenBack(`a bitmap handle, ${what}`, dib);
  }

  ps(`[Windows.Forms.Clipboard]::SetText('a note')`);
  givenBack('plain text', () => ps('[Windows.Forms.Clipboard]::GetText()'));
  clipboard.clear();
  check(clipboardEmpty(clipboard, win), 'an empty clipboard is seen as empty', listed());
  givenBack('an empty clipboard', () => String(win.clipboardFormats()));

  clipboard.clear();
  app.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.log(`not ok - ${(e as Error).stack}`);
  app.exit(1);
});
