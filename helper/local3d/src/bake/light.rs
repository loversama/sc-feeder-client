//! The light of a painted station, as `scripts/paint/light.mjs` works it out: large triangles are halved until their
//! shade agrees, corners that fall together become one, and each gets how open it is, how much of the star it sees and
//! what the hangars throw on it. The pieces and their memories of answers are the script's, so the result is too.
//!
//! A file in, a file out, little-endian; `scripts` that call it write and read them.
//!
//! In: `VLL1`, u32 triangles, rays, hangars, other rays; f64 sun azimuth, sun elevation, hangar power; hangars (3 f64);
//! other rays (ox oy oz dx dy dz max want, f64; want 0 nearest, 1 farthest); P, N (9 f64 a triangle), UV (6 f64),
//! surface (i32).
//! Out: `VLL1`, u32 triangles, corners; P, N, UV (f64), surface (i32), index (3 u32 a triangle), corners (vertex,
//! triangle, u32), open, star, hangar light (f32, side by side); other rays' hits (f64).

use super::bvh::{Bvh, Want};
use super::js::{cos, hypot, round, sin};
use crate::R;
use rayon::prelude::*;
use std::collections::HashMap;
use std::f64::consts::PI;
use std::hash::{BuildHasherDefault, Hasher};

const REACH: f64 = 220.0;
const CLEAR: f64 = 7.0;
const EDGE: f64 = 45.0;
const WIDE: f64 = 500.0;
const PIECE: usize = 4000;

/// For keys of a few whole numbers; the standard hasher is several times slower.
#[derive(Default)]
struct Mix(u64);
impl Hasher for Mix {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 29)
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.write_u64(b as u64);
        }
    }
    fn write_u64(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
    fn write_i64(&mut self, v: i64) {
        self.write_u64(v as u64);
    }
    fn write_i32(&mut self, v: i32) {
        self.write_u64(v as u64);
    }
    fn write_usize(&mut self, v: usize) {
        self.write_u64(v as u64);
    }
}
type Map<K, V> = HashMap<K, V, BuildHasherDefault<Mix>>;

/// A direction from the paint file's angles, in the model's frame (z up).
pub fn direction(az: f64, el: f64) -> [f64; 3] {
    let (a, e) = (az * PI / 180.0, el * PI / 180.0);
    [cos(a) * cos(e), -sin(a) * cos(e), sin(e)]
}

/// When a large triangle is halved; `lawn` is the surface that is split until a shadow has corners to land on.
#[derive(Clone, Copy)]
pub struct Split {
    pub edge: f64,
    pub area: f64,
    pub blade: f64,
    pub lawn: Option<i32>,
}

impl Default for Split {
    fn default() -> Split {
        Split { edge: EDGE, area: WIDE, blade: f64::INFINITY, lawn: None }
    }
}

pub struct Light {
    sun: [f64; 3],
    soft: Vec<[f64; 3]>,
    dome: Vec<[f64; 3]>,
    /// metres within which corners share an answer
    grain: f64,
    split: Split,
}

impl Light {
    pub fn new(az: f64, el: f64, rays: usize, suns: usize, grain: f64, split: Split) -> Light {
        let dome = (0..rays)
            .map(|i| {
                let u = (i as f64 + 0.5) / rays as f64;
                let a = i as f64 * PI * (3.0 - 5f64.sqrt());
                let r = u.sqrt();
                [r * cos(a), r * sin(a), (1.0 - u).sqrt()]
            })
            .collect();
        // a few directions in a narrow cone, or the shadow's edge runs in teeth from corner to corner
        let soft = [[0.0, 0.0], [2.0, 0.0], [-2.0, 0.0], [0.0, 2.0], [0.0, -2.0], [1.4, 1.4], [-1.4, -1.4]].map(|[a, e]| direction(az + a, el + e))[..suns.min(7)].to_vec();
        Light { sun: direction(az, el), soft, dome, grain, split }
    }
}

struct Sampler<'a> {
    tree: &'a Bvh,
    light: &'a Light,
    known: Map<[i64; 6], (f64, f64)>,
}

impl Sampler<'_> {
    /// A corner `v` of the triangle with middle `mid`: where it is asked from, and (how open, how much of the star).
    fn sample(&mut self, v: [f64; 3], mid: [f64; 3], n: [f64; 3]) -> ([f64; 3], (f64, f64)) {
        // from a little inside its own triangle and above it, so it doesn't meet itself at the edges
        let p: [f64; 3] = std::array::from_fn(|c| v[c] * 0.94 + mid[c] * 0.06);
        let o = [p[0] + n[0] * 1.2, p[1] + n[1] * 1.2, p[2] + n[2] * 1.2];
        if self.light.dome.is_empty() {
            return (o, (1.0, 1.0));
        }
        let g = self.light.grain;
        let key = [round(o[0] / g), round(o[1] / g), round(o[2] / g), round(n[0] * 6.0), round(n[1] * 6.0), round(n[2] * 6.0)];
        if let Some(&got) = self.known.get(&key) {
            return (o, got);
        }
        let [nx, ny, nz] = n;
        let flat = nz.abs() < 0.9;
        let u = [if flat { -ny } else { 0.0 }, if flat { nx } else { -nz }, if flat { 0.0 } else { ny }];
        let ul = hypot(u);
        let open = if ul > 0.0 {
            let a = u.map(|x| x / ul);
            let b = [ny * a[2] - nz * a[1], nz * a[0] - nx * a[2], nx * a[1] - ny * a[0]];
            let mut free = 0.0;
            for &[x, y, z] in &self.light.dome {
                let dir = [a[0] * x + b[0] * y + nx * z, a[1] * x + b[1] * y + ny * z, a[2] * x + b[2] * y + nz * z];
                let d = self.tree.ray(o, dir, REACH, Want::Nearest);
                free += if d < 0.0 { 1.0 } else { (d / REACH).sqrt() };
            }
            free / self.light.dome.len() as f64
        } else {
            f64::NAN
        };
        // the star's rays start well clear of the plate: trims lying a few metres over it are not its shadow
        let sun = self.light.sun;
        let lit = if nx * sun[0] + ny * sun[1] + nz * sun[2] > 0.0 {
            let from = [p[0] + nx * CLEAR, p[1] + ny * CLEAR, p[2] + nz * CLEAR];
            self.light.soft.iter().filter(|&&d| !(self.tree.ray(from, d, 1e5, Want::Any) > 0.0)).count() as f64 / self.light.soft.len() as f64
        } else {
            1.0
        };
        self.known.insert(key, (open, lit));
        (o, (open, lit))
    }
}

/// The triangles: nine places, nine normals and six picture spots each, and the surface.
#[derive(Default)]
pub struct Soup {
    pub p: Vec<f64>,
    pub n: Vec<f64>,
    pub uv: Vec<f64>,
    pub surf: Vec<i32>,
}

impl Soup {
    /// Takes the triangles from number `at` on out into a soup of their own.
    pub fn split_off(&mut self, at: usize) -> Soup {
        Soup { p: self.p.split_off(at * 9), n: self.n.split_off(at * 9), uv: self.uv.split_off(at * 6), surf: self.surf.split_off(at) }
    }

    /// Puts another soup's triangles behind these.
    pub fn append(&mut self, mut more: Soup) {
        self.p.append(&mut more.p);
        self.n.append(&mut more.n);
        self.uv.append(&mut more.uv);
        self.surf.append(&mut more.surf);
    }
}

type Corner = [f64; 8];

fn halve(s: &mut Sampler, out: &mut Soup, a: Corner, b: Corner, c: Corner, k: i32, depth: u32) {
    let len = |x: &Corner, y: &Corner| hypot([x[0] - y[0], x[1] - y[1], x[2] - y[2]]);
    let e = [len(&a, &b), len(&b, &c), len(&c, &a)];
    let longest = if e[0] >= e[1] && e[0] >= e[2] { 0 } else if e[1] >= e[2] { 1 } else { 2 };
    let half = (e[0] + e[1] + e[2]) / 2.0;
    let area = (half * (half - e[0]) * (half - e[1]) * (half - e[2])).max(0.0).sqrt();
    let split = s.light.split;
    let fine = split.lawn == Some(k) && e[longest] > split.blade && depth < 10;
    if fine || (e[longest] > split.edge && area > split.area && depth < 8) {
        let mean = |x: &Corner, y: &Corner| -> Corner { std::array::from_fn(|i| (x[i] + y[i]) / 2.0) };
        let mid: [f64; 3] = std::array::from_fn(|i| (a[i] + b[i] + c[i]) / 3.0);
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        let mut broken = [false; 2];
        for v in [a, b, c, mean(&a, &b), mean(&b, &c), mean(&c, &a)] {
            let (_, got) = s.sample([v[0], v[1], v[2]], mid, [v[3], v[4], v[5]]);
            for (j, x) in [got.0, got.1].into_iter().enumerate() {
                broken[j] |= x.is_nan();
                lo[j] = lo[j].min(x);
                hi[j] = hi[j].max(x);
            }
        }
        if fine || (0..2).any(|j| !broken[j] && hi[j] - lo[j] > 0.2) {
            let [x, y, z] = [[a, b, c], [b, c, a], [c, a, b]][longest];
            let m = mean(&x, &y);
            halve(s, out, x, m, z, k, depth + 1);
            halve(s, out, m, y, z, k, depth + 1);
            return;
        }
    }
    for v in [a, b, c] {
        out.p.extend_from_slice(&v[0..3]);
        out.n.extend_from_slice(&v[3..6]);
        out.uv.extend_from_slice(&v[6..8]);
    }
    out.surf.push(k);
}

pub fn refine(tree: &Bvh, light: &Light, from: &Soup) -> Soup {
    let tris = from.surf.len();
    let parts: Vec<Soup> = (0..tris.div_ceil(PIECE))
        .into_par_iter()
        .map(|piece| {
            let mut s = Sampler { tree, light, known: Map::default() };
            let mut out = Soup::default();
            for t in piece * PIECE..((piece + 1) * PIECE).min(tris) {
                let corner = |i: usize| -> Corner {
                    [from.p[i * 3], from.p[i * 3 + 1], from.p[i * 3 + 2], from.n[i * 3], from.n[i * 3 + 1], from.n[i * 3 + 2], from.uv[i * 2], from.uv[i * 2 + 1]]
                };
                halve(&mut s, &mut out, corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2), from.surf[t], 0);
            }
            out
        })
        .collect();
    let mut all = Soup::default();
    for part in parts {
        all.p.extend(part.p);
        all.n.extend(part.n);
        all.uv.extend(part.uv);
        all.surf.extend(part.surf);
    }
    all
}

/// One corner per place, direction, surface and picture spot: the index, and each one's first vertex and triangle.
pub fn join(s: &Soup) -> (Vec<u32>, Vec<[u32; 2]>) {
    let tris = s.surf.len();
    let mut keys: Map<[i64; 9], u32> = Map::default();
    let mut corners = Vec::new();
    let mut index = Vec::with_capacity(tris * 3);
    for t in 0..tris {
        for c in 0..3 {
            let v = t * 3 + c;
            let key = [
                round(s.p[v * 3] * 2.0),
                round(s.p[v * 3 + 1] * 2.0),
                round(s.p[v * 3 + 2] * 2.0),
                round(s.n[v * 3] * 20.0),
                round(s.n[v * 3 + 1] * 20.0),
                round(s.n[v * 3 + 2] * 20.0),
                s.surf[t] as i64,
                round(s.uv[v * 2] * 64.0),
                round(s.uv[v * 2 + 1] * 64.0),
            ];
            let next = corners.len() as u32;
            let i = *keys.entry(key).or_insert(next);
            if i == next {
                corners.push([v as u32, t as u32]);
            }
            index.push(i);
        }
    }
    (index, corners)
}

pub fn shade(tree: &Bvh, light: &Light, s: &Soup, corners: &[[u32; 2]], hangars: &[[f64; 3]], power: f64) -> Vec<f32> {
    let mut out = vec![0f32; corners.len() * 3];
    out.par_chunks_mut(PIECE * 3).zip(corners.par_chunks(PIECE)).for_each(|(out, corners)| {
        let mut sampler = Sampler { tree, light, known: Map::default() };
        for (out, &[v, t]) in out.chunks_mut(3).zip(corners) {
            let (v, t) = (v as usize, t as usize);
            let n = [s.n[v * 3], s.n[v * 3 + 1], s.n[v * 3 + 2]];
            let mid: [f64; 3] = std::array::from_fn(|c| (s.p[t * 9 + c] + s.p[t * 9 + 3 + c] + s.p[t * 9 + 6 + c]) / 3.0);
            let (o, got) = sampler.sample([s.p[v * 3], s.p[v * 3 + 1], s.p[v * 3 + 2]], mid, n);
            let mut warm = 0.0;
            for h in hangars {
                let d = [h[0] - o[0], h[1] - o[1], h[2] - o[2]];
                let far = hypot(d);
                if far > 260.0 {
                    continue;
                }
                let facing = (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / far;
                if facing <= 0.0 || (!light.dome.is_empty() && tree.ray(o, d.map(|x| x / far), far - 4.0, Want::Any) > 0.0) {
                    continue;
                }
                warm += (power / (4.0 * PI * PI * (far * far).max(225.0))) * facing;
            }
            out.copy_from_slice(&[got.0 as f32, got.1 as f32, warm as f32]);
        }
    });
    out
}

struct Input<'a>(&'a [u8]);
impl<'a> Input<'a> {
    fn take(&mut self, n: usize) -> R<&'a [u8]> {
        if n > self.0.len() {
            return Err("the light input ends early".into());
        }
        let (a, b) = self.0.split_at(n);
        self.0 = b;
        Ok(a)
    }
    fn u32(&mut self) -> R<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into()?))
    }
    fn f64s(&mut self, n: usize) -> R<Vec<f64>> {
        Ok(self.take(n * 8)?.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect())
    }
    fn i32s(&mut self, n: usize) -> R<Vec<i32>> {
        Ok(self.take(n * 4)?.chunks_exact(4).map(|b| i32::from_le_bytes(b.try_into().unwrap())).collect())
    }
}

/// The whole job: what is in the file `input`, into bytes. `times` gets the milliseconds of each step.
pub fn run(input: &[u8], times: &mut Vec<(&'static str, u64)>) -> R<Vec<u8>> {
    let mut at = std::time::Instant::now();
    let mut lap = |name, times: &mut Vec<_>| {
        times.push((name, at.elapsed().as_millis() as u64));
        at = std::time::Instant::now();
    };
    let mut i = Input(input);
    if i.take(4)? != b"VLL1" {
        return Err("not a light input".into());
    }
    let (tris, rays, hangars, others) = (i.u32()? as usize, i.u32()? as usize, i.u32()? as usize, i.u32()? as usize);
    let head = i.f64s(3)?;
    let hangars: Vec<[f64; 3]> = i.f64s(hangars * 3)?.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect();
    let others = i.f64s(others * 8)?;
    let mut soup = Soup { p: i.f64s(tris * 9)?, n: i.f64s(tris * 9)?, uv: i.f64s(tris * 6)?, surf: i.i32s(tris)? };
    lap("read", times);
    let tree = Bvh::new(&soup.p);
    lap("tree", times);
    let light = Light::new(head[0], head[1], rays, 7, 3.0, Split::default());
    let hits: Vec<f64> = others
        .par_chunks_exact(8)
        .map(|r| tree.ray([r[0], r[1], r[2]], [r[3], r[4], r[5]], r[6], if r[7] == 1.0 { Want::Farthest } else { Want::Nearest }))
        .collect();
    if rays > 0 {
        soup = refine(&tree, &light, &soup);
    }
    lap("refine", times);
    let (index, corners) = join(&soup);
    lap("join", times);
    let shaded = shade(&tree, &light, &soup, &corners, &hangars, head[2]);
    lap("shade", times);

    let mut out = Vec::with_capacity(16 + soup.p.len() * 8 * 2 + soup.uv.len() * 8 + index.len() * 4 + corners.len() * 20 + hits.len() * 8);
    out.extend(b"VLL1");
    out.extend((soup.surf.len() as u32).to_le_bytes());
    out.extend((corners.len() as u32).to_le_bytes());
    for list in [&soup.p, &soup.n, &soup.uv] {
        out.extend(list.iter().flat_map(|v| v.to_le_bytes()));
    }
    out.extend(soup.surf.iter().flat_map(|v| v.to_le_bytes()));
    out.extend(index.iter().flat_map(|v| v.to_le_bytes()));
    out.extend(corners.iter().flatten().flat_map(|v| v.to_le_bytes()));
    out.extend(shaded.iter().flat_map(|v| v.to_le_bytes()));
    out.extend(hits.iter().flat_map(|v| v.to_le_bytes()));
    lap("pack", times);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up place, as the bytes `run` reads: bumpy ground with slabs over parts of it, so that there are
    /// shadows to halve triangles along, and enough triangles for the ray tree to be built on several threads.
    fn made_up() -> Vec<u8> {
        const ACROSS: usize = 72;
        const CELL: f64 = 6.0;
        let high = |i: usize, j: usize| ((i * 37 + j * 91) % 23) as f64 * 0.11;
        let mut quads: Vec<([[f64; 3]; 4], i32)> = Vec::new();
        for j in 0..ACROSS {
            for i in 0..ACROSS {
                let at = |i: usize, j: usize| [i as f64 * CELL, j as f64 * CELL, high(i, j)];
                quads.push(([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], ((i + j) % 3) as i32));
            }
        }
        for k in 0..60 {
            let (x, y, z) = ((k * 53 % 400) as f64, (k * 97 % 400) as f64, 7.0 + (k % 5) as f64 * 3.0);
            quads.push(([[x, y, z], [x + 17.0, y, z], [x + 17.0, y + 13.0, z], [x, y + 13.0, z]], 3));
        }
        let (tris, others) = (quads.len() * 2, 24);
        let mut out = b"VLL1".to_vec();
        for n in [tris, 12, 1, others] {
            out.extend((n as u32).to_le_bytes());
        }
        let mut put = |values: &[f64]| values.iter().for_each(|v| out.extend(v.to_le_bytes()));
        put(&[35.0, 40.0, 900.0]); // the sun's two angles, the hangar's power
        put(&[210.0, 210.0, 5.0]);
        for k in 0..others {
            let x = (k * 17) as f64;
            put(&[x, x, 40.0, 0.0, 0.0, -1.0, 100.0, (k % 2) as f64]);
        }
        let halves = |q: &[[f64; 3]; 4]| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]];
        for (q, _) in &quads {
            halves(q).iter().flatten().for_each(|p| put(p));
        }
        (0..tris * 3).for_each(|_| put(&[0.0, 0.0, 1.0]));
        for (q, _) in &quads {
            halves(q).iter().flatten().for_each(|p| put(&[p[0] / CELL, p[1] / CELL]));
        }
        for (_, surface) in &quads {
            (0..2).for_each(|_| out.extend(surface.to_le_bytes()));
        }
        out
    }

    #[test]
    fn the_same_bytes_with_any_number_of_threads() {
        let input = made_up();
        let with = |threads: usize| {
            let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build().unwrap();
            pool.install(|| run(&input, &mut Vec::new()).map_err(|e| e.to_string())).unwrap()
        };
        let one = with(1);
        assert!(one.len() > input.len() / 2, "nothing came out");
        for threads in [3, 8] {
            assert!(with(threads) == one, "{threads} threads give other bytes than one");
        }
    }
}

#[cfg(test)]
mod soup_tests {
    use super::Soup;

    #[test]
    fn a_soup_taken_apart_and_put_together_is_the_same() {
        let soup = || Soup { p: (0..27).map(f64::from).collect(), n: (0..27).map(f64::from).collect(), uv: (0..18).map(f64::from).collect(), surf: vec![1, 2, 3] };
        let mut head = soup();
        let tail = head.split_off(1);
        assert_eq!((head.surf.clone(), tail.surf.clone(), tail.p[0], tail.uv[0]), (vec![1], vec![2, 3], 9.0, 6.0));
        head.append(tail);
        assert_eq!((head.p, head.n, head.uv, head.surf), (soup().p, soup().n, soup().uv, soup().surf));
    }
}
