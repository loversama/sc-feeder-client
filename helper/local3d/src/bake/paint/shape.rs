//! What happens to a mesh before it is placed: loose bits go, open racks become boxes, parts hanging on nothing are
//! left where they are, a city's pieces are thinned.

use super::super::js::{hypot, round};
use super::input::Prim;
use std::collections::{HashMap, HashSet};

pub type Matrix = [[f64; 4]; 3];

pub struct Solid {
    /// for each part, the first index of every triangle that stays
    pub keep: Vec<Vec<usize>>,
    /// for each part and corner, the number of the piece it belongs to
    pub bit: Vec<Vec<usize>>,
}

/// Loose bits under `smallest` metres go: nothing at the map's sizes. Bits are told by the whole mesh, whatever it is
/// painted.
pub fn solid(prims: &[Prim], smallest: f64) -> Solid {
    let mut from = Vec::with_capacity(prims.len());
    let mut n = 0;
    for pr in prims {
        from.push(n);
        n += pr.p.len() / 3;
    }
    let mut root: Vec<usize> = (0..n).collect();
    fn find(root: &mut [usize], mut i: usize) -> usize {
        while root[i] != i {
            root[i] = root[root[i]];
            i = root[i];
        }
        i
    }
    let mut seen: HashMap<[i64; 3], usize> = HashMap::with_capacity(n);
    for (m, pr) in prims.iter().enumerate() {
        for i in 0..pr.p.len() / 3 {
            let key = [round(pr.p[i * 3] * 3.0), round(pr.p[i * 3 + 1] * 3.0), round(pr.p[i * 3 + 2] * 3.0)];
            match seen.get(&key) {
                Some(&other) => {
                    let a = find(&mut root, from[m] + i);
                    let b = find(&mut root, other);
                    root[a] = b;
                }
                None => {
                    seen.insert(key, from[m] + i);
                }
            }
        }
        for t in pr.idx.chunks_exact(3) {
            let a = find(&mut root, from[m] + t[0] as usize);
            let b = find(&mut root, from[m] + t[1] as usize);
            root[b] = a;
            let c = find(&mut root, from[m] + t[2] as usize);
            root[c] = a;
        }
    }
    const EMPTY: [f64; 6] = [f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    let mut boxes = vec![EMPTY; n];
    let mut bit = Vec::with_capacity(prims.len());
    for (m, pr) in prims.iter().enumerate() {
        let mut own = Vec::with_capacity(pr.p.len() / 3);
        for i in 0..pr.p.len() / 3 {
            let r = find(&mut root, from[m] + i);
            own.push(r);
            let b = &mut boxes[r];
            for c in 0..3 {
                b[c] = b[c].min(pr.p[i * 3 + c]);
                b[c + 3] = b[c + 3].max(pr.p[i * 3 + c]);
            }
        }
        bit.push(own);
    }
    let keep = prims
        .iter()
        .enumerate()
        .map(|(m, pr)| {
            (0..pr.idx.len() / 3)
                .map(|t| t * 3)
                .filter(|&t| {
                    let b = &boxes[bit[m][pr.idx[t] as usize]];
                    hypot([b[3] - b[0], b[4] - b[1], b[5] - b[2]]) >= smallest
                })
                .collect()
        })
        .collect();
    Solid { keep, bit }
}

/// An open rack or cradle: each of its solid pieces as one plain box (which parts is our choice, the paint file's
/// `boxed`). At the map's sizes a lattice is only noise.
pub fn plain_boxes(prims: &[Prim], smallest: f64) -> Prim {
    let solid = solid(prims, smallest);
    let n = prims.iter().map(|p| p.p.len() / 3).sum();
    let mut lo = vec![[f64::INFINITY; 3]; n];
    let mut hi = vec![[f64::NEG_INFINITY; 3]; n];
    let mut used = vec![false; n];
    for (at, keep) in solid.keep.iter().enumerate() {
        let pr = &prims[at];
        for &t in keep {
            let id = solid.bit[at][pr.idx[t] as usize];
            used[id] = true;
            for k in 0..3 {
                for c in 0..3 {
                    let v = pr.p[pr.idx[t + k] as usize * 3 + c];
                    lo[id][c] = lo[id][c].min(v);
                    hi[id][c] = hi[id][c].max(v);
                }
            }
        }
    }
    let mut out = Prim { material: 0, p: Vec::new(), n: Vec::new(), uv: None, idx: Vec::new() };
    for id in 0..n {
        let (a, b) = (lo[id], hi[id]);
        if !used[id] || hypot([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) < smallest * 4.0 {
            continue;
        }
        for axis in 0..3 {
            for side in [false, true] {
                let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
                let first = (out.p.len() / 3) as u32;
                for (i, j) in [(false, false), (true, false), (true, true), (false, true)] {
                    let mut q = [0.0; 3];
                    q[axis] = if side { b[axis] } else { a[axis] };
                    q[u] = if i { b[u] } else { a[u] };
                    q[v] = if j { b[v] } else { a[v] };
                    out.p.extend(q);
                    out.n.extend((0..3).map(|c| if c == axis { if side { 1.0 } else { -1.0 } } else { 0.0 }));
                }
                for t in if side { [0, 1, 2, 0, 2, 3] } else { [0, 2, 1, 0, 3, 2] } {
                    out.idx.push(first + t);
                }
            }
        }
    }
    out
}

/// Points over the surfaces of one placed mesh, no farther apart than `near`, as cells of that size.
pub fn cells(prims: &[Prim], m: &Matrix, near: f64) -> HashSet<i64> {
    let cell = |x: f64, y: f64, z: f64| (((x / near).floor() as i64 + 2048) * 4096 + ((y / near).floor() as i64 + 2048)) * 4096 + (z / near).floor() as i64 + 2048;
    let mut out = HashSet::new();
    let mut put = |a: [f64; 3], b: [f64; 3], c: [f64; 3]| {
        let q: [f64; 3] = std::array::from_fn(|r| m[r][0] * (a[0] + b[0] + c[0]) + m[r][1] * (a[1] + b[1] + c[1]) + m[r][2] * (a[2] + b[2] + c[2]) + m[r][3]);
        out.insert(cell(q[0], q[1], q[2]));
    };
    for pr in prims {
        for t in pr.idx.chunks_exact(3) {
            let [a, b, c]: [[f64; 3]; 3] = std::array::from_fn(|k| std::array::from_fn(|j| pr.p[t[k] as usize * 3 + j]));
            let long = [(a, b), (b, c), (c, a)].map(|(q, w)| hypot([q[0] - w[0], q[1] - w[1], q[2] - w[2]])).into_iter().fold(f64::NEG_INFINITY, f64::max);
            let n = (long / near).ceil().clamp(1.0, 64.0) as usize;
            let part = |v: [f64; 3], i: usize| v.map(|v| (v * i as f64) / n as f64);
            for i in 0..=n {
                for j in 0..=n - i {
                    put(part(a, i), part(b, j), part(c, n - i - j));
                }
            }
        }
    }
    out
}

/// Parts thinned to `metres`. Corners are joined by place, which gives a face that shares a place with another the picture
/// spot of whichever corner came first, and the pictures come out as long streaks. So a part that shows a picture
/// (`pictured`, only with the paint file's `thinKeepsPictures`) keeps corners with their own picture spot apart, on exactly
/// the same place, and the thinning weighs the picture's error like the shape's. A plain part has no picture to smear.
pub fn thinned(prims: Vec<Prim>, metres: f64, pictured: &[bool]) -> Vec<Prim> {
    prims
        .into_iter()
        .enumerate()
        .map(|(at_prim, mut pr)| {
            let pictures = pictured.get(at_prim).copied().unwrap_or(false);
            if !(metres != 0.0) || pr.idx.len() < 300 {
                return pr;
            }
            let mut place: HashMap<[i64; 3], usize> = HashMap::new();
            let mut at: HashMap<([i64; 3], [i64; 2]), u32> = HashMap::new();
            let mut rep = Vec::new();
            let mut pos: Vec<f32> = Vec::new();
            let mut weld: Vec<u32> = Vec::with_capacity(pr.idx.len());
            let mut spots: Vec<f32> = Vec::new();
            for &v in &pr.idx {
                let v = v as usize;
                let key = [round(pr.p[v * 3] * 10.0), round(pr.p[v * 3 + 1] * 10.0), round(pr.p[v * 3 + 2] * 10.0)];
                let first = *place.entry(key).or_insert(v);
                let spot = match &pr.uv {
                    Some(uv) if pictures => [round(uv[v * 2] * 256.0), round(uv[v * 2 + 1] * 256.0)],
                    _ => [0, 0],
                };
                weld.push(*at.entry((key, spot)).or_insert_with(|| {
                    // the same place to the last bit, or the thinning sees no seam but a crack
                    if pictures {
                        pr.p.copy_within(first * 3..first * 3 + 3, v * 3);
                    }
                    rep.push(v as u32);
                    if let Some(uv) = pr.uv.as_ref().filter(|_| pictures) {
                        spots.extend([uv[v * 2] as f32, uv[v * 2 + 1] as f32]);
                    }
                    pos.extend([pr.p[v * 3] as f32, pr.p[v * 3 + 1] as f32, pr.p[v * 3 + 2] as f32]);
                    rep.len() as u32 - 1
                }));
            }
            let out = if spots.is_empty() {
                // ErrorAbsolute and Prune
                super::mesh::simplify(&weld, &pos, 0, metres as f32, 4 | 8)
            } else {
                super::mesh::simplify_pictures(&weld, &pos, &spots, 3.0, metres as f32)
            };
            pr.idx = out.iter().map(|&k| rep[k as usize]).collect();
            pr
        })
        .collect()
}
