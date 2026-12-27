//! Many rock pieces that run through one another, melted into one closed skin: how far every point of a grid is from
//! them, what of the grid is reached from outside, one surface between the two, then fewer triangles. Nothing here
//! depends on the number of threads.

use super::mesh;
use rayon::prelude::*;

/// Most grid points: above it the cells grow. Nine bytes each for the grid itself.
const POINTS: f64 = 96e6;
/// Rows of one band of the grid, each band filled on its own.
const BAND: usize = 8;

pub struct Skin {
    pub p: Vec<[f64; 3]>,
    pub n: Vec<[f64; 3]>,
    pub index: Vec<u32>,
    /// the cell that was used, metres
    pub cell: f64,
    pub points: usize,
    /// triangles before they were reduced
    pub full: usize,
    /// the skin before it was thinned: the picture is lit from this one, or it looks melted
    pub fine: Surface,
}

pub struct Surface {
    pub p: Vec<[f64; 3]>,
    pub n: Vec<[f64; 3]>,
    pub index: Vec<u32>,
}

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

/// The point of a triangle nearest to `p` (Ericson, Real-Time Collision Detection).
fn nearest(p: V, a: V, b: V, c: V) -> V {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
    let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 {
        return a;
    }
    let bp = sub(p, b);
    let (d3, d4) = (dot(ab, bp), dot(ac, bp));
    if d3 >= 0.0 && d4 <= d3 {
        return b;
    }
    let vc = d1 * d4 - d3 * d2;
    if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
        return along(a, ab, d1 / (d1 - d3));
    }
    let cp = sub(p, c);
    let (d5, d6) = (dot(ab, cp), dot(ac, cp));
    if d6 >= 0.0 && d5 <= d6 {
        return c;
    }
    let vb = d5 * d2 - d1 * d6;
    if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
        return along(a, ac, d2 / (d2 - d6));
    }
    let va = d3 * d6 - d5 * d4;
    if va <= 0.0 && d4 >= d3 && d5 >= d6 {
        return along(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    }
    let sum = va + vb + vc;
    if !(sum.abs() > 0.0) {
        return a;
    }
    along(along(a, ab, vb / sum), ac, vc / sum)
}

struct Grid {
    lo: V,
    cell: f64,
    n: [usize; 3],
}

impl Grid {
    fn at(&self, x: usize, y: usize, z: usize) -> V {
        [self.lo[0] + x as f64 * self.cell, self.lo[1] + y as f64 * self.cell, self.lo[2] + z as f64 * self.cell]
    }
}

fn corner(tris: &[f64], t: usize, k: usize) -> V {
    let at = t * 9 + k * 3;
    [tris[at], tris[at + 1], tris[at + 2]]
}

/// For every grid point near the pieces: the distance to them and the triangle it is to (the first of equals).
fn distances(g: &Grid, tris: &[f64], reach: f64) -> (Vec<f32>, Vec<u32>) {
    let [nx, ny, nz] = g.n;
    let count = nx * ny * nz;
    let mut d = vec![f32::INFINITY; count];
    let mut who = vec![u32::MAX; count];
    let span = |lo: f64, hi: f64, axis: usize| {
        let a = ((lo - reach - g.lo[axis]) / g.cell).ceil().max(0.0) as usize;
        let b = ((hi + reach - g.lo[axis]) / g.cell).floor().min(g.n[axis] as f64 - 1.0);
        (a, if b < 0.0 { 0 } else { b as usize + 1 })
    };
    let bounds = |t: usize, axis: usize| {
        let v = [0, 1, 2].map(|k| tris[t * 9 + k * 3 + axis]);
        (v[0].min(v[1]).min(v[2]), v[0].max(v[1]).max(v[2]))
    };
    let mut bands: Vec<Vec<u32>> = vec![Vec::new(); nz.div_ceil(BAND)];
    for t in 0..tris.len() / 9 {
        let (lo, hi) = bounds(t, 2);
        let (a, b) = span(lo, hi, 2);
        if a < b {
            for band in a / BAND..=(b - 1) / BAND {
                bands[band].push(t as u32);
            }
        }
    }
    d.par_chunks_mut(nx * ny * BAND).zip(who.par_chunks_mut(nx * ny * BAND)).zip(&bands).enumerate().for_each(|(band, ((d, who), some))| {
        let (first, past) = (band * BAND, band * BAND + d.len() / (nx * ny));
        for &t in some {
            let [a, b, c] = [0, 1, 2].map(|k| corner(tris, t as usize, k));
            let [x, y, z] = [0, 1, 2].map(|axis| {
                let (lo, hi) = bounds(t as usize, axis);
                span(lo, hi, axis)
            });
            let normal = cross(sub(b, a), sub(c, a));
            let long = dot(normal, normal).sqrt();
            for k in z.0.max(first)..z.1.min(past) {
                for j in y.0..y.1 {
                    for i in x.0..x.1 {
                        let p = g.at(i, j, k);
                        // farther from its plane than the reach: farther from the triangle too
                        if long > 0.0 && dot(sub(p, a), normal).abs() > reach * long {
                            continue;
                        }
                        let away = sub(p, nearest(p, a, b, c));
                        let far = dot(away, away).sqrt();
                        let q = ((k - first) * ny + j) * nx + i;
                        if far <= reach && (far as f32) < d[q] {
                            d[q] = far as f32;
                            who[q] = t;
                        }
                    }
                }
            }
        }
    });
    (d, who)
}

/// The points reached from the grid's edge without coming nearer to the pieces than `shell`.
fn outside(g: &Grid, d: &[f32], shell: f32) -> Vec<bool> {
    let [nx, ny, nz] = g.n;
    let mut out = vec![false; d.len()];
    let mut todo: Vec<u32> = vec![0];
    out[0] = true;
    let steps = [1isize, -1, nx as isize, -(nx as isize), (nx * ny) as isize, -((nx * ny) as isize)];
    while let Some(q) = todo.pop() {
        let q = q as usize;
        let (x, y, z) = (q % nx, q / nx % ny, q / (nx * ny));
        let open = [x + 1 < nx, x > 0, y + 1 < ny, y > 0, z + 1 < nz, z > 0];
        for (step, open) in steps.iter().zip(open) {
            if !open {
                continue;
            }
            let to = (q as isize + step) as usize;
            if !out[to] && d[to] > shell {
                out[to] = true;
                todo.push(to as u32);
            }
        }
    }
    out
}

/// One vertex in every cube the surface passes through, one quad for every grid edge it crosses (surface nets).
/// `value` is above zero outside. The grid's edge must be outside everywhere, so that the surface closes.
fn surface(g: &Grid, value: &[f32]) -> (Vec<V>, Vec<u32>) {
    let [nx, ny, nz] = g.n;
    let id = |x: usize, y: usize, z: usize| (z * ny + y) * nx + x;
    let mut p: Vec<V> = Vec::new();
    let mut index: Vec<u32> = Vec::new();
    // the vertices of the two layers of cubes a quad reaches into
    let mut below = vec![u32::MAX; nx * ny];
    let mut here = vec![u32::MAX; nx * ny];
    for z in 0..nz - 1 {
        here.fill(u32::MAX);
        for y in 0..ny - 1 {
            for x in 0..nx - 1 {
                let v: [f32; 8] = std::array::from_fn(|k| value[id(x + (k & 1), y + (k >> 1 & 1), z + (k >> 2))]);
                let inside = v.iter().filter(|&&v| v <= 0.0).count();
                if inside == 0 || inside == 8 {
                    continue;
                }
                let mut sum = [0.0; 3];
                let mut crossings = 0.0;
                for a in 0..8 {
                    for bit in [1, 2, 4] {
                        let b = a | bit;
                        if a == b || (v[a] <= 0.0) == (v[b] <= 0.0) {
                            continue;
                        }
                        let t = f64::from(v[a]) / (f64::from(v[a]) - f64::from(v[b]));
                        for c in 0..3 {
                            let (from, to) = ((a >> c & 1) as f64, (b >> c & 1) as f64);
                            sum[c] += from + (to - from) * t;
                        }
                        crossings += 1.0;
                    }
                }
                let at = g.at(x, y, z);
                here[y * nx + x] = p.len() as u32;
                p.push(std::array::from_fn(|c| at[c] + sum[c] / crossings * g.cell));
            }
        }
        // the grid edges along each axis that start in this layer of points
        for y in 0..ny - 1 {
            for x in 0..nx - 1 {
                let inside = value[id(x, y, z)] <= 0.0;
                let mut quad = |q: [u32; 4], turned: bool| {
                    let q = if turned { [q[0], q[3], q[2], q[1]] } else { q };
                    index.extend([q[0], q[1], q[2], q[0], q[2], q[3]]);
                };
                let cube = |layer: &[u32], x: usize, y: usize| layer[y * nx + x];
                // along z: the four cubes round it are in this layer
                if x > 0 && y > 0 && (value[id(x, y, z + 1)] <= 0.0) != inside {
                    quad([cube(&here, x - 1, y - 1), cube(&here, x, y - 1), cube(&here, x, y), cube(&here, x - 1, y)], !inside);
                }
                if z > 0 && y > 0 && (value[id(x + 1, y, z)] <= 0.0) != inside {
                    quad([cube(&below, x, y - 1), cube(&below, x, y), cube(&here, x, y), cube(&here, x, y - 1)], !inside);
                }
                if z > 0 && x > 0 && (value[id(x, y + 1, z)] <= 0.0) != inside {
                    quad([cube(&below, x - 1, y), cube(&here, x - 1, y), cube(&here, x, y), cube(&below, x, y)], !inside);
                }
            }
        }
        std::mem::swap(&mut below, &mut here);
    }
    (p, index)
}

/// The small parts that hang in the open: with `near` metres and `main` cubic metres, a part that holds less than
/// `main` stays only if one that holds that much comes within `near` of it.
#[derive(Clone, Copy)]
pub struct Loose {
    pub near: f64,
    pub main: f64,
}

/// The triangles of the parts that hold at least `least` cubic metres and are not loose.
fn big_parts(p: &[V], index: &[u32], least: f64, loose: Option<Loose>) -> Vec<u32> {
    fn root(up: &mut [u32], mut i: u32) -> u32 {
        while up[i as usize] != i {
            up[i as usize] = up[up[i as usize] as usize];
            i = up[i as usize];
        }
        i
    }
    let mut up: Vec<u32> = (0..p.len() as u32).collect();
    for t in index.chunks_exact(3) {
        for k in 1..3 {
            let (a, b) = (root(&mut up, t[0]), root(&mut up, t[k]));
            up[a.max(b) as usize] = a.min(b);
        }
    }
    let mut volume = vec![0.0f64; p.len()];
    for t in index.chunks_exact(3) {
        let [a, b, c] = [t[0], t[1], t[2]].map(|i| p[i as usize]);
        volume[root(&mut up, t[0]) as usize] += dot(a, cross(b, c)) / 6.0;
    }
    let part: Vec<usize> = (0..p.len() as u32).map(|i| root(&mut up, i) as usize).collect();
    let mut stays: Vec<bool> = part.iter().map(|&r| volume[r] >= least).collect();
    if let Some(Loose { near, main }) = loose {
        let cell = |q: V| q.map(|v| (v / near.max(1.0)).floor() as i64);
        let mains: std::collections::HashSet<[i64; 3]> = (0..p.len()).filter(|&i| volume[part[i]] >= main).map(|i| cell(p[i])).collect();
        let mut close = vec![false; p.len()];
        for i in 0..p.len() {
            let [x, y, z] = cell(p[i]);
            if (-1..=1).any(|a| (-1..=1).any(|b| (-1..=1).any(|c| mains.contains(&[x + a, y + b, z + c])))) {
                close[part[i]] = true;
            }
        }
        for i in 0..p.len() {
            stays[i] &= close[part[i]];
        }
    }
    index.chunks_exact(3).filter(|t| stays[t[0] as usize]).flatten().copied().collect()
}

/// Normals of a mesh, each vertex the mean of its triangles by their size.
fn normals(p: &[V], index: &[u32]) -> Vec<V> {
    let mut n = vec![[0.0; 3]; p.len()];
    for t in index.chunks_exact(3) {
        let [a, b, c] = [t[0], t[1], t[2]].map(|i| p[i as usize]);
        let face = cross(sub(b, a), sub(c, a));
        for &i in t {
            n[i as usize] = along(n[i as usize], face, 1.0);
        }
    }
    for q in &mut n {
        let long = dot(*q, *q).sqrt();
        *q = if long > 0.0 { q.map(|v| v / long) } else { [0.0, 0.0, 1.0] };
    }
    n
}

/// `tris`: nine numbers a triangle, metres. `cell`: the grid's; what is thinner than about two cells may close up.
/// `target`: triangles of the skin. `least`: parts holding less than this many cubic metres are dropped.
pub fn melt(tris: &[f64], cell: f64, target: usize, least: f64, loose: Option<Loose>) -> Option<Skin> {
    if tris.len() < 9 {
        return None;
    }
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for q in tris.chunks_exact(3) {
        for c in 0..3 {
            lo[c] = lo[c].min(q[c]);
            hi[c] = hi[c].max(q[c]);
        }
    }
    let mut cell = cell.max(0.01);
    let size = |cell: f64| -> [usize; 3] { std::array::from_fn(|c| ((hi[c] - lo[c]) / cell).ceil() as usize + 9) };
    while size(cell).iter().map(|&n| n as f64).product::<f64>() > POINTS {
        cell *= 1.05;
    }
    let g = Grid { lo: lo.map(|v| v - 4.0 * cell), cell, n: size(cell) };
    let points = g.n.iter().product();
    let reach = 2.0 * cell;
    // half a cube's diagonal: the flood cannot slip between two points through a wall
    let shell = 0.87 * cell;
    let (d, who) = distances(&g, tris, reach);
    let out = outside(&g, &d, shell as f32);
    let value: Vec<f32> = d
        .par_iter()
        .zip(&out)
        .map(|(&d, &out)| {
            let off = d.min(reach as f32) - shell as f32;
            if out { off.max(1e-3) } else if off <= 0.0 { off } else { -(cell as f32) }
        })
        .collect();
    drop(d);
    let (mut p, index) = surface(&g, &value);
    drop(value);
    let index = big_parts(&p, &index, least, loose);
    // The surface stands one shell outside the pieces: back onto them, to the nearest point of the triangles the grid
    // points round each vertex know.
    let [nx, ny, _] = g.n;
    let pull = |q: &V| {
        let base: [usize; 3] = std::array::from_fn(|c| ((q[c] - g.lo[c]) / g.cell).floor() as usize);
        let mut best: Option<(f64, V)> = None;
        for k in 0..8 {
            let at = ((base[2] + (k >> 2)) * ny + base[1] + (k >> 1 & 1)) * nx + base[0] + (k & 1);
            let Some(&t) = who.get(at).filter(|&&t| t != u32::MAX) else { continue };
            let [a, b, c] = [0, 1, 2].map(|k| corner(tris, t as usize, k));
            let to = nearest(*q, a, b, c);
            let away = sub(*q, to);
            let far = dot(away, away);
            if best.is_none_or(|(least, _)| far < least) {
                best = Some((far, to));
            }
        }
        best.filter(|&(far, _)| far <= reach * reach).map_or(*q, |(_, to)| along(*q, sub(to, *q), 0.9))
    };
    p = p.par_iter().map(pull).collect();
    drop(who);
    drop(out);
    let full = index.len() / 3;
    let flat: Vec<f32> = p.iter().flat_map(|q| q.map(|v| v as f32)).collect();
    let fewer = if full > target { mesh::simplify(&index, &flat, target * 3, 0.05, 0) } else { index.clone() };
    drop(flat);
    let fine = Surface { n: normals(&p, &index), p, index };
    let mut to = vec![u32::MAX; fine.p.len()];
    let mut kept = Vec::new();
    let index: Vec<u32> = fewer
        .iter()
        .map(|&i| {
            if to[i as usize] == u32::MAX {
                to[i as usize] = kept.len() as u32;
                kept.push(fine.p[i as usize]);
            }
            to[i as usize]
        })
        .collect();
    let n = normals(&kept, &index);
    (!index.is_empty()).then_some(Skin { p: kept, n, index, cell, points, full, fine })
}

#[cfg(test)]
mod tests {
    use super::{melt, nearest};
    use std::collections::HashMap;

    /// The twelve triangles of a box, outward.
    fn cube(out: &mut Vec<f64>, at: [f64; 3], half: f64) {
        let c = |k: usize| -> [f64; 3] { std::array::from_fn(|i| at[i] + if k >> i & 1 == 1 { half } else { -half }) };
        for q in [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]] {
            for t in [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] {
                for k in t {
                    out.extend(c(k));
                }
            }
        }
    }

    fn closed(index: &[u32]) -> bool {
        let mut edges: HashMap<(u32, u32), i32> = HashMap::new();
        for t in index.chunks_exact(3) {
            for k in 0..3 {
                let (a, b) = (t[k], t[(k + 1) % 3]);
                *edges.entry((a.min(b), a.max(b))).or_default() += if a < b { 1 } else { -1 };
            }
        }
        edges.values().all(|&n| n == 0)
    }

    fn volume(p: &[[f64; 3]], index: &[u32]) -> f64 {
        index
            .chunks_exact(3)
            .map(|t| {
                let [a, b, c] = [t[0], t[1], t[2]].map(|i| p[i as usize]);
                (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
            })
            .sum()
    }

    fn overlapping() -> Vec<f64> {
        let mut tris = Vec::new();
        cube(&mut tris, [0.0, 0.0, 0.0], 10.0);
        cube(&mut tris, [12.0, 3.0, 1.0], 10.0);
        // wholly inside the first one
        cube(&mut tris, [-2.0, 0.0, 0.0], 3.0);
        // a crumb on its own
        cube(&mut tris, [60.0, 0.0, 0.0], 1.0);
        tris
    }

    #[test]
    fn overlapping_pieces_become_one_closed_skin() {
        let skin = melt(&overlapping(), 1.0, 100_000, 100.0, None).unwrap();
        assert!(closed(&skin.index));
        // two cubes of 8000 less their overlap (8 x 17 x 19); the inner cube adds nothing, the crumb is gone
        let union = 16000.0 - 8.0 * 17.0 * 19.0;
        let have = volume(&skin.p, &skin.index);
        assert!((have - union).abs() < union * 0.05, "{have} for {union}");
        assert!(skin.p.iter().all(|q| q[0] < 30.0));
        // nothing of the skin is inside either cube
        let deep = |q: &[f64; 3], at: [f64; 3]| (0..3).all(|c| (q[c] - at[c]).abs() < 8.5);
        assert!(!skin.p.iter().any(|q| deep(q, [0.0; 3]) || deep(q, [12.0, 3.0, 1.0])));
    }

    #[test]
    fn the_skin_is_reduced_and_stays_closed() {
        let full = melt(&overlapping(), 1.0, 1_000_000, 100.0, None).unwrap();
        let few = melt(&overlapping(), 1.0, 300, 100.0, None).unwrap();
        assert!(few.index.len() / 3 <= 330 && full.index.len() / 3 > 2000);
        assert!(closed(&few.index));
    }

    #[test]
    fn the_same_with_any_number_of_threads() {
        let run = |threads| {
            let pool = rayon::ThreadPoolBuilder::new().num_threads(threads).build().unwrap();
            let skin = pool.install(|| melt(&overlapping(), 0.7, 500, 100.0, None).unwrap());
            (skin.p.iter().flatten().map(|v| v.to_bits()).collect::<Vec<_>>(), skin.index)
        };
        assert_eq!(run(1), run(7));
    }

    #[test]
    fn the_nearest_point_of_a_triangle() {
        let (a, b, c) = ([0.0, 0.0, 0.0], [2.0, 0.0, 0.0], [0.0, 2.0, 0.0]);
        assert_eq!(nearest([0.5, 0.5, 3.0], a, b, c), [0.5, 0.5, 0.0]);
        assert_eq!(nearest([-1.0, -1.0, 0.0], a, b, c), a);
        assert_eq!(nearest([1.0, -1.0, 0.0], a, b, c), [1.0, 0.0, 0.0]);
        assert_eq!(nearest([2.0, 2.0, 0.0], a, b, c), [1.0, 1.0, 0.0]);
    }
}
