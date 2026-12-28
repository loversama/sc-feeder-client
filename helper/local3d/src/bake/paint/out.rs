//! From the lit triangles to what the map loads: three levels of the mesh, the heights, the pictures from above and the
//! sheet, in the format of `utils/starmap/bodies/format.ts`.

use super::super::bvh::{Bvh, Want};
use super::super::js::{byte, cos, exp, round, sin};
use super::super::light::{Soup, direction};
use super::ground::Ground;
use super::input::{Files, Picture, encode_png, resize};
use super::mesh;
use super::surfaces::{ACROSS, CELL, Surface, Surfaces, hex, srgb};
use super::{Args, Times};
use crate::R;
use rayon::prelude::*;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

const GRID: usize = 32;
/// A baked skin's picture spots lie in the soup as this many steps across its picture, so that corners are told apart.
pub const UV_STEPS: f64 = 4096.0;

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}
fn three(v: &Value) -> [f64; 3] {
    std::array::from_fn(|i| f(&v[i]))
}
fn shown_rgb(s: &str) -> [f64; 3] {
    [1, 3, 5].map(|i| s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).map_or(f64::NAN, f64::from))
}

/// One of the station's own lamps.
pub struct Lamp {
    at: [f64; 3],
    colour: [f64; 3],
    shown: String,
    power: f64,
    tint: f64,
    reach: f64,
}

/// Places and colours from the game (`lamps.json` beside the placements: [x, y, z, r, g, b]), which kinds are drawn and
/// how strong from the paint. A lamp whose mount isn't drawn would hang in empty space.
pub fn own_lamps(a: &Args, station: &Value, family: &Value, files: &mut Files, p: &[f64], shift: [f64; 3], base: f64, turn: Option<&[[f64; 3]; 3]>) -> R<Vec<Lamp>> {
    let paint = if station["lamps"].is_null() { &family["lamps"] } else { &station["lamps"] };
    let file = a.placements.with_file_name("lamps.json");
    let mut own = Vec::new();
    if paint.is_null() || !file.exists() {
        return Ok(own);
    }
    let kind_of = |r: f64, g: f64, b: f64| {
        let hi = r.max(g).max(b);
        let d = hi - r.min(g).min(b);
        if d < hi * 0.2 {
            return "white";
        }
        let h = 60.0 * (((if hi == r { (g - b) / d } else if hi == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 }) + 6.0) % 6.0);
        if h < 15.0 || h > 330.0 { "red" } else if h < 60.0 { "warm" } else if h < 160.0 { "green" } else if h < 205.0 { "cyan" } else if h < 265.0 { "blue" } else { "violet" }
    };
    let mut taken = HashSet::new();
    let apart = paint["apart"].as_f64().unwrap_or(5.0);
    let list: Value = serde_json::from_slice(&files.bytes(&file)?)?;
    for row in list.as_array().into_iter().flatten() {
        let name = kind_of(f(&row[3]), f(&row[4]), f(&row[5]));
        let kind = &paint["kinds"][name];
        if kind.is_null() {
            continue;
        }
        let q = [f(&row[0]), f(&row[1]), f(&row[2])];
        let q = turn.map_or(q, |t| std::array::from_fn(|r| t[r][0] * q[0] + t[r][1] * q[1] + t[r][2] * q[2]));
        let mut at = [q[0] - shift[0], q[1] - shift[1], q[2] - shift[2]];
        if !taken.insert((name, at.map(|v| round(v / apart)))) {
            continue;
        }
        at[2] -= base;
        let colour = kind["colour"].as_str().unwrap_or("");
        own.push(Lamp {
            at,
            colour: hex(colour),
            shown: colour.to_string(),
            power: kind["power"].as_f64().unwrap_or(1.0),
            tint: kind["tint"].as_f64().or(paint["tint"].as_f64()).unwrap_or(0.6),
            reach: kind["reach"].as_f64().or(paint["reach"].as_f64()).unwrap_or(30.0),
        });
    }
    const MOUNT: f64 = 14.0;
    let cell = |x: i64, y: i64, z: i64| ((x + 2048) * 4096 + (y + 2048)) * 4096 + z + 2048;
    if !own.is_empty() {
        let drawn: HashSet<i64> = p.chunks_exact(3).map(|q| cell((q[0] / MOUNT).floor() as i64, (q[1] / MOUNT).floor() as i64, (q[2] / MOUNT).floor() as i64)).collect();
        own.retain(|l| {
            let [a, b, c] = l.at.map(|v| (v / MOUNT).floor() as i64);
            (-1..=1).any(|x| (-1..=1).any(|y| (-1..=1).any(|z| drawn.contains(&cell(a + x, b + y, c + z)))))
        });
    }
    Ok(own)
}

/// The rays that are not about light: how far out the surface is in every direction, and where "you are here" stands.
pub struct Outer {
    far: Vec<f64>,
    spot: Option<[f64; 3]>,
}

impl Outer {
    /// A station's own "you are here": on top of whatever stands at this place.
    pub fn stand(&mut self, tree: &Bvh, [x, y]: [f64; 2]) {
        let t = tree.ray([x, y, 1e5], [0.0, 0.0, -1.0], 2e5, Want::Nearest);
        if t > 0.0 {
            self.spot = Some([x, y, 1e5 - t]);
        }
    }
}

pub fn outer_rays(tree: &Bvh, radius: Option<f64>) -> Outer {
    let far = (0..6 * GRID * GRID)
        .into_par_iter()
        .map(|k| {
            let (face, j, i) = (k / (GRID * GRID), k / GRID % GRID, k % GRID);
            let mut d = [0.0; 3];
            let m = face >> 1;
            d[m] = if face % 2 == 1 { -1.0 } else { 1.0 };
            d[(m + 1) % 3] = (i as f64 / (GRID - 1) as f64) * 2.0 - 1.0;
            d[(m + 2) % 3] = (j as f64 / (GRID - 1) as f64) * 2.0 - 1.0;
            let l = super::super::js::hypot(d);
            tree.ray([0.0, 0.0, 0.0], [d[0] / l, -d[2] / l, d[1] / l], 1e6, Want::Farthest)
        })
        .collect();
    let mut spot = None;
    let mut r = radius.map_or(1500.0, |v| v * 0.6);
    while r > if radius.is_some() { 0.0 } else { 900.0 } {
        let (x, y) = (r * cos((-25.0 * PI) / 180.0), r * sin((-25.0 * PI) / 180.0));
        let t = tree.ray([x, y, 400.0], [0.0, 0.0, -1.0], 1e5, Want::Nearest);
        if t > 0.0 && 400.0 - t > -150.0 {
            spot = Some([x, y, 400.0 - t]);
            break;
        }
        r -= if radius.is_some() { 20.0 } else { 50.0 };
    }
    Outer { far, spot }
}

pub struct Done<'a> {
    pub a: &'a Args<'a>,
    pub station: &'a Value,
    pub family: &'a Value,
    pub soup: Soup,
    pub index: Vec<u32>,
    /// each corner's first vertex and triangle
    pub corners: Vec<[u32; 2]>,
    /// open, star, hangar light side by side
    pub shade: Vec<f32>,
    pub surfaces: Surfaces<'a>,
    pub ground: Option<Ground>,
    /// triangles before any ground: the frame is taken from these
    pub built: usize,
    /// the first triangle of the paint file's `rocks`, which are all behind the station's
    pub rocks_from: Option<usize>,
    pub lamps: Vec<[f64; 4]>,
    pub own: Vec<Lamp>,
    pub sun: [f64; 3],
    /// the drill ring's middle and size, in the frame everything is placed in
    pub ring: Option<([f64; 3], f64)>,
    pub outer: Outer,
    /// a melted rock with its own baked picture: the soup's triangles from here on, and the picture
    pub rock: Option<(usize, Picture)>,
    /// the loose rocks round a baked one, and their shapes
    pub crumbs: (Vec<super::crumbs::Crumb>, Vec<super::crumbs::Shape>),
    /// and so many more that drift just clear of the body
    pub scatter: usize,
    /// those drifting ones so many times as large
    pub grow: f64,
}

/// One corner as the map gets it.
#[derive(Clone, Copy)]
struct Near {
    p: [f64; 3],
    n: [f64; 3],
    uv: [f64; 2],
    s: Surface,
    tint: Option<[f64; 3]>,
    open: f64,
    lit: f64,
    warm: f64,
    cast: f64,
    flat: bool,
}

struct Mesh {
    info: Value,
    v: Vec<u8>,
    t: Vec<u8>,
}

/// One corner, 32 bytes: place (3 x int16), picture cell, flags; normal (3 x int8); glow colour and strength / 32;
/// paint and how open it is; picture spot (2 x float32); star reaches it, rough, metal, hangar light. A city has no
/// hangar light: on the snow `warm` is how far it has run out and `metal` the sun's shadow, on everything else `warm`
/// is the shadow.
fn paint_mesh(corners: &[Near], mut idx: Vec<u32>, ext: f64, city: bool) -> Mesh {
    const STRIDE: usize = 32;
    let (remap, unique) = mesh::reorder(&mut idx);
    let mut bytes = vec![0u8; unique * STRIDE];
    for (i, c) in corners.iter().enumerate() {
        let Some(&to) = remap.get(i) else { break };
        if to == u32::MAX {
            continue;
        }
        let b = &mut bytes[to as usize * STRIDE..(to as usize + 1) * STRIDE];
        let s = &c.s;
        for j in 0..3 {
            b[j * 2..j * 2 + 2].copy_from_slice(&(round((c.p[j] / ext) * 32767.0) as i16).to_le_bytes());
        }
        b[6] = s.tile as u8;
        b[7] = [(s.wear, 1u8), (s.glow_by_texture, 2), (c.flat, 4), (s.stone, 8), (s.windows, 16), (s.night_only, 32), (s.ground, 64)]
            .iter()
            .filter(|(on, _)| *on)
            .map(|(_, bit)| bit)
            .sum();
        for j in 0..3 {
            b[8 + j] = round(c.n[j] * 127.0) as i8 as u8;
        }
        let most_of = |t: [f64; 3]| t[0].max(t[1]).max(t[2]);
        let most = c.tint.map_or(0.0, |t| most_of(t).min(7.9));
        let glow_colour = match c.tint {
            Some(t) if most != 0.0 => t.map(|q| q / most_of(t)),
            _ => s.glow_colour.unwrap_or([1.0, 1.0, 1.0]),
        };
        for j in 0..3 {
            b[12 + j] = byte(srgb(glow_colour[j]) * 255.0);
        }
        b[15] = byte(if most != 0.0 { most } else { s.glow } * 32.0);
        for j in 0..3 {
            b[16 + j] = byte(srgb(s.colour[j].clamp(0.0, 1.0)) * 255.0);
        }
        b[19] = byte(c.open * 255.0);
        b[20..24].copy_from_slice(&(c.uv[0] as f32).to_le_bytes());
        b[24..28].copy_from_slice(&(c.uv[1] as f32).to_le_bytes());
        b[28] = byte(c.lit * 255.0);
        b[29] = byte(s.rough * 255.0);
        b[30] = byte(if city && s.ground { c.cast } else { s.metal } * 255.0);
        b[31] = byte(if city && !s.ground { c.cast } else { c.warm }.sqrt() * 64.0);
    }
    Mesh {
        info: json!({ "verts": unique, "stride": STRIDE, "count": idx.len(), "scale": ext, "has": "paint" }),
        v: mesh::encode_vertices(&bytes, unique, STRIDE),
        t: mesh::encode_indices(&idx),
    }
}

/// A baked rock, 12 bytes a corner: place (3 x int16, one spare), then its spot on the picture (2 x uint16), or with
/// `sheet` the colour there (rgba). The map draws both as they are, like the bodies it hosts.
fn rock_mesh(corners: &[Near], mut idx: Vec<u32>, ext: f64, sheet: Option<&Picture>) -> Mesh {
    const STRIDE: usize = 12;
    let (remap, unique) = mesh::reorder(&mut idx);
    let mut bytes = vec![0u8; unique * STRIDE];
    for (i, c) in corners.iter().enumerate() {
        let Some(&to) = remap.get(i) else { break };
        if to == u32::MAX {
            continue;
        }
        let b = &mut bytes[to as usize * STRIDE..(to as usize + 1) * STRIDE];
        for j in 0..3 {
            b[j * 2..j * 2 + 2].copy_from_slice(&(round((c.p[j] / ext) * 32767.0) as i16).to_le_bytes());
        }
        let uv = c.uv.map(|v| (v / UV_STEPS).clamp(0.0, 1.0));
        match sheet {
            None => {
                for k in 0..2 {
                    b[8 + k * 2..10 + k * 2].copy_from_slice(&(round(uv[k] * 65535.0) as u16).to_le_bytes());
                }
            }
            Some(picture) => {
                let colour = super::sheet::sample(picture, uv);
                for k in 0..3 {
                    b[8 + k] = byte(colour[k] * 255.0);
                }
                b[11] = 255;
            }
        }
    }
    Mesh {
        info: json!({ "verts": unique, "stride": STRIDE, "count": idx.len(), "scale": ext, "has": if sheet.is_some() { "colour" } else { "uv" } }),
        v: mesh::encode_vertices(&bytes, unique, STRIDE),
        t: mesh::encode_indices(&idx),
    }
}

/// A loose rock's shape: place only (3 x int16, one spare); the map lights it by its faces.
fn shape_mesh(corners: &[[f64; 3]], mut idx: Vec<u32>) -> Mesh {
    const EXT: f64 = 1.001;
    let (remap, unique) = mesh::reorder(&mut idx);
    let mut bytes = vec![0u8; unique * 8];
    for (i, c) in corners.iter().enumerate() {
        let Some(&to) = remap.get(i) else { break };
        if to == u32::MAX {
            continue;
        }
        for j in 0..3 {
            bytes[to as usize * 8 + j * 2..to as usize * 8 + j * 2 + 2].copy_from_slice(&(round((c[j] / EXT) * 32767.0) as i16).to_le_bytes());
        }
    }
    Mesh { info: json!({ "verts": unique, "stride": 8, "count": idx.len(), "scale": EXT, "has": "none" }), v: mesh::encode_vertices(&bytes, unique, 8), t: mesh::encode_indices(&idx) }
}

/// A coarse level: the same corners, welded by place and thinned.
/// The average of a picture's cell on the sheet, as the factor on the paint it stands for.
fn cell_mean(atlas: &[f32], tile: usize) -> [f64; 3] {
    let (cx, cy) = ((tile - 1) % ACROSS * CELL, (tile - 1) / ACROSS * CELL);
    let mut sum = [0.0f64; 3];
    for y in 0..CELL {
        for x in 0..CELL {
            let o = ((cy + y) * CELL * ACROSS + cx + x) * 3;
            for c in 0..3 {
                sum[c] += atlas[o + c] as f64;
            }
        }
    }
    sum.map(|v| v * 2.0 / (CELL * CELL) as f64)
}

/// `pictures`: the sheet, when the paint file asks for `farPicture`. `error`: the paint file's `farError`, how far (as
/// part of the model's size) the careful thinning may move a surface before the coarse one takes over.
fn thin(near: &[Near], index: &[u32], target: usize, pictures: Option<&[f32]>, error: Option<f32>) -> (Vec<Near>, Vec<u32>) {
    // a small station can have fewer triangles than the level asks for
    let target = target.min(index.len() / 3);
    let mut at: HashMap<[i64; 3], u32> = HashMap::new();
    let mut rep: Vec<u32> = Vec::new();
    let mut pos: Vec<f32> = Vec::new();
    let weld: Vec<u32> = index
        .iter()
        .map(|&i| {
            let c = &near[i as usize];
            *at.entry(c.p.map(|q| round(q * 2000.0))).or_insert_with(|| {
                rep.push(i);
                pos.extend(c.p.map(|q| q as f32));
                rep.len() as u32 - 1
            })
        })
        .collect();
    // Prune
    // A large error lets big roofs fold in while small parts keep their triangles. With `farError` the careful step
    // stops early and the coarse one, which keeps the outline, does the rest, down to the asked number.
    let mut out = mesh::simplify(&weld, &pos, target * 3, error.unwrap_or(0.03), 8);
    if out.len() > target * if error.is_some() { 3 } else { 4 } {
        out = mesh::simplify_sloppy(&out, &pos, target * 3, 0.05);
    }
    let mut used: HashMap<u32, u32> = HashMap::new();
    let mut corners = Vec::new();
    let idx = out
        .iter()
        .map(|&k| {
            *used.entry(k).or_insert_with(|| {
                let mut c = near[rep[k as usize] as usize];
                if c.s.tile != 0 {
                    // the picture is left out from here on. With `farPicture` its average stays on the paint, or a
                    // dark floor turns grey further away. Windows keep the bare colour, which they show at night
                    if let Some(atlas) = pictures.filter(|_| !c.s.windows) {
                        let mean = cell_mean(atlas, c.s.tile);
                        c.s.colour = std::array::from_fn(|j| c.s.colour[j] * mean[j]);
                    }
                    c.s.tile = 0;
                    if c.s.glow_by_texture {
                        c.s.glow = 0.0;
                    }
                    c.s.glow_by_texture = false;
                }
                c.flat = true;
                corners.push(c);
                corners.len() as u32 - 1
            })
        })
        .collect();
    (corners, idx)
}

/// The station and its rocks thinned each to their own number, one behind the other. `rocks`: the first triangle that
/// is a rock, and how many the rocks get.
fn level(near: &[Near], index: &[u32], target: usize, rocks: Option<(usize, usize)>, pictures: Option<&[f32]>, error: Option<f32>) -> (Vec<Near>, Vec<u32>) {
    let Some((from, own)) = rocks else { return thin(near, index, target, pictures, error) };
    let (station, rock) = index.split_at(from * 3);
    let (mut corners, mut idx) = thin(near, station, target, pictures, error);
    let (more, those) = thin(near, rock, own, pictures, error);
    let base = corners.len() as u32;
    idx.extend(those.into_iter().map(|i| i + base));
    corners.extend(more);
    (corners, idx)
}

/// The star, the fill, the planet and the sky of one of the paint file's lights.
struct Sky {
    sun: [f64; 3],
    sun_colour: [f64; 3],
    sun_power: f64,
    fill: [f64; 3],
    fill_colour: [f64; 3],
    fill_power: f64,
    planet_colour: [f64; 3],
    planet_power: f64,
    sky_colour: [f64; 3],
    sky_power: f64,
    exposure: f64,
    hangar: [f64; 3],
    night: bool,
}

impl Sky {
    fn new(l: &Value, hangar: [f64; 3], night: bool) -> Sky {
        Sky {
            sun: direction(f(&l["sun"]["az"]), f(&l["sun"]["el"])),
            sun_colour: three(&l["sun"]["colour"]),
            sun_power: f(&l["sun"]["power"]),
            fill: direction(f(&l["fill"]["az"]), f(&l["fill"]["el"])),
            fill_colour: three(&l["fill"]["colour"]),
            fill_power: f(&l["fill"]["power"]),
            planet_colour: three(&l["planet"]["colour"]),
            planet_power: f(&l["planet"]["power"]),
            sky_colour: three(&l["sky"]["colour"]),
            sky_power: f(&l["sky"]["power"]),
            exposure: f(&l["exposure"]),
            hangar,
            night,
        }
    }
    fn tone(&self, v: f64) -> f64 {
        let mut x = (v * self.exposure).max(0.0);
        if x >= 0.6 {
            x = 0.6 + 0.4 * (1.0 - exp(-(x - 0.6) / 0.4));
        }
        srgb(x)
    }
}

fn fract(v: f64) -> f64 {
    v - v.floor()
}
fn hash(x: f64, y: f64, z: f64) -> f64 {
    fract(sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453)
}
fn noise(x: f64, y: f64, z: f64) -> f64 {
    let (i, j, k) = (x.floor(), y.floor(), z.floor());
    let e = |f: f64| f * f * (3.0 - 2.0 * f);
    let (a, b, c) = (e(x - i), e(y - j), e(z - k));
    let mix = |p: f64, q: f64, t: f64| p + (q - p) * t;
    mix(
        mix(mix(hash(i, j, k), hash(i + 1.0, j, k), a), mix(hash(i, j + 1.0, k), hash(i + 1.0, j + 1.0, k), a), b),
        mix(mix(hash(i, j, k + 1.0), hash(i + 1.0, j, k + 1.0), a), mix(hash(i, j + 1.0, k + 1.0), hash(i + 1.0, j + 1.0, k + 1.0), a), b),
        c,
    )
}
fn step(a: f64, b: f64, v: f64) -> f64 {
    let t = ((v - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
/// Our own stone (no game picture), the same noise as the map's shader: place in metres -> linear colour.
fn stone(dark: [f64; 3], pale: [f64; 3], p: [f64; 3], open: f64) -> [f64; 3] {
    // the star is strong: scaled so that a lit face reads as these colours, not as chalk
    const STONE: f64 = 0.5;
    let at = |w: f64| noise(p[0] / w, p[1] / w, p[2] / w);
    let t = step(0.3, 0.7, at(55.0) * 0.5 + at(17.0) * 0.3 + at(5.0) * 0.2);
    let blue = step(0.45, 0.75, at(90.0));
    let shade = (0.5 + 0.5 * step(0.1, 0.75, open)) * (0.8 + 0.4 * at(9.0));
    std::array::from_fn(|i| (dark[i] + (pale[i] - dark[i]) * t) * (1.0 + [-0.05, 0.0, 0.06][i] * blue) * shade * STONE)
}

/// A warm lamp's colour in a picture.
const WARM: &str = "#ffb050";

struct Painting<'a> {
    soup: &'a Soup,
    index: &'a [u32],
    near: &'a [Near],
    kinds: &'a [Surface],
    atlas: &'a [f32],
    own: &'a [Lamp],
    /// with a baked rock the plain lamps are in the picture too, as on the map's own bodies
    dots: &'a [Lamp],
    half: f64,
    /// a city's picture runs out in a soft round
    round: bool,
    snow: [f64; 3],
    rock: Option<&'a (usize, Picture)>,
    /// metres a lamp's dot is across at least, and the warm pool round each warm lamp: metres and strength
    dot: f64,
    pool: Option<(f64, f64)>,
    /// the lit parts of the baked rock, so many times as bright from above
    top: f64,
}

impl Painting<'_> {
    /// The picture from above, lit here by the same rules as the map's shader. `by_day` is false for the night picture.
    fn above(&self, size: usize, sky: &Sky) -> Picture {
        let w = size;
        let at = |v: usize| [((self.soup.p[v * 3] / self.half + 1.0) / 2.0) * w as f64, ((1.0 - self.soup.p[v * 3 + 1] / self.half) / 2.0) * w as f64, self.soup.p[v * 3 + 2]];
        // bands of rows, each drawn on its own with the triangles that reach into it, in their order
        const BAND: usize = 32;
        let mut bands: Vec<Vec<u32>> = vec![Vec::new(); w.div_ceil(BAND)];
        for t in 0..self.soup.surf.len() {
            let [a, b, c] = [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)];
            let top = a[1].min(b[1]).min(c[1]).floor().max(0.0);
            let bottom = a[1].max(b[1]).max(c[1]).ceil().min(w as f64 - 1.0);
            if top <= bottom {
                for band in top as usize / BAND..=bottom as usize / BAND {
                    bands[band].push(t as u32);
                }
            }
        }
        let (dark, pale) = (hex("#3c434f"), hex("#606a7a"));
        let planet = {
            let d: [f64; 3] = [0.15, 0.1, -1.0];
            let l = super::super::js::hypot(d);
            d.map(|v| v / l)
        };
        let day = !sky.night;
        let mut px = vec![0u8; w * w * 4];
        let mut depth_of = vec![f32::NEG_INFINITY; w * w];
        px.par_chunks_mut(BAND * w * 4).zip(depth_of.par_chunks_mut(BAND * w)).zip(&bands).enumerate().for_each(|(band, ((px, z), tris))| {
            let first = band * BAND;
            let last = (first + z.len() / w - 1) as f64;
            for &t in tris {
                let t = t as usize;
                let [a, b, c] = [at(t * 3), at(t * 3 + 1), at(t * 3 + 2)];
                let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
                if !(area != 0.0 && !area.is_nan()) {
                    continue;
                }
                let s = &self.kinds[self.soup.surf[t] as usize];
                let corners = [0, 1, 2].map(|k| &self.near[self.index[t * 3 + k] as usize]);
                let top = a[1].min(b[1]).min(c[1]).floor().max(first as f64);
                let bottom = a[1].max(b[1]).max(c[1]).ceil().min(last);
                let left = a[0].min(b[0]).min(c[0]).floor().max(0.0);
                let right = a[0].max(b[0]).max(c[0]).ceil().min(w as f64 - 1.0);
                let mut y = top;
                while y <= bottom {
                    let mut x = left;
                    while x <= right {
                        let u = ((b[0] - x - 0.5) * (c[1] - y - 0.5) - (b[1] - y - 0.5) * (c[0] - x - 0.5)) / area;
                        let v = ((c[0] - x - 0.5) * (a[1] - y - 0.5) - (c[1] - y - 0.5) * (a[0] - x - 0.5)) / area;
                        let q = 1.0 - u - v;
                        let (px_x, px_y) = (x, y);
                        x += 1.0;
                        if u < 0.0 || v < 0.0 || q < 0.0 {
                            continue;
                        }
                        let depth = u * a[2] + v * b[2] + q * c[2];
                        let k = (px_y as usize - first) * w + px_x as usize;
                        if depth <= z[k] as f64 {
                            continue;
                        }
                        z[k] = depth as f32;
                        // a baked rock is its picture, lit already
                        if let Some((_, picture)) = self.rock.filter(|r| t >= r.0) {
                            let spot = std::array::from_fn(|j| (u * corners[0].uv[j] + v * corners[1].uv[j] + q * corners[2].uv[j]) / UV_STEPS);
                            let mut colour = super::sheet::sample(picture, spot);
                            // (the sheet holds its lit faces down for the tipped mesh, where far more of them show)
                            let lum = 0.2126 * colour[0] + 0.7152 * colour[1] + 0.0722 * colour[2];
                            let lit = ((lum - 0.07) / 0.15).clamp(0.0, 1.0);
                            colour = colour.map(|v| (v * (1.0 + (self.top - 1.0) * lit)).min(1.0));
                            for j in 0..3 {
                                px[k * 4 + j] = byte(colour[j] * 255.0);
                            }
                            px[k * 4 + 3] = 255;
                            continue;
                        }
                        let mix = |g: &dyn Fn(&Near) -> f64| u * g(corners[0]) + v * g(corners[1]) + q * g(corners[2]);
                        let mut texel = [1.0; 3];
                        if s.tile != 0 {
                            let [tx, ty] = [0, 1].map(|j| {
                                let at = mix(&|p| p.uv[j]);
                                (((at - at.floor()) * CELL as f64).floor() as usize).min(CELL - 1)
                            });
                            let o = (((s.tile - 1) / ACROSS * CELL + ty) * CELL * ACROSS + (s.tile - 1) % ACROSS * CELL + tx) * 3;
                            texel = std::array::from_fn(|j| self.atlas[o + j] as f64 * 2.0);
                        }
                        let n: [f64; 3] = std::array::from_fn(|j| u * self.soup.n[t * 9 + j] + v * self.soup.n[t * 9 + 3 + j] + q * self.soup.n[t * 9 + 6 + j]);
                        let (open, warm, cast) = (mix(&|p| p.open), mix(&|p| p.warm), mix(&|p| p.cast));
                        let mut lit = mix(&|p| p.lit);
                        let tint: Option<[f64; 3]> = corners.iter().any(|p| p.tint.is_some()).then(|| std::array::from_fn(|j| mix(&|p| p.tint.map_or(0.0, |t| t[j]))));
                        let mut colour = s.colour;
                        if s.stone {
                            let place = std::array::from_fn(|j| u * self.soup.p[t * 9 + j] + v * self.soup.p[t * 9 + 3 + j] + q * self.soup.p[t * 9 + 6 + j]);
                            colour = stone(dark, pale, place, open);
                            texel = [1.0; 3];
                        }
                        if sky.night && s.windows {
                            texel = [1.0; 3];
                        }
                        if day {
                            lit *= 1.0 - cast;
                        }
                        let warm_here = if s.ground { 0.0 } else { warm };
                        let albedo: [f64; 3] = std::array::from_fn(|i| colour[i] * texel[i]);
                        let dot = |d: [f64; 3]| (n[0] * d[0] + n[1] * d[1] + n[2] * d[2]).max(0.0);
                        let o = 0.35 + 0.65 * open;
                        let mut light = [0.0; 3];
                        let mut add = |c: [f64; 3], f: f64| (0..3).for_each(|i| light[i] += c[i] * f);
                        add(sky.sun_colour, (sky.sun_power / PI) * dot(sky.sun) * lit);
                        add(sky.fill_colour, (sky.fill_power / PI) * dot(sky.fill) * o);
                        add(sky.planet_colour, (sky.planet_power / PI) * dot(planet) * o);
                        add(sky.sky_colour, sky.sky_power * open);
                        add(sky.hangar, warm_here);
                        // a little more between the lit and the shaded sides of rock, as in the map's shader
                        if s.stone {
                            let more = 0.75 + 0.45 * dot(sky.sun) * lit;
                            light = light.map(|v| v * more);
                        }
                        let glows = s.glow != 0.0 && (!s.night_only || sky.night);
                        let mut col: [f64; 3] = std::array::from_fn(|i| {
                            albedo[i] * light[i]
                                + tint.map_or(0.0, |t| t[i])
                                + if glows { s.glow_colour.map_or(1.0, |g| g[i]) * s.glow * if s.glow_by_texture { texel[i].powi(3).min(1.0) } else { 1.0 } } else { 0.0 }
                        });
                        if day {
                            for j in 0..3 {
                                col[j] *= 1.0 - cast * [0.44, 0.37, 0.26][j];
                            }
                        }
                        // (on the finished colour, as the map's shader does it)
                        let keep = if s.ground && day { self.snow } else { [1.0; 3] };
                        // seen from above a lit window row is only a faint warmth
                        if sky.night && s.windows {
                            for j in 0..3 {
                                col[j] += [0.09, 0.06, 0.03][j];
                            }
                        }
                        // on a ground the picture runs out in a soft round, or it lies on the map as a square
                        let out_round = if self.round { ((1.0 - libm::hypot(px_x + 0.5 - w as f64 / 2.0, px_y + 0.5 - w as f64 / 2.0) / (w as f64 / 2.0)) / 0.3).clamp(0.0, 1.0) } else { 1.0 };
                        let fade = if s.ground { 1.0 - warm.clamp(0.0, 1.0) } else { 1.0 } * out_round;
                        for j in 0..3 {
                            px[k * 4 + j] = byte(sky.tone(col[j]) * 255.0 * keep[j]);
                        }
                        px[k * 4 + 3] = byte(fade * 255.0);
                    }
                    y += 1.0;
                }
            }
        });
        // `skin.pool`: the warmth a warm lamp leaves on what lies round and below it, too faint in the rock's own
        // light to carry from above
        if let Some((reach, strength)) = self.pool.filter(|_| !sky.night) {
            let rad = (reach / (2.0 * self.half)) * w as f64;
            let amber = [255.0, 150.0, 45.0];
            for l in self.dots.iter().filter(|l| l.shown == WARM) {
                let (cx, cy) = (((l.at[0] / self.half + 1.0) / 2.0) * w as f64, ((1.0 - l.at[1] / self.half) / 2.0) * w as f64);
                let mut y = (cy - rad).floor().max(0.0);
                while y <= (cy + rad).ceil().min(w as f64 - 1.0) {
                    let mut x = (cx - rad).floor().max(0.0);
                    while x <= (cx + rad).ceil().min(w as f64 - 1.0) {
                        let k = y as usize * w + x as usize;
                        let d = libm::hypot(x + 0.5 - cx, y + 0.5 - cy) / rad;
                        x += 1.0;
                        if d >= 1.0 || px[k * 4 + 3] == 0 || depth_of[k] as f64 > l.at[2] + 40.0 {
                            continue;
                        }
                        // on what is there, the pale parts taking more than the black ones
                        let a = strength * (1.0 - d) * (1.0 - d);
                        for c in 0..3 {
                            let there = px[k * 4 + c] as f64;
                            px[k * 4 + c] = byte(there + amber[c] * a * (0.25 + there / 255.0));
                        }
                    }
                    y += 1.0;
                }
            }
        }
        // the lamps: a small bright point in a soft halo, over whatever is not above them
        for l in self.own.iter().chain(self.dots) {
            let (cx, cy) = (((l.at[0] / self.half + 1.0) / 2.0) * w as f64, ((1.0 - l.at[1] / self.half) / 2.0) * w as f64);
            let rad = (if sky.night { 2.8f64 } else { 2.0 }).max((self.dot / (2.0 * self.half)) * w as f64);
            let shown = shown_rgb(&l.shown);
            let mut y = (cy - rad).floor().max(0.0);
            while y <= (cy + rad).ceil().min(w as f64 - 1.0) {
                let mut x = (cx - rad).floor().max(0.0);
                while x <= (cx + rad).ceil().min(w as f64 - 1.0) {
                    let k = y as usize * w + x as usize;
                    let d = libm::hypot(x + 0.5 - cx, y + 0.5 - cy) / rad;
                    x += 1.0;
                    if d >= 1.0 || depth_of[k] as f64 > l.at[2] + 8.0 {
                        continue;
                    }
                    // (in a city's night picture the lamps are all there is to see of its lines)
                    let a = ((if d < if sky.night { 0.55 } else { 0.3 } { 1.0 } else { 0.45 * (1.0 - d) * (1.0 - d) }) * l.power * if sky.night { 2.4 } else { 1.0 }).min(1.0);
                    for c in 0..3 {
                        px[k * 4 + c] = byte(px[k * 4 + c] as f64 * (1.0 - a) + shown[c] * a);
                    }
                    px[k * 4 + 3] = px[k * 4 + 3].max(byte(a * 255.0));
                }
                y += 1.0;
            }
        }
        Picture { width: w, height: w, data: px }
    }
}

/// `VBD1`, the length of the head, the head as JSON, then the parts it names, each from a multiple of four.
fn bin(mut head: Map<String, Value>, meshes: &[(&str, &Mesh)], raw: &[(&str, &[u8])]) -> R<Vec<u8>> {
    let mut chunks: Vec<u8> = Vec::new();
    let mut put = |b: &[u8]| {
        let off = chunks.len();
        chunks.extend_from_slice(b);
        chunks.resize(chunks.len().div_ceil(4) * 4, 0);
        json!([off, b.len()])
    };
    let mut named = Map::new();
    for (name, m) in meshes {
        let mut info = m.info.clone();
        info["v"] = put(&m.v);
        info["t"] = put(&m.t);
        named.insert(name.to_string(), info);
    }
    head.insert("meshes".into(), Value::Object(named));
    if !raw.is_empty() {
        head.insert("raw".into(), Value::Object(raw.iter().map(|(name, b)| (name.to_string(), put(b))).collect()));
    }
    let mut text = serde_json::to_vec(&head)?;
    text.resize(text.len().div_ceil(4) * 4, b' ');
    let mut out = b"VBD1".to_vec();
    out.extend((text.len() as u32).to_le_bytes());
    out.extend(text);
    out.extend(chunks);
    Ok(out)
}

pub fn write(mut d: Done, times: &mut Times) -> R<(Map<String, Value>, Value)> {
    let station = d.station;
    let family = d.family;
    let p = &d.soup.p;
    let n = &d.soup.n;
    let kinds = &d.surfaces.kinds;
    let count = d.corners.len();
    let shade = &mut d.shade;
    let surf_of = |i: usize| &kinds[d.soup.surf[d.corners[i][1] as usize] as usize];

    // What the day's sun throws on the snow and the roofs of a city: one height map of all of it, walked towards the sun
    // from every corner that looks up. Kept apart from the rest of the light, so that the night is not touched.
    let mut cast = vec![0f32; count];
    if let Some(ground) = &d.ground {
        const CELL: f64 = 16.0;
        const FAR: f64 = 1100.0;
        let key = |x: f64, y: f64| (x / CELL).floor() as i64 * 65536 + (y / CELL).floor() as i64;
        let mut tall: HashMap<i64, f64> = HashMap::new();
        for t in p[..d.built * 9].chunks_exact(9) {
            let long = [0, 1].into_iter().flat_map(|j| [(t[3 + j] - t[j]).abs(), (t[6 + j] - t[j]).abs()]).fold(f64::NEG_INFINITY, f64::max);
            let m = (long / CELL).ceil().max(1.0) as usize;
            for a in 0..=m {
                for b in 0..=m - a {
                    let w = [1.0 - (a + b) as f64 / m as f64, a as f64 / m as f64, b as f64 / m as f64];
                    let at: [f64; 3] = std::array::from_fn(|j| w[0] * t[j] + w[1] * t[3 + j] + w[2] * t[6 + j]);
                    let top = tall.entry(key(at[0], at[1])).or_insert(at[2]);
                    if !(*top >= at[2]) {
                        *top = at[2];
                    }
                }
            }
        }
        let flat = libm::hypot(d.sun[0], d.sun[1]);
        let (hx, hy, rise) = (d.sun[0] / flat, d.sun[1] / flat, d.sun[2] / flat);
        cast.par_iter_mut().enumerate().for_each(|(i, cast)| {
            let v = d.corners[i][0] as usize;
            if !surf_of(i).ground && n[v * 3 + 2] < 0.7 {
                return;
            }
            let (x, y, z) = (p[v * 3], p[v * 3 + 1], p[v * 3 + 2] + 3.0);
            let mut s = 24.0;
            while s < FAR && *cast < 1.0 {
                if let Some(&h) = tall.get(&key(x + hx * s, y + hy * s)) {
                    *cast = (*cast as f64).max(((h - z - s * rise) / (6.0 + s * 0.04)).min(1.0)) as f32;
                }
                s += CELL;
            }
        });
        // The snow takes the city's shape and runs out in a wide, uneven edge (kept where a hangar's light would be,
        // which a city doesn't have: 0 = there, 1 = gone)
        let g = &station["ground"];
        let (from, to) = (f(&g["edge"][0]), f(&g["edge"][1]));
        let (out, gone) = (f(&g["fade"][0]), f(&g["fade"][1]));
        let wave = |x: f64, y: f64| sin(x / 730.0 + 2.0 * sin(y / 1130.0)) * 0.6 + sin(y / 410.0 + 1.7 * sin(x / 530.0)) * 0.4;
        for i in 0..count {
            if !surf_of(i).ground {
                continue;
            }
            let v = d.corners[i][0] as usize;
            let (x, y) = (p[v * 3], p[v * 3 + 1]);
            let t = ((ground.apart(x, y) + wave(x, y) * (to - from) * 0.13 - from) / (to - from)).max((libm::hypot(x, y) - out) / (gone - out)).clamp(0.0, 1.0);
            shade[i * 3 + 2] = (t * t * (3.0 - 2.0 * t)) as f32;
        }
    }

    // ---- the map's frame: body radii, x, y up, z down the screen ----
    let framed = if d.ground.is_some() { &p[..d.built * 9] } else { &p[..] };
    let mut half = 0.0f64;
    for q in framed.chunks_exact(3) {
        half = half.max(q[0].abs()).max(q[1].abs());
    }
    half *= 1.015;
    // `radius`: the map's circle round the station, in metres, for one whose arms reach far past its body
    let radius = station["radius"].as_f64().filter(|&r| r != 0.0);
    let r = radius.unwrap_or(half / 1.45);
    let map = |q: [f64; 3]| [q[0] / r, q[2] / r, -q[1] / r];

    let lamps_paint = if station["lamps"].is_null() { &family["lamps"] } else { &station["lamps"] };
    let lamps_tint = !d.own.is_empty() && lamps_paint["tint"].as_f64() != Some(0.0);
    let snow_colour = d.ground.as_ref().map(|_| hex(station["ground"]["colour"].as_str().unwrap_or("")));
    let near: Vec<Near> = (0..count)
        .into_par_iter()
        .map(|i| {
            let [v, t] = d.corners[i].map(|v| v as usize);
            let s = kinds[d.soup.surf[t] as usize];
            // the colour a lamp throws on what is right beside it: added to the corner's glow
            let mut tint: Option<[f64; 3]> = None;
            if lamps_tint && s.glow == 0.0 {
                for l in &d.own {
                    let to: [f64; 3] = std::array::from_fn(|c| l.at[c] - p[v * 3 + c]);
                    if to.iter().any(|d| d.abs() > l.reach) {
                        continue;
                    }
                    let far = super::super::js::hypot(to);
                    if far >= l.reach {
                        continue;
                    }
                    let facing = ((to[0] * n[v * 3] + to[1] * n[v * 3 + 1] + to[2] * n[v * 3 + 2]) / if far > 0.0 { far } else { 1.0 }).max(0.15);
                    let strength = (1.0 - far / l.reach) * (1.0 - far / l.reach) * facing * l.power * l.tint;
                    let t = tint.get_or_insert([0.0; 3]);
                    for c in 0..3 {
                        t[c] += l.colour[c] * strength * if s.stone { 0.16 } else if s.plain { 0.1 } else { (s.colour[c] + 0.15).min(0.6) };
                    }
                }
            }
            let mut shown = s;
            if s.snow != 0.0 {
                let amount = s.snow * ((n[v * 3 + 2] - 0.86) / 0.12).clamp(0.0, 1.0);
                if amount > 0.0 {
                    let white = snow_colour.unwrap_or([f64::NAN; 3]);
                    shown.colour = std::array::from_fn(|j| s.colour[j] + (white[j] * 1.5 - s.colour[j]) * amount);
                    shown.metal = s.metal * (1.0 - amount);
                    shown.rough = s.rough + (0.85 - s.rough) * amount;
                    if amount > 0.3 {
                        shown.tile = 0;
                    }
                }
            }
            Near {
                p: map([p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]),
                n: [n[v * 3], n[v * 3 + 2], -n[v * 3 + 1]],
                uv: [d.soup.uv[v * 2], d.soup.uv[v * 2 + 1]],
                s: shown,
                tint,
                open: shade[i * 3] as f64,
                lit: shade[i * 3 + 1] as f64,
                warm: shade[i * 3 + 2] as f64,
                cast: cast[i] as f64,
                flat: false,
            }
        })
        .collect();

    // every surface's picture on one sheet: the coarse levels take their colour from it, the sheet is written later
    let side = CELL * ACROSS;
    let mut atlas = vec![0.5f32; side * side * 3];
    for (k, rgb) in d.surfaces.pictures.iter().enumerate() {
        let (cx, cy) = ((k % ACROSS) * CELL, k / ACROSS * CELL);
        for y in 0..CELL {
            for x in 0..CELL {
                for c in 0..3 {
                    atlas[((cy + y) * side + cx + x) * 3 + c] = (rgb[(y * CELL + x) * 3 + c] as f64 / 2.0).clamp(0.0, 1.0) as f32;
                }
            }
        }
    }
    let mut ext = 0.0f64;
    for c in &near {
        for q in c.p {
            ext = ext.max(q.abs());
        }
    }
    ext *= 1.001;
    let city = d.ground.is_some();
    let target = |name: &str, other: usize| station[name].as_u64().map_or(other, |v| v as usize);
    let (mid_target, far_target) = (target("mid", 30000), target("far", 8000));
    // off unless asked for: the stations as approved show the bare paint further away
    let pictures = station["farPicture"].as_bool().or_else(|| family["farPicture"].as_bool()).unwrap_or(false).then_some(&atlas[..]);
    let error = station["farError"].as_f64().or_else(|| family["farError"].as_f64()).map(|v| v as f32);
    // with a baked rock: `body` is the rock in the map's baked kind, `port` the station, painted
    let split = d.rock.as_ref().map_or(d.index.len(), |r| r.0 * 3);
    let (station_index, rock_index) = d.index.split_at(split);
    let rock_mid = station["rocks"]["mid"].as_u64().map_or(7000, |v| v as usize);
    let rock_far = station["rocks"]["far"].as_u64().map_or(1800, |v| v as usize);
    // `rocks` counts apart what is painted; a baked rock has its own numbers
    let rocks = |name: &str, other: usize| d.rocks_from.filter(|_| d.rock.is_none()).map(|from| (from, station["rocks"][name].as_u64().map_or(other, |v| v as usize)));
    let (mid_rocks, far_rocks) = (rocks("mid", 12000), rocks("far", 3000));
    let ((mid, far_level), near_mesh) = rayon::join(
        || rayon::join(|| level(&near, station_index, mid_target, mid_rocks, pictures, error), || level(&near, station_index, far_target, far_rocks, pictures, error)),
        || paint_mesh(&near, station_index.to_vec(), ext, city),
    );
    let (mut mid_tris, mut far_tris) = (mid.1.len() / 3, far_level.1.len() / 3);
    let (mid_mesh, far_mesh) = rayon::join(|| paint_mesh(&mid.0, mid.1, ext, city), || paint_mesh(&far_level.0, far_level.1, ext, city));
    let rocks = d.rock.as_ref().map(|(_, picture)| {
        let coarse = |target: usize| {
            let (corners, index) = thin(&near, rock_index, target, None, None);
            let tris = index.len() / 3;
            (rock_mesh(&corners, index, ext, Some(picture)), tris)
        };
        (rock_mesh(&near, rock_index.to_vec(), ext, None), coarse(rock_mid), coarse(rock_far))
    });
    if let Some((_, mid, far)) = &rocks {
        mid_tris += mid.1;
        far_tris += far.1;
    }
    // the loose rocks: where the game has its crumbs, the far ones pulled in
    let body: Vec<[f64; 3]> = rock_index.iter().map(|&i| near[i as usize].p).collect();
    let (loose, chosen) = if body.is_empty() { (Vec::new(), Vec::new()) } else { super::crumbs::place(&d.crumbs.0, r, &body, d.scatter, d.grow) };
    let loose_shapes: Vec<_> = chosen.iter().map(|&k| super::crumbs::cut(&d.crumbs.1[k])).collect();
    times.lap("levels");

    // ---- heights: how far out the surface is, in every direction (a grid on the six sides of a cube) ----
    let mut h: Vec<f64> = d.outer.far.iter().map(|&t| t.max(0.0) / r).collect();
    while h.iter().any(|&v| v == 0.0) && h.iter().any(|&v| v != 0.0) {
        let was = h.clone();
        let at = |k: isize| if k >= 0 { was.get(k as usize).copied().unwrap_or(0.0) } else { 0.0 };
        for (k, v) in h.iter_mut().enumerate() {
            if was[k] == 0.0 {
                let k = k as isize;
                *v = at(k - 1).max(at(k + 1)).max(at(k - GRID as isize)).max(at(k + GRID as isize));
            }
        }
    }
    // `outline`: metres from the middle past which the map counts nothing to the shape, so that loose rocks far out
    // don't set how large the station opens
    if let Some(far) = station["outline"].as_f64() {
        h.iter_mut().for_each(|v| *v = v.min(far / r));
    }
    let low = h.iter().copied().fold(f64::INFINITY, f64::min);
    let high = h.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let heights: Vec<u8> = h.iter().map(|&v| byte(((v - low) / (high - low)) * 255.0)).collect();
    let spot = d.outer.spot.unwrap_or(if radius.is_some() { [0.0, 0.0, 0.0] } else { [1200.0, -500.0, 0.0] });
    let mut lamps = d.lamps.clone();
    // `beacons: false`: no red lamp at the highest and lowest point
    if d.ground.is_none() && station["beacons"].as_bool() != Some(false) {
        for sign in [1.0, -1.0] {
            let mut best = 0;
            for v in (0..p.len()).step_by(3) {
                if p[v + 2] * sign > p[best + 2] * sign {
                    best = v;
                }
            }
            lamps.push([p[best], p[best + 1], p[best + 2], 2.0]);
        }
    }

    // ---- the pictures from above and the sheet ----
    let hangar = hex(family["glow"]["hangar"]["colour"].as_str().unwrap_or(""));
    let dots: Vec<Lamp> = lamps
        .iter()
        .filter(|_| d.rock.is_some())
        .map(|l| Lamp { at: [l[0], l[1], l[2]], colour: [0.0; 3], shown: [WARM, "#ffffff", "#ff4030"][(l[3] as usize).min(2)].into(), power: 0.8, tint: 0.0, reach: 0.0 })
        .collect();
    let painting = Painting {
        soup: &d.soup,
        index: &d.index,
        near: &near,
        kinds,
        atlas: &atlas,
        own: &d.own,
        dots: &dots,
        half,
        round: !station["ground"].is_null(),
        rock: d.rock.as_ref(),
        dot: station["skin"]["dot"].as_f64().unwrap_or(7.0),
        pool: station["skin"]["pool"]["reach"].as_f64().map(|reach| (reach, station["skin"]["pool"]["strength"].as_f64().unwrap_or(0.3))),
        top: station["skin"]["top"].as_f64().unwrap_or(1.0),
        snow: if family["light"]["snow"].is_null() { [1.0; 3] } else { three(&family["light"]["snow"]) },
    };
    let top_size = station["topSize"].as_u64().unwrap_or(1024) as usize;
    let mut big = painting.above(top_size * 2, &Sky::new(&family["light"], hangar, false));
    if !loose.is_empty() {
        let l = &family["light"]["sun"];
        let (az, el) = (f(&l["az"]) * PI / 180.0, f(&l["el"]) * PI / 180.0);
        super::crumbs::paint(&mut big, &loose, &loose_shapes, half / r, [libm::cos(az) * libm::cos(el), libm::sin(el), libm::sin(az) * libm::cos(el)]);
    }
    let mut small = resize(&big, 192, 192);
    for px in small.data.chunks_exact_mut(4) {
        for c in 0..3 {
            px[c] = byte(px[c] as f64 * 1.25);
        }
    }
    let one = resize(&big, top_size, top_size);
    let mut sheet = vec![255u8; side * side * 4];
    for i in 0..side * side {
        for c in 0..3 {
            sheet[i * 4 + c] = byte(atlas[i * 3 + c] as f64 * 255.0);
        }
    }
    let sheet = Picture { width: side, height: side, data: sheet };
    let night = &family["night"];
    // The night picture takes the night's colours and strengths, but its sun and fill light stand where the day's do:
    // the script's `shade` reads the day's two directions for both pictures.
    let dark = (!night.is_null()).then(|| {
        let by_day = Sky::new(&family["light"], hangar, false);
        let sky = Sky { sun: by_day.sun, fill: by_day.fill, ..Sky::new(night, [0.0; 3], true) };
        resize(&painting.above(top_size * 2, &sky), top_size, top_size)
    });
    // how much of the top picture there is something in: the app refuses a station that came out nearly empty
    let covered = one.data.chunks_exact(4).filter(|p| p[3] > 127).count() as f64 / (one.data.len() / 4).max(1) as f64;
    let ((top, top_small), (atlas_png, dark)) = rayon::join(
        || rayon::join(|| encode_png(&one), || encode_png(&small)),
        || rayon::join(|| encode_png(&sheet), || dark.as_ref().map(encode_png).transpose()),
    );
    times.lap("pictures");

    // ---- the files the map loads ----
    let in_map = |q: [f64; 3]| map(q).map(|q| (q * 1e4 + 0.5).floor() / 1e4);
    let tips = if station["tips"].is_null() {
        // up, down, and sixteen ways round: a long arm lying crosswise is the farthest along no single axis
        let mut ways = vec![[0.0, 1.0, 0.0], [0.0, -1.0, 0.0]];
        ways.extend((0..16).map(|i| [cos((i as f64 * PI) / 8.0), 0.0, sin((i as f64 * PI) / 8.0)]));
        let mut far: Vec<[f64; 3]> = Vec::new();
        for way in ways {
            let along = |c: &Near| c.p[0] * way[0] + c.p[1] * way[1] + c.p[2] * way[2];
            let mut best: Option<&Near> = None;
            for c in near.iter().filter(|c| !c.s.ground) {
                if best.is_none_or(|b| along(c) > along(b)) {
                    best = Some(c);
                }
            }
            let q = best.ok_or("nothing to frame")?.p.map(|q| (q * 1e3 + 0.5).floor() / 1e3);
            if !far.contains(&q) {
                far.push(q);
            }
        }
        json!(far)
    } else {
        station["tips"].clone()
    };
    let radians = |deg: f64| (deg * PI) / 180.0;
    let mut light = Map::new();
    if !night.is_null() {
        let mut n = night.clone();
        n["hangar"] = json!([0, 0, 0]);
        light.insert("night".into(), n);
    }
    let l = &family["light"];
    if city {
        light.insert("fade".into(), station["ground"]["fade"].clone());
        if !l["snow"].is_null() {
            light.insert("snow".into(), l["snow"].clone());
        }
    }
    for name in ["sun", "fill", "planet", "sky", "exposure"] {
        light.insert(name.into(), l[name].clone());
    }
    light.insert("hangar".into(), json!(hangar));
    if !family["wear"].is_null() {
        light.insert("wear".into(), family["wear"].clone());
    }
    light.insert("radius".into(), json!(r));
    let mut all_lamps: Vec<Value> = lamps.iter().map(|l| {
        let q = in_map([l[0], l[1], l[2]]);
        json!([q[0], q[1], q[2], l[3] as i64])
    }).collect();
    all_lamps.extend(d.own.iter().map(|l| {
        let q = in_map(l.at);
        let c = shown_rgb(&l.shown).map(|v| (((v / 255.0) * l.power * 1000.0) + 0.5).floor() / 1000.0);
        json!([q[0], q[1], q[2], 3, c[0], c[1], c[2]])
    }));
    let mut head = Map::new();
    head.insert("flat".into(), json!(half / r));
    head.insert("sun".into(), json!([radians(f(&l["sun"]["az"])), radians(f(&l["sun"]["el"]))]));
    head.insert("heights".into(), json!({ "n": GRID, "lo": low, "hi": high }));
    // `spotName`: the place on the map the spot is, when it is not the station itself
    head.insert(station["spotName"].as_str().unwrap_or("spot").into(), json!(in_map(spot)));
    if let Some((middle, radius)) = d.ring {
        let q = in_map(middle);
        head.insert("ring".into(), json!([q[0], q[1], q[2], (radius / r * 1e4 + 0.5).floor() / 1e4]));
    }
    head.insert("tips".into(), tips);
    let named = &station["nameOutside"];
    if named.as_bool() == Some(true) || named.as_f64().is_some_and(|v| v != 0.0) {
        head.insert("nameOutside".into(), named.clone());
    }
    let short = |v: f64| (v * 1e4 + 0.5).floor() / 1e4;
    let placed: Vec<Value> = loose
        .iter()
        .map(|k| json!([short(k.at[0]), short(k.at[1]), short(k.at[2]), short(k.size), k.shape, short(k.quat[0]), short(k.quat[1]), short(k.quat[2]), short(k.quat[3])]))
        .collect();
    head.insert("rocks".into(), json!(placed));
    let shapes: Vec<(String, Mesh)> = loose_shapes.into_iter().enumerate().map(|(k, (corners, index))| (format!("shape{k}"), shape_mesh(&corners, index))).collect();
    head.insert("lamps".into(), json!(all_lamps));
    head.insert("paint".into(), Value::Object(light));

    std::fs::create_dir_all(d.a.out)?;
    let id = d.a.id;
    let mut files = Map::new();
    let mut sizes = Map::new();
    let mut keep = |key: &str, data: Vec<u8>, ending: &str| -> R<()> {
        let sha256: String = Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect();
        let name = format!("{id}.{key}.{}.{ending}", &sha256[..12]);
        std::fs::write(d.a.out.join(&name), &data)?;
        sizes.insert(key.into(), json!((data.len() as f64 / 1000.0).round() as u64));
        files.insert(key.into(), json!({ "file": name, "bytes": data.len(), "sha256": sha256 }));
        Ok(())
    };
    match &rocks {
        None => {
            keep("far", bin(head, &[("body", &far_mesh)], &[("heights", &heights)])?, "bin")?;
            keep("mid", bin(Map::new(), &[("body", &mid_mesh)], &[])?, "bin")?;
            keep("near", bin(Map::new(), &[("body", &near_mesh)], &[])?, "bin")?;
            keep("nearTex", atlas_png?, "png")?;
        }
        Some((near_rock, mid_rock, far_rock)) => {
            let mut first: Vec<(&str, &Mesh)> = vec![("body", &far_rock.0), ("port", &far_mesh)];
            first.extend(shapes.iter().map(|(name, mesh)| (name.as_str(), mesh)));
            keep("far", bin(head, &first, &[("heights", &heights)])?, "bin")?;
            keep("mid", bin(Map::new(), &[("body", &mid_rock.0), ("port", &mid_mesh)], &[])?, "bin")?;
            keep("near", bin(Map::new(), &[("body", near_rock), ("port", &near_mesh)], &[])?, "bin")?;
            let picture = &d.rock.as_ref().ok_or("no picture of the rock")?.1;
            keep("nearTex", encode_png(picture)?, "png")?;
            // the station's own pictures, which `port` is painted with
            keep("portTex", atlas_png?, "png")?;
        }
    }
    keep("top", top?, "png")?;
    keep("topSmall", top_small?, "png")?;
    if let Some(dark) = dark? {
        keep("topNight", dark, "png")?;
    }
    std::fs::write(d.a.out.join("publish.json"), format!("{}\n", serde_json::to_string_pretty(&json!({ "version": 1, "bodies": { id: files } }))?))?;
    times.lap("write");
    let report = json!({
        "id": id, "radius": r.round() as i64, "textures": d.surfaces.pictures.len(), "covered": (covered * 1e4).round() / 1e4,
        "triangles": { "near": d.soup.surf.len(), "rock": rock_index.len() / 3, "mid": mid_tris, "far": far_tris }, "corners": near.len(),
    });
    Ok((sizes, report))
}

#[cfg(test)]
mod cell_tests {
    use super::*;

    /// The second cell of the sheet, a quarter bright and three quarters dark, and nothing of its neighbours.
    #[test]
    fn a_cell_averages_only_itself() {
        let mut atlas = vec![0.9f32; CELL * ACROSS * CELL * ACROSS * 3];
        for y in 0..CELL {
            for x in 0..CELL {
                for c in 0..3 {
                    atlas[(y * CELL * ACROSS + CELL + x) * 3 + c] = if y < CELL / 4 { 0.5 } else { 0.1 };
                }
            }
        }
        for v in cell_mean(&atlas, 2) {
            assert!((v - 0.4).abs() < 1e-6, "{v}");
        }
    }
}
