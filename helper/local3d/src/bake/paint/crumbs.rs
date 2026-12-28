//! The loose rocks round a station with a baked rock, as on the map's own bodies (scripts/breakers/pack.py): up to four
//! of the game's own crumbs cut down to a few hundred triangles, each drawn wherever the game has one of them, the far
//! ones pulled in close. The map draws them from the first file: `rocks` in its head, meshes `shape0` to `shape3`.

use super::super::js::{hypot, round};
use super::input::Picture;
use super::mesh;
use std::collections::HashMap;
use std::f64::consts::{PI, TAU};

type V = [f64; 3];

/// One of the game's crumbs: corners (metres, its own frame) and triangles.
pub struct Shape {
    pub p: Vec<f64>,
    pub idx: Vec<usize>,
}

/// Where the game has one of them: its middle and the radius round it (metres), and which shape.
pub struct Crumb {
    pub at: V,
    pub radius: f64,
    pub shape: usize,
}

/// A loose rock as the map draws it: place and size in body radii, which of the chosen shapes, turned how.
pub struct Rock {
    pub at: V,
    pub size: f64,
    pub shape: usize,
    pub quat: [f64; 4],
}

const TRIS: usize = 450;
const MOST: usize = 60;
const SHAPES: usize = 4;

/// A shape as the map keeps it: welded, thinned, round its own middle, the farthest corner at 1, the map's axes.
pub fn cut(s: &Shape) -> (Vec<V>, Vec<u32>) {
    let mut at: HashMap<[i64; 3], u32> = HashMap::new();
    let mut pos: Vec<f32> = Vec::new();
    let index: Vec<u32> = s
        .idx
        .iter()
        .map(|&v| {
            let q: V = [s.p[v * 3], s.p[v * 3 + 1], s.p[v * 3 + 2]];
            *at.entry(q.map(|c| round(c * 100.0))).or_insert_with(|| {
                pos.extend(q.map(|c| c as f32));
                pos.len() as u32 / 3 - 1
            })
        })
        .collect();
    let mut index = if index.len() > TRIS * 3 { mesh::simplify(&index, &pos, TRIS * 3, 1.0, 0) } else { index };
    if index.len() > TRIS * 4 {
        index = mesh::simplify_sloppy(&index, &pos, TRIS * 3, 1.0);
    }
    let mut used: HashMap<u32, u32> = HashMap::new();
    let mut corners: Vec<V> = Vec::new();
    for i in &mut index {
        *i = *used.entry(*i).or_insert_with(|| {
            let k = *i as usize * 3;
            corners.push([f64::from(pos[k]), f64::from(pos[k + 2]), -f64::from(pos[k + 1])]);
            corners.len() as u32 - 1
        });
    }
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for c in &corners {
        for i in 0..3 {
            lo[i] = lo[i].min(c[i]);
            hi[i] = hi[i].max(c[i]);
        }
    }
    let mut far = 1e-9f64;
    for c in &mut corners {
        *c = std::array::from_fn(|i| c[i] - (lo[i] + hi[i]) / 2.0);
        far = far.max(hypot(*c));
    }
    (corners.into_iter().map(|c| c.map(|v| v / far)).collect(), index)
}

/// The rocks the map shows, largest first, and which of the game's shapes they use. `radius`: metres of one body radius,
/// `body`: corners of the far rock in body radii. `scatter`: so many more drift just clear of the body, in places of
/// their own (the game's belt is not in the station's files), `grow` times the usual size.
pub fn place(crumbs: &[Crumb], radius: f64, body: &[V], scatter: usize, grow: f64) -> (Vec<Rock>, Vec<usize>) {
    let around: Vec<(f64, f64)> = body.iter().map(|p| (libm::atan2(p[2], p[0]), libm::hypot(p[0], p[2]))).collect();
    let apart = |a: f64, b: f64| libm::atan2(libm::sin(a - b), libm::cos(a - b)).abs();
    let reach = |a: f64| around.iter().filter(|&&(az, _)| apart(az, a) < 0.2).fold(1.0f64, |m, &(_, r)| m.max(r));
    let mut all: Vec<(V, f64, usize)> = crumbs.iter().map(|c| ([c.at[0] / radius, c.at[2] / radius, -c.at[1] / radius], c.radius / radius, c.shape)).collect();
    all.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0[0].total_cmp(&b.0[0])).then(a.0[2].total_cmp(&b.0[2])));
    let mut rocks: Vec<Rock> = Vec::new();
    let mut chosen: Vec<usize> = Vec::new();
    for (p, rr, shape) in all {
        if rocks.len() == MOST {
            break;
        }
        let out = libm::hypot(p[0], p[2]);
        let (mut at, mut size) = (p, rr.clamp(0.012, 0.1));
        if out > 1.7 {
            let az = libm::atan2(p[2], p[0]);
            size = (rr * 0.5).clamp(0.025, 0.09);
            let flat = (1.1 + (out - 1.0) * 0.2).max(reach(az) + size + 0.03).min(1.75);
            if flat > 1.22 && apart(az, PI / 2.0) < 38.0 * PI / 180.0 {
                continue;
            }
            at = [libm::cos(az) * flat, (p[1] * 0.3).clamp(-0.45, 0.45), libm::sin(az) * flat];
        }
        if rocks.iter().any(|r| hypot(std::array::from_fn(|i| at[i] - r.at[i])) < (size + r.size) * 0.75) {
            continue;
        }
        let shape = match chosen.iter().position(|&c| c == shape) {
            Some(k) => k,
            None if chosen.len() < SHAPES => {
                chosen.push(shape);
                chosen.len() - 1
            }
            None => rocks.len() % SHAPES,
        };
        // a turn of its own, the same on every computer
        let (a, b, c) = (super::lamps::chance(at, 5), super::lamps::chance(at, 6), super::lamps::chance(at, 7));
        let (s, t) = ((1.0 - a).sqrt(), a.sqrt());
        let quat = [s * libm::sin(TAU * b), s * libm::cos(TAU * b), t * libm::sin(TAU * c), t * libm::cos(TAU * c)];
        rocks.push(Rock { at, size, shape, quat });
    }
    for k in 0..if chosen.is_empty() { 0 } else { scatter } {
        let n = |salt| super::lamps::chance([k as f64, 0.0, 0.0], salt);
        let az = TAU * n(8) - PI;
        let size = (0.025 + 0.045 * n(9) * n(9)) * grow;
        let flat = (reach(az) + size + 0.03 + 0.45 * n(10)).min(1.7);
        if flat > 1.22 && apart(az, PI / 2.0) < 38.0 * PI / 180.0 {
            continue;
        }
        let at = [libm::cos(az) * flat, 0.5 * n(11) - 0.2, libm::sin(az) * flat];
        let (a, b, c) = (n(5), n(6), n(7));
        let (s, t) = ((1.0 - a).sqrt(), a.sqrt());
        let quat = [s * libm::sin(TAU * b), s * libm::cos(TAU * b), t * libm::sin(TAU * c), t * libm::cos(TAU * c)];
        rocks.push(Rock { at, size, shape: k % chosen.len(), quat });
    }
    (rocks, chosen)
}

fn turn([x, y, z, w]: [f64; 4], v: V) -> V {
    [
        (1.0 - 2.0 * (y * y + z * z)) * v[0] + 2.0 * (x * y - z * w) * v[1] + 2.0 * (x * z + y * w) * v[2],
        2.0 * (x * y + z * w) * v[0] + (1.0 - 2.0 * (x * x + z * z)) * v[1] + 2.0 * (y * z - x * w) * v[2],
        2.0 * (x * z - y * w) * v[0] + 2.0 * (y * z + x * w) * v[1] + (1.0 - 2.0 * (x * x + y * y)) * v[2],
    ]
}

/// The rocks into the picture from above, where nothing else is, lit as the map's shader lights them. `flat`: body radii
/// from the middle to the picture's edge, `sun`: the way to the star in the map's axes.
pub fn paint(picture: &mut Picture, rocks: &[Rock], shapes: &[(Vec<V>, Vec<u32>)], flat: f64, sun: V) {
    let side = picture.width;
    let mut depth = vec![f64::NEG_INFINITY; side * side];
    let before: Vec<bool> = picture.data.chunks_exact(4).map(|p| p[3] < 128).collect();
    for r in rocks {
        let (corners, index) = &shapes[r.shape];
        let at: Vec<V> = corners.iter().map(|&c| turn(r.quat, c)).map(|c| std::array::from_fn(|i| c[i] * r.size + r.at[i])).collect();
        for t in index.chunks_exact(3) {
            let [a, b, c] = [t[0], t[1], t[2]].map(|i| at[i as usize]);
            let (e, f): (V, V) = (std::array::from_fn(|i| b[i] - a[i]), std::array::from_fn(|i| c[i] - a[i]));
            let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
            let long = hypot(n);
            if n[1] <= 0.0 || long == 0.0 {
                continue;
            }
            let n = n.map(|v| v / long);
            let lit = (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]).max(0.0);
            let edge = (1.0 - n[1].max(0.0)).powi(2);
            let colour: [u8; 3] = std::array::from_fn(|i| (([0.014, 0.018, 0.027][i] + [0.27, 0.32, 0.38][i] * lit + [0.016, 0.022, 0.034][i] * edge) * 255.0).clamp(0.0, 255.0) as u8);
            let px = [a, b, c].map(|p| [(p[0] / flat + 1.0) / 2.0 * side as f64, (p[2] / flat + 1.0) / 2.0 * side as f64]);
            let den = (px[1][1] - px[2][1]) * (px[0][0] - px[2][0]) + (px[2][0] - px[1][0]) * (px[0][1] - px[2][1]);
            if den.abs() < 1e-9 {
                continue;
            }
            let low = |i: usize| px.iter().fold(f64::INFINITY, |m, p| m.min(p[i])).floor().max(0.0) as usize;
            let high = |i: usize| (px.iter().fold(f64::NEG_INFINITY, |m, p| m.max(p[i])).ceil().max(0.0) as usize).min(side - 1);
            for y in low(1)..=high(1) {
                for x in low(0)..=high(0) {
                    let (gx, gy) = (x as f64 + 0.5, y as f64 + 0.5);
                    let u = ((px[1][1] - px[2][1]) * (gx - px[2][0]) + (px[2][0] - px[1][0]) * (gy - px[2][1])) / den;
                    let v = ((px[2][1] - px[0][1]) * (gx - px[2][0]) + (px[0][0] - px[2][0]) * (gy - px[2][1])) / den;
                    let w = 1.0 - u - v;
                    let k = y * side + x;
                    let height = u * a[1] + v * b[1] + w * c[1];
                    if u < 0.0 || v < 0.0 || w < 0.0 || !before[k] || height <= depth[k] {
                        continue;
                    }
                    depth[k] = height;
                    picture.data[k * 4..k * 4 + 3].copy_from_slice(&colour);
                    picture.data[k * 4 + 3] = 255;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{cut, place, Crumb, Shape};

    fn crumb(at: [f64; 3], radius: f64) -> Crumb {
        Crumb { at, radius, shape: 0 }
    }

    #[test]
    fn far_rocks_come_in_close_and_two_in_one_place_are_one() {
        let all = [crumb([50.0, 0.0, 0.0], 40.0), crumb([52.0, 0.0, 0.0], 30.0), crumb([-9000.0, 0.0, 0.0], 100.0)];
        let (rocks, chosen) = place(&all, 1000.0, &[[1.0, 0.0, 0.0]], 0, 1.0);
        assert_eq!((rocks.len(), chosen), (2, vec![0]));
        assert!(rocks.iter().all(|r| r.at[0].hypot(r.at[2]) <= 1.75 && r.size <= 0.1));
        assert!(rocks.iter().all(|r| (r.quat.iter().map(|q| q * q).sum::<f64>() - 1.0).abs() < 1e-9));
        let (more, _) = place(&all, 1000.0, &[[1.0, 0.0, 0.0]], 40, 1.0);
        assert!(more.len() > 30 && more[2..].iter().all(|r| r.at[0].hypot(r.at[2]) <= 1.7 && r.at[1] >= -0.2 && r.at[1] <= 0.3));
    }

    #[test]
    fn a_shape_is_kept_round_its_middle_and_one_across() {
        let (corners, index) = cut(&Shape { p: vec![10.0, 10.0, 0.0, 30.0, 10.0, 0.0, 10.0, 30.0, 0.0], idx: vec![0, 1, 2] });
        assert_eq!(index.len(), 3);
        let far = corners.iter().map(|c| c.iter().map(|v| v * v).sum::<f64>().sqrt()).fold(0.0, f64::max);
        assert!((far - 1.0).abs() < 1e-9 && corners.iter().all(|c| c[1].abs() < 1e-9));
    }
}
