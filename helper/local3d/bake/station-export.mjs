// Takes what a station is painted from out of the game archive: where everything stands, the meshes, the materials
// and the pictures, laid out the way the painter reads them. Nothing of it is ever uploaded.
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from './png.mjs';

/** The containers that make up the outside of a station, when its paint file names none of its own. */
const OUTSIDE = /^(rs_ext_|secdock_(cradle|attach)|station_ext_|wpn_pltfrm_|docking_(ext|arm|ring))|^docking_int_001_overlay/;
/** Approach buoys, kilometres out; the painter leaves this layer out. */
const BUOY = /addon_hngr_beacon/;
/** Pyro's hull modules; a paint file asks for them with `source.hull`, the container that holds them. */
const HULL = /^(util_001_|rstop_arm_secondary|rstop_viewroom)/;
const NEAR_MIN = 150;
/** Named by the game's own files and not in the archive: nothing is wrong when these cannot be read. */
const ABSENT = new Set(['objects/buildingsets/human/universal/prop/storage/ammo.mtl', 'textures/pu/metals/foil/foil_padding_a_diff.tif']);

/** Brushes of the Nyx settlement buildings that their containers name and the archive does not hold. */
const ABSENT_BRUSH = /\/brush\/designer_(3185|6408|6409|6410|6411|6412|6413|7244|7245|7247|7248|10888|10889|12373)\.cgfm?$/;

/**
 * The rows of the whole layout in the frame of the outside shell, found by the container both readings hold. An
 * L-point station's whole layout stands in the system's coordinates.
 */
export function inFrame(whole, shell, name) {
  const own = whole.filter((row) => row[0].toLowerCase() === name && row[1]);
  const local = shell.filter((row) => row[0].toLowerCase() === name && row[1]);
  if (!own.length || own.length !== local.length || own[0][1] !== local[0][1]) throw Error(`${name}: the two readings differ`);
  const [W, L] = [own[0][2], local[0][2]];
  const inverse = ([[a, b, c], [d, e, f], [g, h, i]]) => {
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    return [[e * i - f * h, c * h - b * i, b * f - c * e], [f * g - d * i, a * i - c * g, c * d - a * f], [d * h - e * g, b * g - a * h, a * e - b * d]]
      .map((r) => r.map((v) => v / det));
  };
  const times = (a, b) => [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c]));
  const square = (m) => m.map((r) => [r[0], r[1], r[2], 0]);
  const turnW = W.map((r) => r.slice(0, 3));
  const turnL = L.map((r) => r.slice(0, 3));
  const turn = times(square(turnW), square(inverse(turnL))).map((r) => r.slice(0, 3)); // shell -> world
  const back = inverse(turn);
  const shift = [0, 1, 2].map((r) => W[r][3] - (turn[r][0] * L[0][3] + turn[r][1] * L[1][3] + turn[r][2] * L[2][3]));
  const into = (M) => times(back.map((r) => [...r, 0]), M.map((r, i) => [r[0], r[1], r[2], r[3] - shift[i]]));
  const last = local.length - 1;
  const off = into(own[last][2]).flatMap((r, i) => r.map((v, c) => Math.abs(v - local[last][2][i][c])));
  if (Math.max(...off) > 2) throw Error(`${name}: the frames do not agree (${Math.max(...off)})`);
  return whole.map(([container, mesh, M, ...rest]) => [container, mesh, into(M), ...rest]);
}

/**
 * A place a mesh can stand in: every number there, and none of its three axes squashed to nothing. The game's lists hold
 * a few that are not (no position, or one axis gone and the rest stretched hundreds of times), and one of those alone
 * reached so far out that the whole station was framed around it.
 */
export function sound(matrix) {
  if (!matrix.every((row) => row.every(Number.isFinite))) return false;
  const [[a, b, c], [d, e, f], [g, h, i]] = matrix;
  return Math.abs(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)) > 1e-9;
}

/** Colours and places of the lamps, rounded: enough for the painter, and the same bytes on every PC. */
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;

/**
 * The helper's lamps as rows of no mesh, so that they can be moved between frames like the placements:
 * [container, '', matrix, colour].
 */
export function lampRows(lamps) {
  return (lamps ?? []).map(([container, [x, y, z], colour]) => [container, '', [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z]], colour]);
}

/** A file's path without `data/`, its endings and the level of detail, however it is spelt. */
const stem = (name) =>
  name
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/^data\//, '')
    .replace(/\.[^/]*$/, '')
    .replace(/_lod\d$/, '');

/**
 * Which of a batch's files each of its jobs read: the files that carry the job's name (mesh.cgf with mesh.cgfm, a
 * picture with its mip files). One that carries none of the names goes to every job, so nothing is ever left out.
 */
export function readsByLine(lines, reads) {
  const own = lines.map(() => []);
  const asked = lines.map((line) => stem(line.split('\t')[1] ?? ''));
  for (const read of reads) {
    const is = stem(read[0]);
    const of = asked.flatMap((name, i) => (name === is ? [i] : []));
    for (const i of of.length ? of : own.keys()) own[i].push(read);
  }
  return own;
}

/**
 * The description at the head of a .glb, without the corners behind it. Read whole, the meshes of a large station
 * piled up hundreds of MB in the app before they were let go.
 */
export function glbHeader(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(20);
    fs.readSync(fd, head, 0, 20, 0);
    const text = Buffer.alloc(head.readUInt32LE(12));
    fs.readSync(fd, text, 0, text.length, 20);
    return JSON.parse(text);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * `helper`: one started by builder.mjs on `helperDir`. `source`: the paint file's {container, outside?, hull?, reach?, rockPictures?}. Fills
 * `cache` and answers with the placements file and what could not be read. `raw`: the pictures stay as the helper wrote
 * them, under their .png name; the helper's own painter reads that, the script one does not. `shared`: one object
 * passed to several stations built into the same `cache`; what they have in common is then read once.
 * `nearMin`: from how wide a part on its materials are read; a ground building's parts are smaller than a station's.
 * `levels`: which coarser meshes of those parts are read too; a ground building is painted from the near one alone.
 */
export async function exportStation({ helper, helperDir, cache, source, step = () => {}, raw: pixels = false, shared, nearMin = NEAR_MIN, levels = ['_lod2', '_lod3', '_lod4'] }) {
  const outside = source.outside ? new RegExp(source.outside) : OUTSIDE;
  fs.mkdirSync(cache, { recursive: true });
  const failed = {};
  // With `shared`: what of the archive this station is made from, also what an earlier one read for it. The helper is
  // asked after every batch, so a patch concerns the stations that use the changed part and not the whole queue.
  const mine = shared ? new Map() : null;
  const readsOf = shared ? (shared.readsOf ??= new Map()) : null;
  const note = (reads) => {
    for (const [name, sum] of reads) mine.set(name, sum);
  };
  /** Sends jobs, `after` is told about each as it ends; what one made is moved away before the next batch. */
  async function jobs(kind, lines, after) {
    const asked = shared ? (shared.asked ??= new Set()) : null;
    const todo = asked ? lines.filter((l) => !asked.has(l.line)) : lines;
    if (asked) for (const l of lines) if (asked.has(l.line)) note(readsOf.get(l.line) ?? []);
    for (let at = 0; at < todo.length; at += 16) {
      const batch = todo.slice(at, at + 16);
      const done = await helper.send(batch.map((l) => l.line));
      if (shared) {
        const [answer] = await helper.send(['reads']);
        const reads = (answer.ok && answer.data) || [];
        note(reads);
        if (kind !== 'station') readsByLine(batch.map((l) => l.line), reads).forEach((own, i) => readsOf.set(batch[i].line, own));
      }
      for (let i = 0; i < done.length; i++) {
        const name = batch[i].line.split('\t')[1];
        if (done[i].ok) await after?.(batch[i], done[i]);
        else if (!ABSENT.has(name.toLowerCase().replace(/^data\//, '')) && !ABSENT_BRUSH.test(name.toLowerCase())) (failed[kind] ??= []).push(name);
        // where the containers stand is asked every time: the answer is a file that goes with the station
        if (kind !== 'station') asked?.add(batch[i].line);
      }
    }
  }
  const move = (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  };
  /** Where the helper put an archive path, below `top`: under the archive's own spelling of it. */
  function made(top, rel) {
    let at = path.join(helperDir, top);
    for (const part of `data/${rel.replace(/^data\//i, '')}`.split('/')) {
      const name = fs.readdirSync(at).find((n) => n.toLowerCase() === part.toLowerCase());
      if (!name) throw Error(`not made: ${rel}`);
      at = path.join(at, name);
    }
    return at;
  }

  // ---- where everything stands ----
  const many = source.containers;
  const stationOf = (container) => `station\t${container}`;
  const lampsIn = {};
  const placedIn = (container) => {
    const placed = JSON.parse(fs.readFileSync(path.join(helperDir, 'station', `${container.replace(/\.[^.]*$/, '').toLowerCase()}.json`), 'utf8'));
    for (const [name, why] of placed.failed) console.warn(`left out, could not be read: ${name}: ${why}`);
    lampsIn[container] = lampRows(placed.lamps);
    return placed.rows;
  };
  async function read(container) {
    await jobs('station', [{ line: stationOf(container) }]);
    return placedIn(container);
  }
  /** Whether a container is part of what is drawn, and a place near enough to belong. */
  const ours = (container) => outside.test(container) || !!(source.hull && HULL.test(container));
  // turret platforms and strays stand kilometres out: not part of the shape
  const near = (matrix) => !source.reach || Math.hypot(matrix[0][3], matrix[1][3], matrix[2][3]) <= source.reach;
  /** The rows the painter gets, of where everything stands. */
  function outsideRows(placed) {
    const rows = [];
    // the map's station files were painted without the meshes that only an entity's class names
    for (const [container, mesh, matrix] of placed.filter((row) => !row[4])) {
      if (!mesh || !ours(container) || !near(matrix)) continue;
      if (!sound(matrix)) continue;
      let base = mesh.toLowerCase().replace(/\\/g, '/').replace(/\.cgf$/, '.cgfm').replace(/\.cga$/, '.cgam');
      if (!base.startsWith('data/')) base = `data/${base}`;
      rows.push([BUOY.test(base) ? 'Beacons' : 'Structure', base, matrix]);
    }
    return rows;
  }
  /** By container, for `source.containers`; a container that could not be read is missing. */
  const each = new Map();
  let rows = [];
  // the painter takes a lamps.json beside the placements: none may stay from the station before
  fs.rmSync(path.join(cache, 'lamps.json'), { force: true });
  if (many) {
    const unread = new Set();
    await jobs('station', many.map((container) => ({ container, line: stationOf(container) })));
    for (const name of failed.station ?? []) unread.add(name);
    for (const container of many) if (!unread.has(container)) each.set(container, outsideRows(placedIn(container)));
    for (const own of each.values()) for (const row of own) rows.push(row);
  } else {
    const shell = await read(source.container);
    // lamps go through the same change of frame as the meshes, as rows without a mesh
    const whole = source.hull ? await read(source.hull) : null;
    const own = source.hull ?? source.container;
    const all = [...(whole ?? shell), ...(source.lamps ? lampsIn[own] : [])];
    const placed = whole ? inFrame(all, shell, source.container.replace(/\.[^.]*$/, '').toLowerCase()) : all;
    rows = outsideRows(placed);
    if (source.lamps) {
      const lamps = placed
        .filter(([container, mesh, matrix, colour]) => !mesh && Array.isArray(colour) && ours(container) && near(matrix))
        .map(([, , matrix, colour]) => [...matrix.map((r) => round(r[3], 2)), ...colour.map((c) => round(c, 3))]);
      fs.writeFileSync(path.join(cache, 'lamps.json'), JSON.stringify(lamps));
    }
  }
  let placements = path.join(cache, 'placements.json');
  // The painter takes a dock beacon's lamp from the name its own lists give it (one row per finish, ending `_lamp`);
  // the game has one mesh for all of them, so the row says `_lamp` and the painter strips it again.
  const written = (own) => JSON.stringify(own.map(([layer, base, m]) => [layer, base.replace(/(secdock_beacon_[a-z])\.cgfm$/, '$1_lamp.cgfm'), m]));
  const perContainer = {};
  if (many) {
    placements = undefined;
    fs.mkdirSync(path.join(cache, 'placements'), { recursive: true });
    for (const [container, own] of each) {
      const file = path.join(cache, 'placements', `${container.replace(/\.[^.]*$/, '').toLowerCase()}.json`);
      fs.writeFileSync(file, written(own));
      perContainer[container] = { placements: file, rows: own.length };
    }
  } else fs.writeFileSync(placements, written(rows));
  const bases = [...new Set(rows.filter((r) => r[0] !== 'Beacons').map((r) => r[1]))].sort();
  step('meshes', 0, bases.length);

  // ---- meshes: the near one of everything, the coarser ones of the parts large enough to be drawn ----
  const cached = (level, base) => path.join(cache, `glb${level}`, `${base.replace(/\//g, '__')}.glb`);
  const meshJobs = (list, level) => list.map((base) => ({ base, level, name: base.replace(/(\.cg[fa]m)$/, `${level}$1`) }))
    .map((j) => ({ ...j, line: `mesh\t${j.name}` }));
  const keep = (j) => move(made('mesh', `${j.name}.glb`), cached(j.level, j.base));
  await jobs('mesh', meshJobs(bases, ''), keep);
  function widest(base) {
    const f = cached('', base);
    if (!fs.existsSync(f)) return Infinity; // only a coarser level may exist: ask for them
    const json = glbHeader(f);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const m of json.meshes ?? []) {
      for (const p of m.primitives) {
        const a = json.accessors[p.attributes.POSITION];
        for (let c = 0; c < 3; c++) [lo[c], hi[c]] = [Math.min(lo[c], a.min[c]), Math.max(hi[c], a.max[c])];
      }
    }
    return hi[0] >= lo[0] ? Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : 0;
  }
  const large = bases.filter((b) => widest(b) >= nearMin);
  for (const level of levels) await jobs('mesh level', meshJobs(large, level), keep);
  step('materials', 0, 1);

  // ---- which materials a mesh names (in its .cgf), those files as text, and the pictures they name ----
  const mtlmap = {};
  const named = shared ? (shared.named ??= {}) : {};
  await jobs('cgf', large.map((base) => ({ base, line: `entry\t${base.slice(0, -1)}` })), (j) => {
    const f = made('entry', j.base.slice(0, -1));
    const names = (fs.readFileSync(f, 'latin1').match(/[A-Za-z0-9_/]+/g) ?? []).map((s) => s.toLowerCase()).filter((s) => /^objects\/.*\//.test(s));
    if (names.length) named[j.base] = [...new Set(names)].sort().slice(0, 4);
    fs.rmSync(f);
  });
  for (const base of large) if (named[base]) mtlmap[base] = named[base];
  fs.writeFileSync(path.join(cache, 'mtlmap.json'), JSON.stringify(mtlmap));
  const data = path.join(cache, 'x', 'Data');
  const texts = new Map();
  async function materials(names) {
    // one file whatever the spelling: two jobs for it would write over each other
    const spelt = new Map(names.map((n) => n.replace(/\\/g, '/').replace(/\.mtl$/i, '')).map((n) => [n.replace(/^data\//i, '').toLowerCase(), n]));
    const wanted = [...spelt.values()].filter((n) => !texts.has(n.toLowerCase()));
    await jobs('material', wanted.map((n) => ({ n, line: `xml\t${n}.mtl` })), (j) => {
      const to = path.join(data, `${j.n.replace(/^data\//i, '')}.mtl`);
      move(made('xml', `${j.n}.mtl`), to);
      texts.set(j.n.toLowerCase(), fs.readFileSync(to, 'utf8'));
    });
    // read for a station before this one
    for (const n of wanted) {
      const there = path.join(data, `${n.replace(/^data\//i, '')}.mtl`);
      if (!texts.has(n.toLowerCase()) && fs.existsSync(there)) texts.set(n.toLowerCase(), fs.readFileSync(there, 'utf8'));
    }
  }
  await materials(Object.values(mtlmap).map((m) => m[0]));
  const layersOf = (xml) => [...xml.matchAll(/<Layer\b[^>]*\bName="Primary"[^>]*>/g)].map((m) => m[0].match(/\bPath="([^"]+)"/)?.[1]).filter(Boolean);
  await materials([...texts.values()].flatMap(layersOf));
  const pictures = new Set();
  for (const [name, xml] of texts) {
    // a station with a baked rock paints it from the rock's own colour and normal pictures, which lie in other slots
    const slots = source.rockPictures && /space\/3d\/asteroid\//.test(name) ? /\bMap="TexSlot[123]"/ : /\bMap="TexSlot1"/;
    for (const m of xml.matchAll(/<Texture\b[^>]*>/g)) {
      const file = m[0].match(/\bFile="([^"]+)"/)?.[1];
      if (file && slots.test(m[0])) pictures.add(file.replace(/\\/g, '/').replace(/^data\//i, ''));
    }
  }
  let pictured = 0;
  const keepPicture = (picture) => async (j, done) => {
    for (const n of Object.values(done.textures ?? {})) {
      const raw = path.join(helperDir, 'tex', `${n}.rgba`);
      const to = path.join(data, picture.replace(/\.\w+$/, '.png'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      if (pixels) {
        fs.renameSync(raw, to);
        continue;
      }
      const b = fs.readFileSync(raw);
      fs.writeFileSync(to, await encodePng(b.readUInt32LE(0), b.readUInt32LE(4), b.subarray(8)));
      fs.rmSync(raw);
    }
  };
  const asking = (picture) => ({ picture, line: `tex\t${picture}\t65536${pixels ? '\t256' : ''}` });
  // many containers at once, left as pixels: the helper reads several pictures side by side
  if (many && pixels) {
    await jobs('texture', [...pictures].map(asking), (j, done) => {
      step('pictures', pictured++, pictures.size);
      return keepPicture(j.picture)(j, done);
    });
  } else {
    for (const picture of pictures) {
      step('pictures', pictured++, pictures.size);
      await jobs('texture', [asking(picture)], keepPicture(picture));
    }
  }
  return { placements, containers: many ? perContainer : undefined, failed, rows: rows.length, reads: mine ? [...mine] : undefined };
}
