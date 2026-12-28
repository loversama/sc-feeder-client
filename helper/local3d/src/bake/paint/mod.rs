//! The painter of a station or a city, as `scripts/paint/build.mjs` does it: the player's meshes, materials and
//! textures plus our paint files give the files the map loads. Nothing this writes is ever uploaded or committed.

mod bore;
mod crumbs;
mod ground;
mod lamps;
pub(crate) mod input;
pub(crate) mod mesh;
mod out;
mod shape;
mod sheet;
mod skin;
mod surfaces;

use super::bvh::Bvh;
use super::js::hypot;
use super::light::{Light, Soup, Split, direction, join, refine, shade};
use crate::R;
use input::{Files, Meshes, Prim, json};
use rayon::prelude::*;
use regex::Regex;
use serde_json::{Value, json};
use shape::Matrix;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use surfaces::{Surface, Surfaces, hex, plain};

pub struct Args<'a> {
    /// the folder of our paint files
    pub paint: &'a Path,
    pub id: &'a str,
    pub placements: &'a Path,
    /// `glb/`, `glb_lod2..4/`, `mtlmap.json`, `x/Data/`
    pub cache: &'a Path,
    pub out: &'a Path,
}

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}

fn regex(v: &Value) -> R<Regex> {
    Ok(Regex::new(v.as_str().ok_or("a pattern of the paint file is not text")?)?)
}

/// Every key of a paint file that the painter, the app or the tile maker reads or that only says something about the
/// file. We stream paint files, so an older app meets newer ones: a key that isn't here must stop the build instead of
/// being passed over, or the place comes out wrong with no error.
const KEYS: &[&str] = &[
    "bakedSource", "beacons", "bit", "bits", "bore", "boxed", "centre", "centreZ", "expect", "far", "farError", "farPicture", "family", "finer", "floors", "game", "gameLamps", "glow", "ground", "id", "keep", "lamps",
    "leaveOut", "light", "marks", "mid", "nameOutside", "nearMin", "night", "off", "onlyAttached", "outline", "painted", "paletteBy", "palettes",
    "radius", "ring", "rocks", "shadows", "skin", "source", "split", "spot", "spotName", "surfaces", "thin", "thinKeepsPictures", "tips", "topSize", "turn", "v", "wear", "windows",
];
/// The same for one entry of `surfaces`, and for one placed piece of `leaveOut`.
const SURFACE_KEYS: &[&str] = &["colour", "glow", "ground", "hidden", "light", "material", "mesh", "metal", "night", "plain", "rough", "scale", "snow", "stone", "sub", "texture"];
const PIECE_KEYS: &[&str] = &["at", "mesh", "within"];

/// The app knows an error by these first words.
pub const NEWER: &str = "needs a newer app";

fn known(file: &Value) -> R<()> {
    let check = |of: &Value, keys: &[&str], inside: &str| match of.as_object().and_then(|o| o.keys().find(|k| !keys.contains(&k.as_str()))) {
        Some(k) => Err(format!("{NEWER}: the paint file has a setting this one does not know: {inside}{k}")),
        None => Ok(()),
    };
    check(file, KEYS, "")?;
    for entry in file["surfaces"].as_array().into_iter().flatten() {
        check(entry, SURFACE_KEYS, "surfaces.")?;
    }
    for entry in file["leaveOut"].as_array().into_iter().flatten() {
        check(entry, PIECE_KEYS, "leaveOut.")?;
    }
    Ok(())
}

/// `turn`, a 3x3 matrix (rows): the resting attitude of a station that does not stand the right way up in the game's
/// frame. Without the key, the unit matrix is not applied at all, so that no number changes in its last bit.
fn turn_of(station: &Value) -> Option<[[f64; 3]; 3]> {
    station["turn"].is_array().then(|| std::array::from_fn(|r| std::array::from_fn(|c| f(&station["turn"][r][c]))))
}

fn turned(t: &[[f64; 3]; 3], m: &Matrix) -> Matrix {
    std::array::from_fn(|r| std::array::from_fn(|c| t[r][0] * m[0][c] + t[r][1] * m[1][c] + t[r][2] * m[2][c]))
}

/// `ring`: the middle of the meshes that make up a station's drill ring and its middle size, from where they stand.
fn ring_of(places: &[[f64; 3]]) -> Option<([f64; 3], f64)> {
    let n = places.len();
    if n == 0 {
        return None;
    }
    let mid: [f64; 3] = std::array::from_fn(|i| places.iter().fold(0.0, |sum, p| sum + p[i]) / n as f64);
    let mut apart: Vec<f64> = places.iter().map(|p| hypot(std::array::from_fn(|i| p[i] - mid[i]))).collect();
    apart.sort_by(f64::total_cmp);
    Some((mid, apart[n >> 1]))
}

/// A mesh of the placements and where it stands, in the order the file names them.
struct Group {
    base: String,
    layer: String,
    places: Vec<Option<Matrix>>,
    seen: HashMap<[u64; 12], usize>,
}

/// How many times `lap` is called in a whole painting.
const STEPS: usize = 8;

/// One line for the app's progress bar. Written by hand: the app looks for "event" at the start of the line.
fn step_line(done: usize) -> String {
    format!("{{\"event\":\"step\",\"done\":{},\"total\":{STEPS}}}", done.min(STEPS))
}

struct Times {
    at: std::time::Instant,
    all: serde_json::Map<String, Value>,
}

impl Times {
    fn lap(&mut self, name: &str) {
        self.all.insert(name.to_string(), json!(self.at.elapsed().as_millis() as f64 / 1000.0));
        self.at = std::time::Instant::now();
        println!("{}", step_line(self.all.len()));
    }
}

/// The triangles of one mesh part in its own frame: place, direction and picture spot of every corner, ready to put
/// wherever the mesh stands.
struct Part {
    corners: Vec<[f64; 8]>,
    surface: Surface,
    kind: i32,
    /// a piece to melt: its sub-material
    material: usize,
}

fn place(part: &Part, m: &Matrix, p: &mut [f64], n: &mut [f64], uv: &mut [f64]) {
    let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let turn: [usize; 3] = if det < 0.0 { [0, 2, 1] } else { [0, 1, 2] };
    let mut at = 0;
    for tri in part.corners.chunks_exact(3) {
        for c in turn {
            let [x, y, z, nx, ny, nz, u, v] = tri[c];
            for r in 0..3 {
                p[at * 3 + r] = m[r][0] * x + m[r][1] * y + m[r][2] * z + m[r][3];
            }
            let w: [f64; 3] = std::array::from_fn(|r| m[r][0] * nx + m[r][1] * ny + m[r][2] * nz);
            let l = hypot(w);
            let l = if l > 0.0 { l } else { 1.0 };
            for r in 0..3 {
                n[at * 3 + r] = w[r] / l;
            }
            uv[at * 2] = u * part.surface.scale;
            uv[at * 2 + 1] = v * part.surface.scale;
            at += 1;
        }
    }
}

/// The middle of what stands thousands of kilometres out, else nothing.
fn far_middle(places: impl Iterator<Item = Matrix>) -> [f64; 3] {
    let places: Vec<Matrix> = places.collect();
    let middle: [f64; 3] = std::array::from_fn(|axis| {
        let mut along: Vec<f64> = places.iter().map(|m| m[axis][3]).collect();
        along.sort_by(f64::total_cmp);
        along.get(along.len() / 2).copied().unwrap_or(0.0)
    });
    if middle.iter().any(|v| v.abs() > 50_000.0) {
        middle
    } else {
        [0.0; 3]
    }
}

/// What is taken off every place so that the station's middle is the origin: `centre` across, `centreZ` up.
fn shift_of(station: &Value, away: [f64; 3]) -> [f64; 3] {
    let at = |v: &Value| v.as_f64().unwrap_or(0.0);
    [away[0] + at(&station["centre"][0]), away[1] + at(&station["centre"][1]), away[2] + at(&station["centreZ"])]
}

/// Two triangles across a part's own box, so much of its width and length, `level` of its height up, as it stands.
/// Three corners to a triangle, each with the way the face looks.
fn plate(lo: [f64; 3], hi: [f64; 3], share: f64, level: f64, m: &Matrix) -> Vec<([f64; 3], [f64; 3])> {
    let mid: [f64; 2] = std::array::from_fn(|i| (lo[i] + hi[i]) / 2.0);
    let half: [f64; 2] = std::array::from_fn(|i| (hi[i] - lo[i]) / 2.0 * share);
    let z = lo[2] + (hi[2] - lo[2]) * level;
    let corner = |sx: f64, sy: f64| {
        let q = [mid[0] + sx * half[0], mid[1] + sy * half[1], z];
        std::array::from_fn(|r| m[r][0] * q[0] + m[r][1] * q[1] + m[r][2] * q[2] + m[r][3])
    };
    let up: [f64; 3] = std::array::from_fn(|r| m[r][2]);
    let long = super::js::hypot(up);
    let up = up.map(|v| if long > 0.0 { v / long } else { 0.0 });
    let [a, b, c, d] = [corner(-1.0, -1.0), corner(1.0, -1.0), corner(1.0, 1.0), corner(-1.0, 1.0)];
    [a, b, c, a, c, d].into_iter().map(|p| (p, up)).collect()
}

pub fn run(a: &Args) -> R<Value> {
    let start = std::time::Instant::now();
    let mut times = Times { at: start, all: serde_json::Map::new() };
    let station = json(&a.paint.join(format!("{}.json", a.id)))?;
    let mut family = json(&a.paint.join(format!("family-{}.json", station["family"].as_str().ok_or("the paint file names no family")?)))?;
    // `light`: the parts of its family's light a station has otherwise
    for (name, value) in station["light"].as_object().into_iter().flatten() {
        family["light"][name] = value.clone();
    }
    known(&station)?;
    known(&family)?;
    let turn = turn_of(&station);
    let out_rules: Vec<&Value> = [&family, &station].iter().flat_map(|v| v["leaveOut"].as_array().into_iter().flatten()).collect();
    let leave_out = out_rules.iter().filter(|v| v.is_string()).map(|v| regex(v)).collect::<R<Vec<_>>>()?;
    let left_pieces = out_rules.iter().filter(|v| !v.is_string()).map(|v| Ok((regex(&v["mesh"])?, *v))).collect::<R<Vec<_>>>()?;
    let left = |base: &str| leave_out.iter().any(|re| re.is_match(base));

    let mut files = Files::new(a.cache);
    let meshes = Meshes::new(a.cache);
    let beside = a.placements.with_file_name("mtlmap.json");
    let mtlmap = json(&if beside.exists() { beside } else { a.cache.join("mtlmap.json") })?;

    // ---- where everything stands ----
    let text = json(a.placements)?;
    let finish = Regex::new(r"_(armor|ochre|inset|seal|lamp|blue|ember)\.cgfm$").unwrap();
    let mut groups: Vec<Group> = Vec::new();
    let mut by_base: HashMap<String, usize> = HashMap::new();
    let mut rows: Vec<(&str, &str, Matrix)> = Vec::new();
    for row in text.as_array().ok_or("placements are a list")? {
        let layer = row[0].as_str().unwrap_or_default();
        if layer == "Beacons" {
            continue;
        }
        let path = row[1].as_str().ok_or("a placement without a mesh")?;
        let m: Matrix = std::array::from_fn(|r| std::array::from_fn(|c| f(&row[2][r][c])));
        let m = turn.as_ref().map_or(m, |t| turned(t, &m));
        rows.push((layer, path, m));
        if left_pieces.iter().any(|(mesh, q)| {
            let d: [f64; 3] = std::array::from_fn(|r| m[r][3] - f(&q["at"][r]));
            mesh.is_match(path) && hypot(d) <= q["within"].as_f64().unwrap_or(2.0)
        }) {
            continue;
        }
        let base = finish.replace(path, ".cgfm").into_owned();
        let at = *by_base.entry(base.clone()).or_insert_with(|| {
            groups.push(Group { base, layer: String::new(), places: Vec::new(), seen: HashMap::new() });
            groups.len() - 1
        });
        let g = &mut groups[at];
        g.layer = layer.to_string();
        let key: [u64; 12] = std::array::from_fn(|i| (m[i / 4][i % 4] + 0.0).to_bits());
        match g.seen.get(&key) {
            Some(&i) => g.places[i] = Some(m),
            None => {
                g.seen.insert(key, g.places.len());
                g.places.push(Some(m));
            }
        }
    }
    // A container may stand thousands of kilometres from its own origin (an asteroid base): then its own middle is the
    // origin, or 32-bit corners lose the metres.
    let away = far_middle(rows.iter().map(|r| r.2));
    // the paint file may move the middle: a station that isn't built round its own origin is framed by what is drawn
    let shift = shift_of(&station, away);
    if shift != [0.0; 3] {
        let places = groups.iter_mut().flat_map(|g| g.places.iter_mut().flatten());
        for m in places.chain(rows.iter_mut().map(|r| &mut r.2)) {
            for (row, by) in m.iter_mut().zip(shift) {
                row[3] -= by;
            }
        }
    }
    let ring = match station["ring"].as_str() {
        Some(part) => {
            let places: Vec<[f64; 3]> = groups.iter().filter(|g| g.base.contains(part)).flat_map(|g| g.places.iter().flatten().map(|m| [m[0][3], m[1][3], m[2][3]])).collect();
            Some(ring_of(&places).ok_or_else(|| format!("no placements for the ring: {part}"))?)
        }
        None => None,
    };
    let palette_of = family["paletteBy"].as_array().ok_or("no paletteBy")?.iter().map(|r| Ok((regex(&r[0])?, r[1].as_str().unwrap_or_default()))).collect::<R<Vec<_>>>()?;
    let near_min = station["nearMin"].as_f64().unwrap_or(150.0);
    // `keep`: meshes drawn whole whatever their size (the plates of a drill ring)
    let keep_whole = if station["keep"].is_null() { None } else { Some(regex(&station["keep"])?) };
    let kept = |base: &str| keep_whole.as_ref().is_some_and(|re| re.is_match(base));
    let bit = station["bit"].as_f64().unwrap_or(45.0);

    // sizes of everything at once
    groups.par_iter().try_for_each(|g| -> R<()> { meshes.size(&g.base).map(drop) })?;

    // ---- only what hangs on the station, of the meshes the paint file names ----
    let rule = &station["onlyAttached"];
    if !rule.is_null() {
        let near = rule["within"].as_f64().unwrap_or(12.0);
        let some = rule["meshes"].as_array().into_iter().flatten().map(regex).collect::<R<Vec<_>>>()?;
        let mut core: HashSet<i64> = HashSet::new();
        let mut waiting = Vec::new();
        for (i, g) in groups.iter().enumerate() {
            if left(&g.base) {
                continue;
            }
            let loose = some.iter().any(|re| re.is_match(&g.base));
            if !loose && meshes.size(&g.base)? < near_min {
                continue;
            }
            let Some(prims) = meshes.first(&g.base, ["_lod4", "_lod3", "_lod2", ""])? else { continue };
            for (k, m) in g.places.iter().enumerate() {
                let Some(m) = m else { continue };
                let mine = shape::cells(&prims, m, near);
                if loose { waiting.push((i, k, mine, false)) } else { core.extend(mine) }
            }
        }
        let mut found = true;
        while found {
            found = false;
            for w in waiting.iter_mut() {
                let touches = |&c: &i64| (-1..=1).any(|x| (-1..=1).any(|y| (-1..=1).any(|z| core.contains(&(c + x * 4096 * 4096 + y * 4096 + z)))));
                if !w.3 && w.2.iter().any(touches) {
                    w.3 = true;
                    found = true;
                    core.extend(w.2.iter().copied());
                }
            }
        }
        for (i, k, _, done) in waiting {
            if !done {
                groups[i].places[k] = None;
            }
        }
    }

    // ---- the meshes, read and cut down to what is drawn, on every thread ----
    struct Loaded {
        prims: Vec<Prim>,
        keep: Vec<Vec<usize>>,
        lo: [f64; 3],
        hi: [f64; 3],
        drawn: bool,
        boxed: bool,
        /// Metres to thin to (the paint file's `thin`), and the size under which loose bits go.
        thin: Option<f64>,
        bit: f64,
        /// A piece of the skin to melt: whole, as it is.
        molten: bool,
    }
    let boxed = if family["boxed"].is_null() { None } else { Some(regex(&family["boxed"]["mesh"])?) };
    // `finer`: meshes whose coarsest level loses their shape (a station's big rock seen from close by)
    let finer = if station["finer"].is_null() { None } else { Some(regex(&station["finer"])?) };
    // `skin.full`: pieces to melt that are read at their finest, their coarser levels being only a crude shell
    let full = if station["skin"]["full"].is_null() { None } else { Some(regex(&station["skin"]["full"])?) };
    // `skin`: rock pieces that run through one another are not drawn as they are, but melted into one surface
    let melted = if station["skin"].is_null() { None } else { Some(regex(&station["skin"]["mesh"])?) };
    let melts = |base: &str| melted.as_ref().is_some_and(|re| re.is_match(base));
    let loaded: Vec<R<Option<Loaded>>> = groups
        .par_iter()
        .map(|g| -> R<Option<Loaded>> {
            if left(&g.base) || g.places.iter().all(Option::is_none) {
                return Ok(None);
            }
            let order = if full.as_ref().is_some_and(|re| re.is_match(&g.base)) { ["", "_lod2", "_lod3", "_lod4"] } else if g.base.contains("core_c_ring") { ["_lod3", "_lod2", "_lod4", ""] } else if finer.as_ref().is_some_and(|re| re.is_match(&g.base)) { ["_lod2", "_lod3", "_lod4", ""] } else { ["_lod4", "_lod3", "_lod2", ""] };
            let Some(prims) = meshes.first(&g.base, order)? else { return Ok(None) };
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for pr in &prims {
                for q in pr.p.chunks_exact(3) {
                    for c in 0..3 {
                        lo[c] = lo[c].min(q[c]);
                        hi[c] = hi[c].max(q[c]);
                    }
                }
            }
            if meshes.size(&g.base)? < near_min && !kept(&g.base) {
                return Ok(Some(Loaded { prims: Vec::new(), keep: Vec::new(), lo, hi, drawn: false, boxed: false, thin: None, bit: 0.0, molten: false }));
            }
            // `bits`: a layer's own size under which loose bits go
            let bit = station["bits"][&g.layer].as_f64().unwrap_or(bit);
            // (a piece to melt and one drawn whole are not thinned)
            let molten = melts(&g.base);
            let thin = (!molten && !kept(&g.base) && !station["thin"].is_null()).then(|| station["thin"][&g.layer].as_f64().or(station["thin"]["other"].as_f64()).unwrap_or(0.0));
            let bit = if kept(&g.base) { bit.min(8.0) } else { bit };
            let boxed = !molten && boxed.as_ref().is_some_and(|re| re.is_match(&g.base));
            Ok(Some(Loaded { prims, keep: Vec::new(), lo, hi, drawn: true, boxed, thin, bit, molten }))
        })
        .collect();

    // ---- what each part looks like, one after the other: the pictures and kinds are numbered as they come ----
    let mut surfaces = Surfaces::new(&family, &station);
    let mut described: Vec<(usize, Loaded, Vec<Option<(Surface, i32)>>)> = Vec::new();
    let mut boxes: HashMap<usize, ([f64; 3], [f64; 3])> = HashMap::new();
    let mut box_surfaces: HashMap<&str, (Surface, i32)> = HashMap::new();
    let (mut missing, mut gone) = (0, Vec::new());
    for (i, (g, l)) in groups.iter().zip(loaded).enumerate() {
        let places = g.places.iter().flatten().count();
        if left(&g.base) || places == 0 {
            continue;
        }
        let Some(l) = l? else {
            missing += 1;
            let some = meshes.file(&g.base, "").is_some() || meshes.file(&g.base, "_lod4").is_some();
            gone.push(format!("{} ({places}{})", g.base, if some { ", empty" } else { "" }));
            continue;
        };
        boxes.insert(i, (l.lo, l.hi));
        if !l.drawn {
            continue;
        }
        let mtl = mtlmap[&g.base][0].as_str().unwrap_or("objects/buildingsets/human/station/utilitarian/station_util_a");
        let pal = palette_of.iter().find(|(re, _)| re.is_match(&g.base)).ok_or_else(|| format!("no palette for {}", g.base))?.1;
        let mut looks = Vec::with_capacity(l.prims.len());
        for pr in &l.prims {
            looks.push(if l.boxed {
                let slot = family["boxed"]["slot"].as_str().map_or_else(|| family["boxed"]["slot"].to_string(), str::to_string);
                Some(*box_surfaces.entry(pal).or_insert_with(|| {
                    let s = surfaces.family_painted(hex(family["palettes"][pal][&slot].as_str().unwrap_or("")));
                    (s, surfaces.add(s))
                }))
            } else {
                surfaces.of(&mut files, &g.base, mtl, pr.material, pal)?
            });
        }
        described.push((i, l, looks));
    }

    // ---- thinned and cut down to what is solid, on every thread: what shows a picture is thinned with its picture spots ----
    let pictures = station["thinKeepsPictures"].as_bool().or(family["thinKeepsPictures"].as_bool()).unwrap_or(false);
    described.par_iter_mut().for_each(|(_, l, looks)| {
        if let Some(metres) = l.thin {
            let pictured: Vec<bool> = looks.iter().map(|look| pictures && !l.boxed && look.is_some_and(|(s, _)| s.tile != 0)).collect();
            l.prims = shape::thinned(std::mem::take(&mut l.prims), metres, &pictured);
        }
        l.keep = if l.molten {
            l.prims.iter().map(|p| (0..p.idx.len() / 3).map(|i| i * 3).collect()).collect()
        } else if l.boxed {
            l.prims = vec![shape::plain_boxes(&l.prims, l.bit)];
            vec![(0..l.prims[0].idx.len() / 3).map(|i| i * 3).collect()]
        } else {
            shape::solid(&l.prims, l.bit).keep
        };
    });

    let mut parts: Vec<(usize, Part)> = Vec::new();
    for (i, l, looks) in described {
        for (at, (pr, look)) in l.prims.iter().zip(looks).enumerate() {
            let Some((surface, kind)) = look else { continue };
            let mut corners = Vec::with_capacity(l.keep[at].len() * 3);
            for &t in &l.keep[at] {
                for k in 0..3 {
                    let v = pr.idx[t + k] as usize;
                    let uv = pr.uv.as_ref().map_or([0.0, 0.0], |uv| [uv[v * 2], uv[v * 2 + 1]]);
                    corners.push([pr.p[v * 3], pr.p[v * 3 + 1], pr.p[v * 3 + 2], pr.n[v * 3], pr.n[v * 3 + 1], pr.n[v * 3 + 2], uv[0], uv[1]]);
                }
            }
            parts.push((i, Part { corners, surface, kind, material: pr.material }));
        }
    }

    // ---- the pieces to melt, everywhere they stand, leave the list of parts ----
    let (molten, mut parts): (Vec<_>, Vec<_>) = parts.into_iter().partition(|(i, _)| melts(&groups[*i].base));
    let rock = molten.first().map(|(_, part)| part.kind);
    // `skin.picture`: the skin gets a baked picture of this many pixels square, lit from the pieces as they are
    let picture = station["skin"]["picture"].as_u64().map(|v| v.clamp(64, 3072) as usize);
    let mut pieces = sheet::Pieces::default();
    let mut worn: HashMap<(String, usize), u32> = HashMap::new();
    // `skin.borrow`: a piece with no colour picture of its own wears that of the first piece that has one, laid on by
    // place: `tile` metres a repeat, `lift` times as light
    let borrow = &station["skin"]["borrow"];
    let mut lender: Option<(input::Picture, Option<input::Picture>)> = None;
    if picture.is_some() && !borrow.is_null() {
        for (i, part) in &molten {
            let mtl = mtlmap[&groups[*i].base][0].as_str().unwrap_or_default();
            let (colour, normal) = surfaces.pictures_of(&mut files, mtl, part.material, false)?;
            let Some(colour) = colour.and_then(|n| files.find(&n)) else { continue };
            let colour = input::decode_picture(&files.bytes(&colour)?)?;
            let normal = match normal.and_then(|n| files.find(&n)) {
                Some(path) => Some(input::decode_picture(&files.bytes(&path)?)?),
                None => None,
            };
            lender = Some((colour, normal));
            break;
        }
    }
    for (i, part) in &molten {
        let count = part.corners.len();
        let mtl = mtlmap[&groups[*i].base][0].as_str().unwrap_or_default();
        let map = match worn.get(&(mtl.to_string(), part.material)) {
            _ if picture.is_none() => 0,
            Some(&m) => m,
            None => {
                let (colour, normal) = surfaces.pictures_of(&mut files, mtl, part.material, station["skin"]["colour"].is_string())?;
                let mut read = |name: Option<String>| -> R<Option<input::Picture>> {
                    let Some(path) = name.and_then(|n| files.find(&n)) else { return Ok(None) };
                    Ok(Some(input::decode_picture(&files.bytes(&path)?)?))
                };
                let own = read(colour)?;
                let maps = match (own, &lender) {
                    (None, Some((colour, normal))) => sheet::Maps {
                        colour: colour.clone(),
                        normal: normal.clone(),
                        tile: borrow["tile"].as_f64().unwrap_or(200.0).max(1.0),
                        lift: borrow["lift"].as_f64().unwrap_or(1.0),
                    },
                    (own, _) => {
                        let colour = own.unwrap_or_else(|| {
                            // no picture of its own: `skin.colour`, or else the paint's colour
                            let own = station["skin"]["colour"].as_str().map(surfaces::hex);
                            let [r, g, b] = own.unwrap_or(part.surface.colour).map(|v| super::js::byte(surfaces::srgb(v) * 255.0));
                            input::Picture { width: 1, height: 1, data: vec![r, g, b, 255] }
                        });
                        sheet::Maps { colour, normal: read(normal)?, tile: 0.0, lift: 1.0 }
                    }
                };
                pieces.maps.push(maps);
                worn.insert((mtl.to_string(), part.material), pieces.maps.len() as u32 - 1);
                pieces.maps.len() as u32 - 1
            }
        };
        for m in groups[*i].places.iter().flatten() {
            let (at, uv) = (pieces.p.len(), pieces.uv.len());
            pieces.p.resize(at + count * 3, 0.0);
            pieces.n.resize(at + count * 3, 0.0);
            pieces.uv.resize(uv + count * 2, 0.0);
            place(part, m, &mut pieces.p[at..], &mut pieces.n[at..], &mut pieces.uv[uv..]);
            pieces.map.extend(std::iter::repeat_n(map, count / 3));
        }
    }
    drop(molten);

    // `skin.rocks`: the game's own crumbs round the rock, drawn small where it has them
    let mut shapes: Vec<crumbs::Shape> = Vec::new();
    let mut loose_rocks: Vec<crumbs::Crumb> = Vec::new();
    if let Some(rule) = station["skin"]["rocks"].as_str() {
        let rule = Regex::new(rule)?;
        let mut known: HashMap<&str, Option<(usize, [f64; 3], f64)>> = HashMap::new();
        for &(_, path, m) in &rows {
            if !rule.is_match(path) {
                continue;
            }
            if !known.contains_key(path) {
                let found = meshes.first(path, ["_lod4", "_lod3", "_lod2", ""])?.map(|prims| {
                    let mut s = crumbs::Shape { p: Vec::new(), idx: Vec::new() };
                    for pr in &prims {
                        let from = s.p.len() / 3;
                        s.p.extend(pr.p.iter().copied());
                        s.idx.extend(pr.idx.iter().map(|&i| from + i as usize));
                    }
                    let mut lo = [f64::INFINITY; 3];
                    let mut hi = [f64::NEG_INFINITY; 3];
                    for q in s.p.chunks_exact(3) {
                        for c in 0..3 {
                            lo[c] = lo[c].min(q[c]);
                            hi[c] = hi[c].max(q[c]);
                        }
                    }
                    shapes.push(s);
                    (shapes.len() - 1, std::array::from_fn(|i| (lo[i] + hi[i]) / 2.0), hypot(std::array::from_fn(|i| hi[i] - lo[i])) / 2.0)
                });
                known.insert(path, found);
            }
            let Some((shape, middle, radius)) = known[path] else { continue };
            let at = std::array::from_fn(|r| m[r][0] * middle[0] + m[r][1] * middle[1] + m[r][2] * middle[2] + m[r][3]);
            loose_rocks.push(crumbs::Crumb { at, radius: radius * hypot([m[0][0], m[1][0], m[2][0]]), shape });
        }
    }

    // `rocks`: meshes whose triangles in the coarse levels are counted apart, so that they take none of the station's.
    // They are laid last: one number then says where they begin
    let rocks = if station["rocks"].is_null() { None } else { Some(regex(&station["rocks"]["mesh"])?) };
    if let Some(re) = &rocks {
        parts.sort_by_key(|(i, _)| re.is_match(&groups[*i].base));
    }

    // ---- every part everywhere it stands, on every thread ----
    let sizes: Vec<usize> = parts.iter().map(|(i, part)| part.corners.len() * groups[*i].places.iter().flatten().count()).collect();
    let total: usize = sizes.iter().sum();
    let mut rocks_from = rocks.as_ref().map(|re| parts.iter().zip(&sizes).filter(|((i, _), _)| !re.is_match(&groups[*i].base)).map(|(_, s)| s / 3).sum::<usize>());
    let mut soup = Soup { p: vec![0.0; total * 3], n: vec![0.0; total * 3], uv: vec![0.0; total * 2], surf: vec![0; total / 3] };
    {
        let mut jobs = Vec::new();
        let (mut p, mut n, mut uv, mut surf) = (&mut soup.p[..], &mut soup.n[..], &mut soup.uv[..], &mut soup.surf[..]);
        for (i, part) in &parts {
            let corners = part.corners.len();
            for m in groups[*i].places.iter().flatten() {
                let (a, b) = std::mem::take(&mut p).split_at_mut(corners * 3);
                let (c, d) = std::mem::take(&mut n).split_at_mut(corners * 3);
                let (e, g) = std::mem::take(&mut uv).split_at_mut(corners * 2);
                let (h, j) = std::mem::take(&mut surf).split_at_mut(corners / 3);
                (p, n, uv, surf) = (b, d, g, j);
                jobs.push((part, m, a, c, e, h));
            }
        }
        jobs.into_par_iter().with_min_len(8).for_each(|(part, m, p, n, uv, surf)| {
            place(part, m, p, n, uv);
            surf.fill(part.kind);
        });
    }
    // which group each stretch of the soup belongs to, for a city's ground
    let laid: Vec<(usize, usize)> = parts.iter().zip(&sizes).map(|((i, _), &size)| (*i, size)).collect();
    drop(parts);
    let push = |soup: &mut Soup, p: [f64; 3], n: [f64; 3]| {
        soup.p.extend(p);
        soup.n.extend(n);
        soup.uv.extend([0.0, 0.0]);
    };

    // `bore`: the pit's mouth in the game's own metres, turned and moved as everything else
    let pit = (!station["bore"].is_null()).then(|| {
        let v = &station["bore"];
        let q: [f64; 3] = std::array::from_fn(|i| f(&v["at"][i]));
        let q = turn.map_or(q, |t| std::array::from_fn(|r| t[r][0] * q[0] + t[r][1] * q[1] + t[r][2] * q[2]));
        bore::Bore { at: std::array::from_fn(|i| q[i] - shift[i]), radius: f(&v["radius"]), depth: f(&v["depth"]), lip: v["lip"].as_f64().unwrap_or(bore::LIP) }
    });
    let mut skinned = Value::Null;
    let mut baked: Option<(skin::Skin, i32)> = None;
    if let Some(kind) = rock {
        times.lap("read and place");
        let v = &station["skin"];
        let mut made = skin::melt(&pieces.p, v["cell"].as_f64().unwrap_or(13.0), v["tris"].as_u64().unwrap_or(40_000) as usize, v["drop"].as_f64().unwrap_or(250_000.0), v["loose"]["near"].as_f64().map(|near| skin::Loose { near, main: v["loose"]["main"].as_f64().unwrap_or(5e6) }))
            .ok_or("nothing came of the pieces to melt")?;
        skinned = json!({ "pieceTriangles": pieces.p.len() / 9, "cell": made.cell, "gridPoints": made.points, "full": made.full, "triangles": made.index.len() / 3 });
        if let Some(pit) = &pit {
            pit.cut(&made.p, &mut made.index);
            pit.cut(&made.fine.p, &mut made.fine.index);
        }
        if picture.is_some() {
            baked = Some((made, kind));
        } else {
            for &i in &made.index {
                push(&mut soup, made.p[i as usize], made.n[i as usize]);
            }
            soup.surf.extend(std::iter::repeat_n(kind, made.index.len() / 3));
        }
        times.lap("skin");
    }

    // a city's ground, through what stands on the layers that stand on it
    let built = soup.surf.len();
    let mut ground = None;
    let mut split = Split::default();
    if let Some(v) = station["split"]["edge"].as_f64() {
        split.edge = v;
    }
    if let Some(v) = station["split"]["area"].as_f64() {
        split.area = v;
    }
    if let Some(v) = station["split"]["blade"].as_f64() {
        split.blade = v;
    }
    let g = &station["ground"];
    if !g.is_null() {
        let layers: Vec<&str> = g["under"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        let mut under = Vec::new();
        let mut at = 0;
        // the parts lie in the soup one after the other, each in all its places
        for &(group, size) in &laid {
            if layers.contains(&groups[group].layer.as_str()) {
                under.extend_from_slice(&soup.p[at * 3..(at + size) * 3]);
            }
            at += size;
        }
        let made = ground::city_ground(&under, g);
        // two sorts of one snow: near the city its corners are close together, so that shadows have somewhere to land
        let mut snow = plain(hex(g["colour"].as_str().unwrap_or("")));
        snow.rough = 0.85;
        snow.ground = true;
        let open = surfaces.add(snow);
        let lawn = surfaces.add(snow);
        split.lawn = Some(lawn);
        for tri in made.index.chunks_exact(3) {
            let near = tri.iter().any(|&v| made.apart(made.at[v as usize * 3] as f64, made.at[v as usize * 3 + 1] as f64) < 500.0);
            for &v in tri {
                let v = v as usize * 3;
                push(&mut soup, std::array::from_fn(|c| made.at[v + c] as f64), std::array::from_fn(|c| made.normal[v + c] as f64));
            }
            soup.surf.push(if near { lawn } else { open });
        }
        // heights are counted from the middle of the ground, so that the map's table lies in it
        for q in soup.p.chunks_exact_mut(3) {
            q[2] -= made.base;
        }
        ground = Some(made);
    }
    // a type a game patch has emptied, or one with nothing that is drawn: nothing to build, which is no fault
    if soup.p.is_empty() && baked.is_none() {
        std::fs::create_dir_all(a.out)?;
        return Ok(json!({ "nothing": true, "gameFiles": files.read.len(), "meshesMissing": missing, "missing": gone }));
    }
    if skinned.is_null() {
        times.lap("read and place");
    }

    if let Some(pit) = &pit {
        pit.clear(&mut soup);
        let mut dark = plain(hex(station["bore"]["colour"].as_str().unwrap_or("")));
        dark.rough = 1.0;
        let kind = surfaces.add(dark);
        for tri in pit.shaft().chunks_exact(3) {
            for &(p, n) in tri {
                push(&mut soup, p, n);
            }
            soup.surf.push(kind);
        }
        // `bore.rings`: so many faint ledges further down, in `bore.ring`'s colour
        let count = station["bore"]["rings"].as_u64().unwrap_or(0).min(8) as usize;
        if count > 0 {
            let mut faint = plain(hex(station["bore"]["ring"].as_str().unwrap_or("")));
            faint.rough = 1.0;
            // `bore.shine`: they show in the shaft's own shadow too
            faint.glow = station["bore"]["shine"].as_f64().unwrap_or(0.0);
            faint.glow_colour = Some(faint.colour);
            let kind = surfaces.add(faint);
            for tri in pit.rings(count).chunks_exact(3) {
                for &p in tri {
                    push(&mut soup, p, [0.0, 0.0, 1.0]);
                }
                soup.surf.push(kind);
            }
        }
    }

    // ---- the hangars' own light and the lamps: places from the game, colours and strengths from the paint ----
    let mut lamps: Vec<[f64; 4]> = Vec::new();
    let mut hangars: Vec<[f64; 3]> = Vec::new();
    let mut hang = None;
    for (i, g) in groups.iter().enumerate() {
        if !g.base.contains("addon_hangar_canopy_a") {
            continue;
        }
        let Some(&(lo, hi)) = boxes.get(&i) else { continue };
        for m in g.places.iter().flatten() {
            let mut wlo = [f64::INFINITY; 3];
            let mut whi = [f64::NEG_INFINITY; 3];
            for k in 0..8 {
                let q = [if k & 1 != 0 { hi[0] } else { lo[0] }, if k & 2 != 0 { hi[1] } else { lo[1] }, if k & 4 != 0 { hi[2] } else { lo[2] }];
                for r in 0..3 {
                    let v = m[r][0] * q[0] + m[r][1] * q[1] + m[r][2] * q[2] + m[r][3];
                    wlo[r] = wlo[r].min(v);
                    whi[r] = whi[r].max(v);
                }
            }
            let c: [f64; 3] = std::array::from_fn(|i| (wlo[i] + whi[i]) / 2.0);
            let r = libm::hypot(c[0], c[1]);
            let outw = [c[0] / r, c[1] / r, 0.0];
            let side = [-outw[1], outw[0], 0.0];
            let far = [wlo[0], whi[0]].into_iter().flat_map(|x| [wlo[1], whi[1]].map(|y| x * outw[0] + y * outw[1])).fold(f64::NEG_INFINITY, f64::max);
            hangars.push([outw[0] * (far - 25.0), outw[1] * (far - 25.0), wlo[2] + 6.0]);
            let quad = [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]].map(|[sx, sz]: [f64; 2]| {
                [outw[0] * (far - 8.0) + side[0] * sx * 45.0, outw[1] * (far - 8.0) + side[1] * sx * 45.0, c[2] + sz * 9.0]
            });
            let kind = *hang.get_or_insert_with(|| {
                let h = &family["glow"]["hangar"];
                let mut s = plain([0.02, 0.02, 0.02]);
                s.glow = f(&h["panel"]);
                s.glow_colour = Some(hex(h["colour"].as_str().unwrap_or("")));
                surfaces.add(s)
            });
            for tri in [[0, 1, 2], [0, 2, 3]] {
                for k in tri {
                    push(&mut soup, quad[k], outw);
                }
                soup.surf.push(kind);
            }
            lamps.push([outw[0] * (far + 6.0), outw[1] * (far + 6.0), c[2], 0.0]);
            for s in [-1.0, 1.0] {
                lamps.push([outw[0] * (far + 6.0) + side[0] * s * 70.0, outw[1] * (far + 6.0) + side[1] * s * 70.0, whi[2] + 4.0, 1.0]);
            }
        }
    }
    // `floors`: a plain plate of our own inside the frames of hangars that stand open, which are holes from above
    let floors = &station["floors"];
    if !floors.is_null() {
        let which = regex(&floors["mesh"])?;
        let mut paint = plain(hex(floors["colour"].as_str().unwrap_or("")));
        paint.rough = 0.9;
        let mut kind = None;
        let (share, level) = (floors["share"].as_f64().unwrap_or(0.8), floors["level"].as_f64().unwrap_or(0.3));
        for (i, g) in groups.iter().enumerate() {
            let Some(&(lo, hi)) = boxes.get(&i) else { continue };
            if !which.is_match(&g.base) || left(&g.base) {
                continue;
            }
            let kind = *kind.get_or_insert_with(|| surfaces.add(paint));
            for m in g.places.iter().flatten() {
                for (p, n) in plate(lo, hi, share, level, m) {
                    push(&mut soup, p, n);
                }
                soup.surf.extend([kind, kind]);
            }
        }
    }
    let beacon = Regex::new(r"secdock_beacon_[a-z](_lamp)?\.cgfm$").unwrap();
    for (_, path, m) in &rows {
        if beacon.is_match(path) {
            lamps.push([m[0][3], m[1][3], m[2][3], 0.0]);
        }
    }
    // `skin.lamps`: as on the map's own bodies; every fifth also throws its amber on the rock
    let rule = &station["skin"]["lamps"];
    let mut glows: Vec<[f64; 3]> = Vec::new();
    if baked.is_some() && !rule.is_null() {
        let made = lamps::place(rule, rows.iter().map(|(_, path, m)| (*path, [m[0][3], m[1][3], m[2][3]])), &soup.p)?;
        // `skin.glowEvery`, `skin.glowLift`: which of them, and how far above itself each one's light stands (a skin of
        // coarse rock swallows a lamp that sits close to it)
        let every = station["skin"]["glowEvery"].as_u64().unwrap_or(5).max(1) as usize;
        let lift = station["skin"]["glowLift"].as_f64().unwrap_or(24.0);
        glows = made.iter().step_by(every).map(|l| [l[0], l[1], l[2] + lift]).collect();
        lamps.extend(made);
    }
    // the bore's own ring of amber, every fourth throwing its light on the rock round it
    if let Some(pit) = &pit {
        let count = station["bore"]["lamps"].as_u64().unwrap_or(0).min(100) as usize;
        for (i, at) in pit.rim(count).enumerate() {
            lamps.push([at[0], at[1], at[2] + 4.0, 0.0]);
            if i % 4 == 0 {
                // out over the rock, not the hole
                let out = |i: usize| at[i] + (at[i] - pit.at[i]) * 0.12;
                glows.push([out(0), out(1), at[2] + station["skin"]["glowLift"].as_f64().unwrap_or(30.0)]);
            }
        }
    }
    let own = out::own_lamps(a, &station, &family, &mut files, &soup.p, shift, ground.as_ref().map_or(0.0, |g| g.base), turn.as_ref())?;

    // ---- how open each corner is and what light reaches it ----
    let l = &family["light"];
    let rays = station["shadows"]["rays"].as_u64().unwrap_or(32) as usize;
    let sun = direction(f(&l["sun"]["az"]), f(&l["sun"]["el"]));
    // the baked skin is bright and dark by itself: it throws shadows and counts for the frame, but is never halved
    let tree = match &baked {
        None => Bvh::new(&soup.p),
        Some((made, _)) => {
            let mut all = soup.p.clone();
            all.extend(made.index.iter().flat_map(|&i| made.p[i as usize]));
            Bvh::new(&all)
        }
    };
    times.lap("ray tree");
    // the rays of the heights and of the place of "you are here" go against what stands there, before it is halved
    let radius = station["radius"].as_f64().filter(|&r| r != 0.0);
    let mut outer = out::outer_rays(&tree, radius);
    // `spot`: where "you are here" stands, in the game's own metres
    if let Some([x, y]) = station["spot"].as_array().map(Vec::as_slice) {
        let q = [f(x), f(y), 0.0];
        let q = turn.map_or(q, |t| std::array::from_fn(|r| t[r][0] * q[0] + t[r][1] * q[1] + t[r][2] * q[2]));
        outer.stand(&tree, [q[0] - shift[0], q[1] - shift[1]]);
    }
    let lit = Light::new(
        f(&l["sun"]["az"]),
        f(&l["sun"]["el"]),
        rays,
        station["shadows"]["suns"].as_u64().unwrap_or(7) as usize,
        station["shadows"]["grain"].as_f64().unwrap_or(3.0),
        split,
    );
    if rays > 0 {
        match rocks_from {
            // halved in two goes, so that where the rocks begin is known afterwards
            Some(at) => {
                let tail = soup.split_off(at);
                soup = refine(&tree, &lit, &soup);
                rocks_from = Some(soup.surf.len());
                soup.append(refine(&tree, &lit, &tail));
            }
            None => soup = refine(&tree, &lit, &soup),
        }
    }
    times.lap("halve");
    let mut rock_sheet = None;
    if let (Some((made, kind)), Some(size)) = (baked, picture) {
        let others = Bvh::new(&soup.p);
        let unwrapped = sheet::unwrap(&made, size);
        let v = &station["skin"]["sun"];
        let mut lights = sheet::baked_lights(v["az"].as_f64().unwrap_or(38.0), v["el"].as_f64().unwrap_or(22.0));
        // `skin.fill`: the weak lights and the sky, so many times as strong
        lights.soften(station["skin"]["fill"].as_f64().unwrap_or(1.0), station["skin"]["blue"].as_f64().unwrap_or(0.3));
        // `skin.tint`: red, green and blue of the finished rock, each times this
        lights.tint = std::array::from_fn(|i| station["skin"]["tint"][i].as_f64().unwrap_or(1.0));
        // `skin.glow`: what the lamps throw on the rock, so many times as strong
        let glow = sheet::GLOW * station["skin"]["glow"].as_f64().unwrap_or(1.0);
        // `skin.cracks`, `skin.hard`: how sharp the rock looks
        lights.cracks = station["skin"]["cracks"].as_f64().unwrap_or(lights.cracks);
        lights.shade = station["skin"]["shade"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
        lights.hard = station["skin"]["hard"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
        // `skin.pale`, `skin.crevice`: less bright speckle, darker cracks in the body
        lights.pale = station["skin"]["pale"].as_f64().unwrap_or(lights.pale).max(0.4);
        lights.crevice = station["skin"]["crevice"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
        // `skin.glowReach`: metres a lamp's light is looked for
        lights.reach = station["skin"]["glowReach"].as_f64().unwrap_or(sheet::LAMP_REACH);
        lights.points = glows.iter().map(|&at| (at, sheet::AMBER.map(|v| v * glow))).collect();
        let gain = station["skin"]["gain"].as_f64().unwrap_or(sheet::GAIN);
        let drawn = sheet::paint(&made, &unwrapped, &pieces, &others, &lights, size, gain);
        rock_sheet = Some((soup.surf.len(), drawn));
        for &i in &unwrapped.index {
            let v = unwrapped.vertex[i as usize] as usize;
            soup.p.extend(made.p[v]);
            soup.n.extend(made.n[v]);
            soup.uv.extend(unwrapped.uv[i as usize].map(|q| q * out::UV_STEPS));
        }
        soup.surf.extend(std::iter::repeat_n(kind, unwrapped.index.len() / 3));
        times.lap("sheet");
    }
    drop(pieces);
    let (index, corners) = join(&soup);
    times.lap("join");
    let shade = shade(&tree, &lit, &soup, &corners, &hangars, f(&family["glow"]["hangar"]["power"]));
    drop(tree);
    times.lap("occlusion");

    let done = out::Done {
        a,
        station: &station,
        family: &family,
        soup,
        index,
        corners,
        shade,
        surfaces,
        ground,
        built,
        rocks_from,
        lamps,
        own,
        sun,
        outer,
        ring,
        rock: rock_sheet,
        crumbs: (loose_rocks, shapes),
        scatter: station["skin"]["scatter"].as_u64().unwrap_or(0).min(60) as usize,
        grow: station["skin"]["grow"].as_f64().unwrap_or(1.0),
    };
    let (files_written, mut report) = out::write(done, &mut times)?;
    report["seconds"] = Value::Object(times.all);
    report["total"] = json!(start.elapsed().as_millis() as f64 / 1000.0);
    report["gameFiles"] = json!(files.read.len());
    report["gameMB"] = json!((files.read.values().sum::<usize>() as f64 / 1e5).round() / 10.0);
    report["meshesMissing"] = json!(missing);
    report["missing"] = json!(gone);
    report["occlusionRays"] = json!(rays);
    report["kB"] = Value::Object(files_written);
    if !skinned.is_null() {
        report["skin"] = skinned;
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::{Args, STEPS, far_middle, known, ring_of, run, shift_of, step_line, turned};
    use serde_json::json;

    #[test]
    fn a_step_line_starts_the_way_the_app_reads_it() {
        assert_eq!(step_line(2), format!("{{\"event\":\"step\",\"done\":2,\"total\":{STEPS}}}"));
    }

    fn at(x: f64) -> [[f64; 4]; 3] {
        [[1.0, 0.0, 0.0, x], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0]]
    }

    #[test]
    fn with_nothing_to_paint_it_says_so_and_writes_no_files() {
        let dir = std::env::temp_dir().join(format!("voidlog-nothing-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("cache")).unwrap();
        let write = |name: &str, text: &str| std::fs::write(dir.join(name), text).unwrap();
        write("empty.json", r#"{"family":"a"}"#);
        write("family-a.json", r#"{"paletteBy":[]}"#);
        write("placements.json", "[]");
        write("cache/mtlmap.json", "{}");
        let (cache, placements, out) = (dir.join("cache"), dir.join("placements.json"), dir.join("out"));
        let report = run(&Args { paint: &dir, id: "empty", placements: &placements, cache: &cache, out: &out }).unwrap();
        assert_eq!(report["nothing"], json!(true));
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 0);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_setting_it_does_not_know_stops_the_build() {
        assert!(known(&json!({ "family": "a", "turn": [], "surfaces": [{ "mesh": "*", "stone": true }] })).is_ok());
        assert!(known(&json!({ "tilt": 1 })).unwrap_err().to_string().starts_with("needs a newer app"));
        assert!(known(&json!({ "surfaces": [{ "mesh": "*", "gloss": 1 }] })).unwrap_err().to_string().ends_with("surfaces.gloss"));
        assert!(known(&json!({ "leaveOut": ["a", { "mesh": "a", "beyond": 1 }] })).is_err());
    }

    #[test]
    fn a_station_is_moved_to_its_middle_across_and_up() {
        assert_eq!(shift_of(&json!({}), [0.0; 3]), [0.0; 3]);
        assert_eq!(shift_of(&json!({ "centre": [1.0, -2.0] }), [10.0, 20.0, 30.0]), [11.0, 18.0, 30.0]);
        assert_eq!(shift_of(&json!({ "centre": [1.0, -2.0], "centreZ": -147.0 }), [0.0; 3]), [1.0, -2.0, -147.0]);
        assert!(known(&json!({ "centreZ": -147, "gameLamps": true })).is_ok());
    }

    #[test]
    fn a_floor_lies_inside_its_frame_and_looks_up() {
        let m = [[1.0, 0.0, 0.0, 100.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 10.0]];
        let got = super::plate([-10.0, -20.0, 0.0], [10.0, 20.0, 8.0], 0.5, 0.25, &m);
        assert_eq!(got.len(), 6);
        assert!(got.iter().all(|(p, n)| (p[0] - 100.0).abs() == 5.0 && p[1].abs() == 10.0 && p[2] == 12.0 && *n == [0.0, 0.0, 1.0]));
        assert!(known(&json!({ "floors": {} })).is_ok());
    }

    #[test]
    fn a_turned_station_keeps_its_length_and_its_ring_has_a_middle() {
        let t = [[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]];
        let m = turned(&t, &[[1.0, 0.0, 0.0, 1.0], [0.0, 1.0, 0.0, 2.0], [0.0, 0.0, 1.0, 3.0]]);
        assert_eq!([m[0][3], m[1][3], m[2][3]], [1.0, 3.0, -2.0]);
        assert_eq!(ring_of(&[[-2.0, 0.0, 0.0], [2.0, 0.0, 0.0]]), Some(([0.0; 3], 2.0)));
        assert_eq!(ring_of(&[]), None);
    }

    #[test]
    fn only_a_container_far_from_its_origin_is_moved() {
        assert_eq!(far_middle([at(10.0), at(20.0), at(3000.0)].into_iter()), [0.0; 3]);
        assert_eq!(far_middle([at(17e6), at(17e6 + 5.0), at(17e6 + 90.0)].into_iter()), [17e6 + 5.0, 0.0, 0.0]);
    }
}
