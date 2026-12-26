// The builder's own small files. A crash in the middle of a write must not stop it for good: written beside and
// renamed over, and one that cannot be read counts as empty.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function readJson(file, empty) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return empty;
  }
}

export function writeJson(file, data) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
  fs.renameSync(`${file}.tmp`, file);
}

/** The same, packed: for the many small records that are mostly file names. */
export function readPacked(file, empty) {
  try {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString());
  } catch {
    return empty;
  }
}

export function writePacked(file, data) {
  fs.writeFileSync(`${file}.tmp`, zlib.gzipSync(JSON.stringify(data)));
  fs.renameSync(`${file}.tmp`, file);
}

/** Which game files are there: size and time. '' when they cannot be looked at. */
export function stampOf(file) {
  try {
    const s = fs.statSync(file);
    return `${s.size}:${Math.round(s.mtimeMs)}`;
  } catch {
    return '';
  }
}
