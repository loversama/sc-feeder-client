//! The skin's picture: unwrapped into flat charts, and every pixel of it lit as the original pieces lie behind it, with
//! their colour and normal maps, the star's shadows and dark corners. The map draws it as it is. Nothing here depends on
//! the number of threads.

use super::super::bvh::{Bvh, Want};
use super::super::js::byte;
use super::super::light::direction;
use super::input::Picture;
use super::skin::Skin;
use super::surfaces::{lin, srgb};
use rayon::prelude::*;
use std::collections::HashMap;
use std::f64::consts::PI;

type V = [f64; 3];

fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn along(a: V, d: V, t: f64) -> V {
    [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]
}
fn unit(a: V) -> V {
    let l = dot(a, a).sqrt();
    if l > 0.0 { a.map(|v| v / l) } else { [0.0, 0.0, 1.0] }
}

/// A mesh with places of its own on the picture: each corner's vertex of the skin and its spot, 0 to 1.
pub struct Unwrapped {
    pub vertex: Vec<u32>,
    pub uv: Vec<[f64; 2]>,
    pub index: Vec<u32>,
}

/// Room round every chart, pixels.
const PAD: f64 = 2.0;

/// Sine and cosine of 0, 5, ... 85 degrees, written out: each system's maths library rounds the last bit its own way, and
/// one bit is enough to lay a chart somewhere else on the sheet, so Windows and Linux would not paint the same bytes.
#[allow(clippy::approx_constant, clippy::excessive_precision)]
const TURNS: [(f64, f64); 18] = [
    (0.0, 1.0),
    (0.08715574274765817, 0.9961946980917455),
    (0.17364817766693033, 0.984807753012208),
    (0.25881904510252074, 0.9659258262890683),
    (0.3420201433256687, 0.9396926207859084),
    (0.42261826174069944, 0.9063077870366499),
    (0.49999999999999994, 0.8660254037844387),
    (0.573576436351046, 0.8191520442889918),
    (0.6427876096865393, 0.766044443118978),
    (0.7071067811865475, 0.7071067811865476),
    (0.766044443118978, 0.6427876096865394),
    (0.8191520442889918, 0.5735764363510462),
    (0.8660254037844386, 0.5000000000000001),
    (0.9063077870366499, 0.42261826174069944),
    (0.9396926207859083, 0.3420201433256688),
    (0.9659258262890683, 0.25881904510252074),
    (0.984807753012208, 0.17364817766693041),
    (0.9961946980917455, 0.08715574274765814),
];

/// Turns a flat chart to the angle at which the box round it is smallest.
fn turn_tight(points: &mut [[f64; 2]]) {
    let turned = |q: [f64; 2], (sin, cos): (f64, f64)| [q[0] * cos - q[1] * sin, q[0] * sin + q[1] * cos];
    let area = |way: (f64, f64)| {
        let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for q in points.iter().map(|&q| turned(q, way)) {
            for i in 0..2 {
                (lo[i], hi[i]) = (lo[i].min(q[i]), hi[i].max(q[i]));
            }
        }
        (hi[0] - lo[0]) * (hi[1] - lo[1])
    };
    let best = TURNS.iter().map(|&way| (area(way), way)).min_by(|a, b| a.0.total_cmp(&b.0));
    if let Some((_, way)) = best {
        for q in points {
            *q = turned(*q, way);
        }
    }
}

/// Places for boxes (width, height) in a square: each at the lowest spot of the skyline so far, the leftmost of equals.
/// `None` if they don't all fit.
fn skyline(boxes: &[(usize, usize)], side: usize) -> Option<Vec<(usize, usize)>> {
    // (from x, height up to the next one)
    let mut line: Vec<(usize, usize)> = vec![(0, 0)];
    let mut spots = Vec::with_capacity(boxes.len());
    for &(w, h) in boxes {
        let mut best: Option<(usize, usize, usize)> = None;
        for (i, &(x, y)) in line.iter().enumerate() {
            if x + w > side {
                break;
            }
            if best.is_some_and(|b| y >= b.0) {
                continue;
            }
            let top = line[i..].iter().take_while(|s| s.0 < x + w).fold(y, |m, s| m.max(s.1));
            if best.is_none_or(|b| top < b.0) {
                best = Some((top, x, i));
            }
        }
        let (y, x, i) = best?;
        if y + h > side {
            return None;
        }
        let past = i + line[i..].iter().take_while(|s| s.0 < x + w).count();
        let under = line[past - 1].1;
        let rest = (x + w < side && line.get(past).is_none_or(|s| s.0 > x + w)).then_some((x + w, under));
        line.splice(i..past, std::iter::once((x, y + h)).chain(rest));
        spots.push((x, y));
    }
    Some(spots)
}

/// Cuts the skin where it turns away (charts of triangles that face about one way), lays each flat and packs them into
/// a square of `size` pixels, all at one scale.
pub fn unwrap(skin: &Skin, size: usize) -> Unwrapped {
    let count = skin.index.len() / 3;
    let tri = |t: usize| [0, 1, 2].map(|k| skin.index[t * 3 + k] as usize);
    let faces: Vec<V> = (0..count)
        .map(|t| {
            let [a, b, c] = tri(t).map(|i| skin.p[i]);
            unit(cross(sub(b, a), sub(c, a)))
        })
        .collect();
    let mut edges: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for t in 0..count {
        let q = tri(t);
        for k in 0..3 {
            let (a, b) = (q[k], q[(k + 1) % 3]);
            edges.entry((a.min(b), a.max(b))).or_default().push(t);
        }
    }
    let mut chart = vec![usize::MAX; count];
    let mut charts: Vec<Vec<usize>> = Vec::new();
    for seed in 0..count {
        if chart[seed] != usize::MAX {
            continue;
        }
        let id = charts.len();
        chart[seed] = id;
        let mut mine = vec![seed];
        let mut at = 0;
        while at < mine.len() {
            let q = tri(mine[at]);
            at += 1;
            for k in 0..3 {
                let (a, b) = (q[k], q[(k + 1) % 3]);
                for &next in &edges[&(a.min(b), a.max(b))] {
                    if chart[next] == usize::MAX && dot(faces[next], faces[seed]) > 0.6 {
                        chart[next] = id;
                        mine.push(next);
                    }
                }
            }
        }
        charts.push(mine);
    }
    // each chart flat, seen along its own mean normal; the longer side lies across
    let mut vertex = Vec::new();
    let mut flat: Vec<[f64; 2]> = Vec::new();
    let mut index = vec![0u32; skin.index.len()];
    let mut boxes: Vec<(f64, f64, usize, usize)> = Vec::new();
    for mine in &charts {
        let n = unit(mine.iter().fold([0.0; 3], |s, &t| along(s, faces[t], 1.0)));
        let right = unit(cross(n, if n[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] }));
        let up = cross(n, right);
        let first = vertex.len();
        let mut seen: HashMap<usize, u32> = HashMap::new();
        for &t in mine {
            for k in 0..3 {
                let v = skin.index[t * 3 + k] as usize;
                index[t * 3 + k] = *seen.entry(v).or_insert_with(|| {
                    vertex.push(v as u32);
                    flat.push([dot(skin.p[v], right), dot(skin.p[v], up)]);
                    vertex.len() as u32 - 1
                });
            }
        }
        turn_tight(&mut flat[first..]);
        let span = |axis: usize, flat: &[[f64; 2]]| flat[first..].iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), q| (a.min(q[axis]), b.max(q[axis])));
        let (x, y) = (span(0, &flat), span(1, &flat));
        let tall = y.1 - y.0 > x.1 - x.0;
        for q in &mut flat[first..] {
            let at = [q[0] - x.0, q[1] - y.0];
            *q = if tall { [at[1], at[0]] } else { at };
        }
        let (w, h) = (x.1 - x.0, y.1 - y.0);
        boxes.push((w.max(h), w.min(h), first, vertex.len()));
    }
    let mut order: Vec<usize> = (0..boxes.len()).collect();
    order.sort_by(|&a, &b| boxes[b].1.total_cmp(&boxes[a].1).then(a.cmp(&b)));
    // the tallest first, each where it comes to lie lowest; the largest scale at which they all fit
    let pack = |scale: f64| -> Option<Vec<[f64; 2]>> {
        let sizes: Vec<(usize, usize)> = order.iter().map(|&c| (((boxes[c].0 * scale).ceil() + 2.0 * PAD) as usize, ((boxes[c].1 * scale).ceil() + 2.0 * PAD) as usize)).collect();
        let spots = skyline(&sizes, size)?;
        let mut at = vec![[0.0; 2]; boxes.len()];
        for (&c, (x, y)) in order.iter().zip(spots) {
            at[c] = [x as f64 + PAD, y as f64 + PAD];
        }
        Some(at)
    };
    let (mut lo, mut hi) = (0.0, size as f64 / boxes.iter().map(|b| b.0).fold(1e-9, f64::max));
    for _ in 0..24 {
        let mid = (lo + hi) / 2.0;
        if pack(mid).is_some() { lo = mid } else { hi = mid }
    }
    let at = pack(lo).unwrap_or_else(|| vec![[0.0; 2]; boxes.len()]);
    let mut uv = vec![[0.0; 2]; vertex.len()];
    for (c, &(_, _, first, past)) in boxes.iter().enumerate() {
        for v in first..past {
            uv[v] = std::array::from_fn(|k| (at[c][k] + flat[v][k] * lo) / size as f64);
        }
    }
    Unwrapped { vertex, uv, index }
}

/// The original pieces, everywhere they stand.
#[derive(Default)]
pub struct Pieces {
    /// nine numbers a triangle
    pub p: Vec<f64>,
    pub n: Vec<f64>,
    /// six numbers a triangle
    pub uv: Vec<f64>,
    /// which of `maps` a triangle wears
    pub map: Vec<u32>,
    pub maps: Vec<Maps>,
}

/// A material's colour picture and, if the game has one, its normal map.
pub struct Maps {
    pub colour: Picture,
    pub normal: Option<Picture>,
    /// borrowed pictures are laid on by place, this many metres a repeat (0: by the piece's own picture spots)
    pub tile: f64,
    /// and their colour this many times as light
    pub lift: f64,
}

/// Where the light comes from and how strong, linear colour times strength.
pub struct Lights {
    pub sun: V,
    pub sun_light: V,
    pub fills: Vec<(V, V)>,
    pub sky_light: V,
    /// lamps: where, and colour times watts
    pub points: Vec<(V, V)>,
    /// metres past which a lamp's light is not worth looking for
    pub reach: f64,
    /// every finished pixel times this: a place's own cast
    pub tint: V,
    /// how strongly the cracks of the original surface show
    pub cracks: f64,
    /// how much of the star still reaches into a cast shadow (0: none); what is lit is not touched
    pub shade: f64,
    /// 0 to 1: light falls on the skin's own flat faces instead of its rounded ones, so that edges stay hard
    pub hard: f64,
    /// the most a crack brightens what it turns to the star, so many times
    pub pale: f64,
    /// 0 to 1: how much of all light a closed corner loses, the star's too
    pub crevice: f64,
}

pub const AMBER: V = [1.0, 0.36, 0.05];
/// Watts of a lamp that lights the rock round it.
pub const GLOW: f64 = 30_000.0;
/// Past this a lamp's light is not worth looking for, metres.
pub const LAMP_REACH: f64 = 220.0;

/// The light the map's baked bodies have (scripts/breakers/bake.py): one hard cold star, two weak blue fills from
/// behind it and a faint sky. `az`, `el`: degrees, as in the paint files.
pub fn baked_lights(az: f64, el: f64) -> Lights {
    let times = |c: V, s: f64| c.map(|v| v * s);
    Lights {
        sun: direction(az, el),
        sun_light: times([0.68, 0.83, 1.0], 4.8),
        fills: vec![(direction(az + 180.0, 7.0), times([0.2, 0.4, 0.8], 0.42)), (direction(az + 99.0, 3.0), times([0.2, 0.38, 0.75], 0.16))],
        sky_light: times([0.018, 0.034, 0.065], 0.35),
        points: Vec::new(),
        reach: LAMP_REACH,
        tint: [1.0; 3],
        cracks: CRACKS,
        shade: 0.0,
        hard: 0.0,
        pale: 1.7,
        crevice: 0.0,
    }
}

/// A blue light taken towards grey, `blue` of its colour left: made stronger as it is, it would turn the shadows blue.
fn greyer(c: V, blue: f64) -> V {
    let grey = 0.21 * c[0] + 0.72 * c[1] + 0.07 * c[2];
    c.map(|v| grey + (v - grey) * blue)
}

impl Lights {
    /// The fills and the sky `by` times as strong, with `blue` of their own colour (0.3 unless the place wants more).
    pub fn soften(&mut self, by: f64, blue: f64) {
        for (_, light) in &mut self.fills {
            *light = greyer(*light, blue).map(|v| v * by);
        }
        self.sky_light = greyer(self.sky_light, blue).map(|v| v * by);
    }
}

/// Linear light to the picture's numbers, and the cold rock's blue-grey.
pub const GAIN: f64 = 0.34;
const COLD: V = [0.965, 0.99, 1.015];

/// The picture's colour at a spot of it, 0 to 1.
pub fn sample(p: &Picture, uv: [f64; 2]) -> V {
    texel(p, uv[0].clamp(0.0, 1.0), uv[1].clamp(0.0, 1.0))
}

fn texel(p: &Picture, u: f64, v: f64) -> V {
    let (w, h) = (p.width, p.height);
    let (x, y) = ((u - u.floor()) * w as f64 - 0.5, (v - v.floor()) * h as f64 - 0.5);
    let (i, j) = (x.floor(), y.floor());
    let (a, b) = (x - i, y - j);
    let at = |x: f64, y: f64| {
        let k = ((y as isize).rem_euclid(h as isize) as usize * w + (x as isize).rem_euclid(w as isize) as usize) * 4;
        [0, 1, 2].map(|c| f64::from(p.data[k + c]) / 255.0)
    };
    let (q, r, s, t) = (at(i, j), at(i + 1.0, j), at(i, j + 1.0), at(i + 1.0, j + 1.0));
    std::array::from_fn(|c| (q[c] * (1.0 - a) + r[c] * a) * (1.0 - b) + (s[c] * (1.0 - a) + t[c] * a) * b)
}

/// The surface behind a pixel: what its normal map turns it by, and its colour (linear).
struct Spot {
    cracks: V,
    albedo: V,
}

/// How far a normal map turns its surface.
const STRENGTH: f64 = 1.6;

/// Borrowed pictures laid on from three sides, by place in metres, so that their grain has the rock's real size whatever
/// the mesh's own picture spots are.
fn laid(maps: &Maps, p: V, n: V) -> Spot {
    let raw = n.map(|c| c * c * c * c);
    let all = (raw[0] + raw[1] + raw[2]).max(1e-9);
    let (mut albedo, mut turned) = ([0.0; 3], n);
    for axis in 0..3 {
        let w = raw[axis] / all;
        if w < 0.02 {
            continue;
        }
        let (i, j) = ((axis + 1) % 3, (axis + 2) % 3);
        let (u, v) = (p[i] / maps.tile, p[j] / maps.tile);
        albedo = along(albedo, texel(&maps.colour, u, v).map(lin), w * maps.lift);
        if let Some(map) = &maps.normal {
            let c = texel(map, u, v);
            turned[i] += (c[0] * 2.0 - 1.0) * STRENGTH * w;
            turned[j] += (c[1] * 2.0 - 1.0) * STRENGTH * w;
        }
    }
    Spot { cracks: sub(unit(turned), n), albedo }
}

fn original(pieces: &Pieces, t: usize, u: f64, v: f64) -> Spot {
    let share = [1.0 - u - v, u, v];
    let corner = |from: &[f64], k: usize| -> V { [from[t * 9 + k * 3], from[t * 9 + k * 3 + 1], from[t * 9 + k * 3 + 2]] };
    let mix = |from: &[f64]| (0..3).fold([0.0; 3], |s, k| along(s, corner(from, k), share[k]));
    let smooth = unit(mix(&pieces.n));
    let [a, b, c] = [0, 1, 2].map(|k| corner(&pieces.p, k));
    let (e1, e2) = (sub(b, a), sub(c, a));
    let q = &pieces.uv[t * 6..t * 6 + 6];
    let at: [f64; 2] = std::array::from_fn(|i| share[0] * q[i] + share[1] * q[2 + i] + share[2] * q[4 + i]);
    let maps = &pieces.maps[pieces.map[t] as usize];
    if maps.tile > 0.0 {
        return laid(maps, mix(&pieces.p), smooth);
    }
    let albedo = texel(&maps.colour, at[0], at[1]).map(lin);
    let mut cracks = [0.0; 3];
    if let Some(map) = &maps.normal {
        let (du1, dv1, du2, dv2) = (q[2] - q[0], q[3] - q[1], q[4] - q[0], q[5] - q[1]);
        let det = du1 * dv2 - du2 * dv1;
        if det.abs() > 1e-12 {
            let right = [0, 1, 2].map(|i| (e1[i] * dv2 - e2[i] * dv1) / det);
            let down = [0, 1, 2].map(|i| (e2[i] * du1 - e1[i] * du2) / det);
            let right = unit(along(right, smooth, -dot(right, smooth)));
            let down = unit(along(along(down, smooth, -dot(down, smooth)), right, -dot(down, right)));
            let c = texel(map, at[0], at[1]);
            let (x, y) = (c[0] * 2.0 - 1.0, c[1] * 2.0 - 1.0);
            let z = (1.0 - x * x - y * y).max(0.0).sqrt();
            cracks = sub(unit(along(along(smooth.map(|v| v * z), right, x * STRENGTH), down, y * STRENGTH)), smooth);
        }
    }
    Spot { cracks, albedo }
}

/// Ways over a half ball, more of them near its pole (cosine weighted).
const CORNER_RAYS: usize = 12;
/// How far a dark corner reaches, metres.
const CORNER_REACH: f64 = 180.0;

fn open(trees: &[&Bvh], o: V, n: V) -> f64 {
    let right = unit(cross(n, if n[2].abs() < 0.9 { [0.0, 0.0, 1.0] } else { [1.0, 0.0, 0.0] }));
    let up = cross(n, right);
    let mut free = 0;
    for i in 0..CORNER_RAYS {
        let q = (i as f64 + 0.5) / CORNER_RAYS as f64;
        // the golden angle, by a turn kept as a unit vector: the same on every computer
        let (mut cs, mut sn) = (1.0, 0.0);
        for _ in 0..i {
            (cs, sn) = (cs * -0.737_368_878 - sn * 0.675_490_294, cs * 0.675_490_294 + sn * -0.737_368_878);
        }
        let r = q.sqrt();
        let d = along(along(n.map(|v| v * (1.0 - q).sqrt()), right, r * cs), up, r * sn);
        if trees.iter().all(|t| t.ray(o, d, CORNER_REACH, Want::Any) < 0.0) {
            free += 1;
        }
    }
    f64::from(free) / CORNER_RAYS as f64
}

/// How much brighter or darker the cracks make their surface, by how far they turn it to the star.
const CRACKS: f64 = 2.8;

/// The lit faces a quarter down and a little towards Delamar's blue-grey, the shadows and what a lamp warms as they are:
/// a tipped mesh shows far more lit faces at once than the picture from above.
fn calm(c: V) -> V {
    if c[0] > c[2] * 1.15 {
        return c;
    }
    let lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let w = ((lum - 0.07) / 0.15).clamp(0.0, 1.0);
    let w = w * w * (3.0 - 2.0 * w);
    std::array::from_fn(|i| c[i] * (1.0 - w * (1.0 - 0.75 * [0.94, 1.0, 1.03][i])))
}

/// The picture for `mesh`, `size` pixels square. `others` throw shadows too (the station's own parts). `cell` is the
/// skin's: the original surface is looked for that far round it. `gain` is linear light to the picture.
///
/// As on the map's own bodies, the colour comes from the original pieces and the light from the one clean skin: the pieces
/// sit inside one another, and light worked out on them leaves black wedges wherever a ray meets a face from within.
#[allow(clippy::too_many_arguments)]
pub fn paint(skin: &Skin, mesh: &Unwrapped, pieces: &Pieces, others: &Bvh, lights: &Lights, size: usize, gain: f64) -> Picture {
    let tree = Bvh::new(&pieces.p);
    let fine = &skin.fine;
    let shape: Vec<f64> = fine.index.iter().flat_map(|&i| fine.p[i as usize]).collect();
    let clean = Bvh::new(&shape);
    let trees = [&clean, others];
    // which triangle each pixel belongs to; a rim of most of a pixel round each, so that no seam stays bare
    let mut owner = vec![u32::MAX; size * size];
    let mut deep = vec![f32::NEG_INFINITY; size * size];
    let mut shares = vec![[0.0f32; 2]; size * size];
    for (t, q) in mesh.index.chunks_exact(3).enumerate() {
        let [a, b, c] = [q[0], q[1], q[2]].map(|i| mesh.uv[i as usize].map(|v| v * size as f64));
        let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if area == 0.0 {
            continue;
        }
        let low = |i: usize| (a[i].min(b[i]).min(c[i]) - 1.0).floor().max(0.0) as usize;
        let high = |i: usize| (a[i].max(b[i]).max(c[i]) + 1.0).ceil().min(size as f64 - 1.0) as usize;
        let long = |p: [f64; 2], q: [f64; 2]| ((p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1])).sqrt().max(1e-9);
        let sides = [long(b, c), long(c, a), long(a, b)];
        for y in low(1)..=high(1) {
            for x in low(0)..=high(0) {
                let (px, py) = (x as f64 + 0.5, y as f64 + 0.5);
                let u = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
                let v = ((a[0] - px) * (b[1] - py) - (a[1] - py) * (b[0] - px)) / area;
                let w = 1.0 - u - v;
                // how far outside, in pixels: distance to a side is the share times twice the area over its length
                let off = [w, u, v].iter().zip(sides).map(|(&s, l)| s * area.abs() / l).fold(f64::INFINITY, f64::min);
                let k = y * size + x;
                if off < -0.8 || off.min(0.0) as f32 <= deep[k] {
                    continue;
                }
                let (u, v) = (u.clamp(0.0, 1.0), v.clamp(0.0, 1.0));
                let over = (u + v).max(1.0);
                owner[k] = t as u32;
                deep[k] = off.min(0.0) as f32;
                shares[k] = [(u / over) as f32, (v / over) as f32];
            }
        }
    }
    let reach = 2.5 * skin.cell;
    let mean: V = {
        let mut sum = [0.0; 3];
        for m in &pieces.maps {
            let mid = texel(&m.colour, 0.5, 0.5).map(lin);
            sum = along(sum, mid, 1.0 / pieces.maps.len() as f64);
        }
        sum
    };
    let mut data = vec![0u8; size * size * 4];
    data.par_chunks_mut(size * 4).enumerate().for_each(|(y, row)| {
        for x in 0..size {
            let k = y * size + x;
            if owner[k] == u32::MAX {
                continue;
            }
            let t = owner[k] as usize;
            let (u, v) = (f64::from(shares[k][0]), f64::from(shares[k][1]));
            let corners = [0, 1, 2].map(|j| mesh.vertex[mesh.index[t * 3 + j] as usize] as usize);
            let mix = |from: &[V], u: f64, v: f64| along(along(from[corners[0]].map(|c| c * (1.0 - u - v)), from[corners[1]], u), from[corners[2]], v);
            let (p, n) = (mix(&skin.p, u, v), unit(mix(&skin.n, u, v)));
            // colour and cracks from four spots inside the pixel, each the first original surface seen from outside
            // inwards: the game's textures are far finer than the sheet, and one spot alone turns their lines into speckle
            let [a, b, c] = [0, 1, 2].map(|j| mesh.uv[mesh.index[t * 3 + j] as usize].map(|w| w * size as f64));
            let area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            let (mut albedo, mut cracks) = ([0.0; 3], 0.0);
            for (dx, dy) in [(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)] {
                let u = (u + (dx * (c[1] - a[1]) + dy * (a[0] - c[0])) / area).clamp(0.0, 1.0);
                let v = (v + (dx * (a[1] - b[1]) + dy * (b[0] - a[0])) / area).clamp(0.0, 1.0);
                let over = (u + v).max(1.0);
                let (p, n) = (mix(&skin.p, u / over, v / over), unit(mix(&skin.n, u / over, v / over)));
                let spot = tree
                    .hit(along(p, n, reach), n.map(|w| -w), 2.0 * reach)
                    .map(|(_, tri, u, v)| original(pieces, tri, u, v))
                    .unwrap_or(Spot { cracks: [0.0; 3], albedo: mean });
                albedo = along(albedo, spot.albedo, 0.25);
                cracks += 0.25 * (1.0 + lights.cracks * dot(spot.cracks, lights.sun).clamp(-0.5, 0.5)).clamp(0.4, lights.pale);
            }
            // the light falls on the unthinned skin under this pixel, with all its edges
            let (p, n) = clean.hit(along(p, n, reach), n.map(|w| -w), 2.0 * reach).map_or((p, n), |(_, tri, u, v)| {
                let [a, b, c] = [0, 1, 2].map(|j| fine.index[tri * 3 + j] as usize);
                let mix = |from: &[V]| along(along(from[a].map(|c| c * (1.0 - u - v)), from[b], u), from[c], v);
                let [fa, fb, fc] = [a, b, c].map(|j| fine.p[j]);
                let flat = unit(cross(sub(fb, fa), sub(fc, fa)));
                let smooth = unit(mix(&fine.n));
                (mix(&fine.p), unit(along(smooth, sub(flat, smooth), lights.hard)))
            });
            let from = along(p, n, 1.0);
            let mut light = [0.0; 3];
            let mut add = |c: V, f: f64| (0..3).for_each(|i| light[i] += c[i] * f);
            // four rays a little apart: one alone gives the skin's facets ragged black teeth where the star grazes them
            let facing = dot(n, lights.sun);
            let mut star = 0.0;
            if facing > 0.0 {
                let right = unit(cross(lights.sun, [0.0, 0.0, 1.0]));
                let up = cross(right, lights.sun);
                let seen = [(-1.0, -0.4), (0.4, -1.0), (1.0, 0.4), (-0.4, 1.0)]
                    .iter()
                    .filter(|&&(a, b)| {
                        let start = along(along(along(from, n, 0.3 * skin.cell), right, a * 0.3 * skin.cell), up, b * 0.3 * skin.cell);
                        trees.iter().all(|t| t.ray(start, lights.sun, 1e5, Want::Any) < 0.0)
                    })
                    .count();
                star = facing * (lights.shade + (1.0 - lights.shade) * seen as f64 / 4.0);
            }
            // (and never quite nothing: a face turned away keeps a little too)
            add(lights.sun_light, star.max(0.3 * lights.shade) / PI);
            let ao = open(&trees, from, n);
            // `skin.crevice`: a closed corner loses of everything
            let shut = 1.0 - lights.crevice * (1.0 - ao);
            for &(way, colour) in &lights.fills {
                add(colour, dot(n, way).max(0.0) / PI * (0.35 + 0.65 * ao));
            }
            add(lights.sky_light, ao);
            for &(at, colour) in &lights.points {
                let to = sub(at, from);
                let far = dot(to, to);
                if far > lights.reach * lights.reach || far < 1.0 {
                    continue;
                }
                let long = far.sqrt();
                let way = to.map(|v| v / long);
                let facing = dot(n, way);
                if facing > 0.0 && trees.iter().all(|t| t.ray(from, way, long, Want::Any) < 0.0) {
                    add(colour, facing / PI / (4.0 * PI * far));
                }
            }
            let lit: V = std::array::from_fn(|c| (srgb((albedo[c] * light[c] * cracks * shut * gain).clamp(0.0, 1.0)) * COLD[c] * lights.tint[c]).min(1.0));
            let lit = calm(lit);
            for c in 0..3 {
                // in steps of four: the eye doesn't see it, and the picture packs a good third smaller
                row[x * 4 + c] = byte(lit[c] * 255.0).saturating_add(2) & !3;
            }
            row[x * 4 + 3] = 255;
        }
    });
    // the colours run on a few pixels past every chart, for the smaller copies the graphics card makes
    for _ in 0..4 {
        let was = data.clone();
        data.par_chunks_mut(size * 4).enumerate().for_each(|(y, row)| {
            for x in 0..size {
                if was[(y * size + x) * 4 + 3] != 0 {
                    continue;
                }
                let near = [(x.wrapping_sub(1), y), (x + 1, y), (x, y.wrapping_sub(1)), (x, y + 1)];
                let found: Vec<usize> = near.iter().filter(|&&(i, j)| i < size && j < size && was[(j * size + i) * 4 + 3] != 0).map(|&(i, j)| (j * size + i) * 4).collect();
                if found.is_empty() {
                    continue;
                }
                for c in 0..3 {
                    row[x * 4 + c] = (found.iter().map(|&k| u32::from(was[k + c])).sum::<u32>() / found.len() as u32) as u8;
                }
                row[x * 4 + 3] = 255;
            }
        });
    }
    for px in data.chunks_exact_mut(4) {
        px[3] = 255;
    }
    Picture { width: size, height: size, data }
}

#[cfg(test)]
mod tests {
    use super::super::skin::melt;
    use super::*;

    /// A box of twelve triangles, outward, each face wearing the whole picture.
    fn pieces(half: f64) -> Pieces {
        let c = |k: usize| -> V { std::array::from_fn(|i| if k >> i & 1 == 1 { half } else { -half }) };
        let mut out = Pieces::default();
        for q in [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]] {
            for t in [[0, 1, 2], [0, 2, 3]] {
                let p = t.map(|k| c(q[k]));
                let n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
                for k in 0..3 {
                    out.p.extend(p[k]);
                    out.n.extend(n);
                }
                for k in t {
                    out.uv.extend([[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]][k]);
                }
                out.map.push(0);
            }
        }
        out.maps.push(Maps { colour: Picture { width: 1, height: 1, data: vec![180, 180, 180, 255] }, normal: None, tile: 0.0, lift: 1.0 });
        out
    }

    #[test]
    fn every_corner_has_its_own_spot_on_the_picture() {
        let skin = melt(&pieces(20.0).p, 4.0, 400, 10.0, None).unwrap();
        let mesh = unwrap(&skin, 256);
        assert_eq!(mesh.index.len(), skin.index.len());
        assert!(mesh.uv.iter().flatten().all(|&v| (0.0..=1.0).contains(&v)));
        for (i, &v) in mesh.index.iter().enumerate() {
            assert_eq!(mesh.vertex[v as usize], skin.index[i]);
        }
        // the charts fill a good part of the square
        let filled: f64 = mesh.index.chunks_exact(3).map(|t| {
            let [a, b, c] = [t[0], t[1], t[2]].map(|i| mesh.uv[i as usize]);
            ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).abs() / 2.0
        }).sum();
        assert!(filled > 0.3 && filled <= 1.0, "{filled}");
    }

    #[test]
    fn the_side_towards_the_star_is_the_bright_one_with_any_number_of_threads() {
        let pieces = pieces(20.0);
        let skin = melt(&pieces.p, 4.0, 400, 10.0, None).unwrap();
        let mesh = unwrap(&skin, 128);
        let none = Bvh::new(&[]);
        let lights = Lights { sun: [0.0, 0.0, 1.0], sun_light: [3.0; 3], fills: vec![([0.0, 0.0, -1.0], [0.1; 3])], sky_light: [0.05; 3], points: Vec::new(), reach: super::LAMP_REACH, tint: [1.0; 3], cracks: super::CRACKS, shade: 0.0, hard: 0.0, pale: 1.7, crevice: 0.0 };
        let run = |threads| {
            let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build().unwrap();
            pool.install(|| paint(&skin, &mesh, &pieces, &none, &lights, 128, 1.0))
        };
        let picture = run(1);
        assert_eq!(picture.data, run(5).data);
        let at = |up: f64| {
            let t = mesh.index.chunks_exact(3).find(|t| t.iter().all(|&i| skin.n[mesh.vertex[i as usize] as usize][2] * up > 0.9)).unwrap();
            let mid: [usize; 2] = std::array::from_fn(|k| (t.iter().map(|&i| mesh.uv[i as usize][k]).sum::<f64>() / 3.0 * 128.0) as usize);
            picture.data[(mid[1] * 128 + mid[0]) * 4]
        };
        assert!(at(1.0) > at(-1.0) + 60, "{} {}", at(1.0), at(-1.0));
    }
}

#[cfg(test)]
mod packing {
    use super::{skyline, turn_tight};

    #[test]
    fn boxes_lie_inside_the_square_and_never_on_each_other() {
        let boxes: Vec<(usize, usize)> = (0..200).map(|k| (3 + k * 7 % 23, 30 - k / 8)).collect();
        let at = skyline(&boxes, 256).unwrap();
        for (i, (&(x, y), &(w, h))) in at.iter().zip(&boxes).enumerate() {
            assert!(x + w <= 256 && y + h <= 256);
            for (&(u, v), &(a, b)) in at.iter().zip(&boxes).take(i) {
                assert!(x >= u + a || u >= x + w || y >= v + b || v >= y + h);
            }
        }
        assert!(skyline(&[(200, 200), (200, 200)], 256).is_none());
    }

    #[test]
    fn a_slanted_strip_is_turned_straight() {
        let mut strip = [[0.0, 0.0], [10.0, 10.0], [9.0, 11.0], [-1.0, 1.0]];
        turn_tight(&mut strip);
        let span = |i: usize| strip.iter().fold(f64::NEG_INFINITY, |m, q| m.max(q[i])) - strip.iter().fold(f64::INFINITY, |m, q| m.min(q[i]));
        assert!(span(0) * span(1) < 21.0);
    }
}
