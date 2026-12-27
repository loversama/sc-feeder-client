//! A tree over triangles for rays: four boxes to a node, split where a ray is likely to pay least (binned SAH).
//!
//! The boxes are tested in f32 and padded, so they never miss a triangle; the triangles themselves are tested in f64
//! with the same sums as `scripts/paint/light.mjs`, so a ray finds the same hit here as there.

const BINS: usize = 16;
const LEAF: usize = 4;
const LEAF_MOST: usize = 15;
const PAD: f32 = 0.02;
const EMPTY: u32 = u32::MAX;
const IS_LEAF: u32 = 1 << 31;

#[derive(Clone, Copy)]
struct Box3 {
    lo: [f32; 3],
    hi: [f32; 3],
}

impl Box3 {
    const NONE: Box3 = Box3 { lo: [f32::INFINITY; 3], hi: [f32::NEG_INFINITY; 3] };
    fn grow(&mut self, o: &Box3) {
        for c in 0..3 {
            self.lo[c] = self.lo[c].min(o.lo[c]);
            self.hi[c] = self.hi[c].max(o.hi[c]);
        }
    }
    fn area(&self) -> f32 {
        let d = [self.hi[0] - self.lo[0], self.hi[1] - self.lo[1], self.hi[2] - self.lo[2]];
        if d[0] < 0.0 { 0.0 } else { d[0] * d[1] + d[1] * d[2] + d[2] * d[0] }
    }
}

/// Four children side by side: boxes by axis, so that the four are tested together.
#[repr(C, align(64))]
struct Node {
    lo: [[f32; 4]; 3],
    hi: [[f32; 4]; 3],
    child: [u32; 4],
}

/// A corner and the two edges from it.
struct Tri {
    a: [f64; 3],
    e1: [f64; 3],
    e2: [f64; 3],
}

pub struct Bvh {
    nodes: Vec<Node>,
    tris: Vec<Tri>,
    /// the number each of `tris` came in with
    ids: Vec<u32>,
}

#[derive(Clone, Copy)]
struct Item {
    bounds: Box3,
    mid: [f32; 3],
    tri: u32,
}

enum Built {
    Leaf(Box3, usize, usize),
    Two(Box3, Box<Built>, Box<Built>),
}

impl Built {
    fn bounds(&self) -> &Box3 {
        match self {
            Built::Leaf(b, ..) | Built::Two(b, ..) => b,
        }
    }
}

fn split(items: &mut [Item], from: usize) -> Built {
    let mut bounds = Box3::NONE;
    let mut mids = Box3::NONE;
    for i in items.iter() {
        bounds.grow(&i.bounds);
        mids.grow(&Box3 { lo: i.mid, hi: i.mid });
    }
    let n = items.len();
    if n <= LEAF {
        return Built::Leaf(bounds, from, n);
    }
    // the cheapest of the bin borders on all three axes
    let mut best: Option<(f32, usize, usize)> = None;
    for axis in 0..3 {
        let span = mids.hi[axis] - mids.lo[axis];
        if !(span > 0.0) {
            continue;
        }
        let scale = BINS as f32 / span;
        let mut count = [0usize; BINS];
        let mut boxes = [Box3::NONE; BINS];
        for i in items.iter() {
            let b = (((i.mid[axis] - mids.lo[axis]) * scale) as usize).min(BINS - 1);
            count[b] += 1;
            boxes[b].grow(&i.bounds);
        }
        let mut right = [(0.0f32, 0usize); BINS];
        let (mut acc, mut k) = (Box3::NONE, 0);
        for b in (1..BINS).rev() {
            acc.grow(&boxes[b]);
            k += count[b];
            right[b] = (acc.area(), k);
        }
        let (mut acc, mut k) = (Box3::NONE, 0);
        for b in 1..BINS {
            acc.grow(&boxes[b - 1]);
            k += count[b - 1];
            if k == 0 || right[b].1 == 0 {
                continue;
            }
            let cost = acc.area() * k as f32 + right[b].0 * right[b].1 as f32;
            if best.is_none_or(|(c, ..)| cost < c) {
                best = Some((cost, axis, b));
            }
        }
    }
    let mid = match best {
        Some((cost, axis, border)) => {
            if n <= LEAF_MOST && cost >= bounds.area() * (n as f32 - 1.0) {
                return Built::Leaf(bounds, from, n);
            }
            let scale = BINS as f32 / (mids.hi[axis] - mids.lo[axis]);
            let mut at = 0;
            for i in 0..n {
                if (((items[i].mid[axis] - mids.lo[axis]) * scale) as usize).min(BINS - 1) < border {
                    items.swap(at, i);
                    at += 1;
                }
            }
            at
        }
        // all middles on one spot
        None if n <= LEAF_MOST => return Built::Leaf(bounds, from, n),
        None => n / 2,
    };
    let (l, r) = items.split_at_mut(mid);
    let (l, r) = if n > 8192 {
        rayon::join(|| split(l, from), || split(r, from + mid))
    } else {
        (split(l, from), split(r, from + mid))
    };
    Built::Two(bounds, Box::new(l), Box::new(r))
}

/// Makes a four-way node of `b` and its largest children.
fn pack(b: Built, nodes: &mut Vec<Node>) -> u32 {
    let mut kids = match b {
        Built::Leaf(_, from, n) => return IS_LEAF | ((from as u32) << 4) | n as u32,
        Built::Two(_, l, r) => vec![*l, *r],
    };
    while kids.len() < 4 {
        let widest = kids
            .iter()
            .enumerate()
            .filter(|(_, k)| matches!(k, Built::Two(..)))
            .max_by(|a, b| a.1.bounds().area().total_cmp(&b.1.bounds().area()))
            .map(|(i, _)| i);
        let Some(i) = widest else { break };
        let Built::Two(_, l, r) = kids.swap_remove(i) else { unreachable!() };
        kids.push(*l);
        kids.push(*r);
    }
    let at = nodes.len();
    nodes.push(Node { lo: [[f32::INFINITY; 4]; 3], hi: [[f32::NEG_INFINITY; 4]; 3], child: [EMPTY; 4] });
    for (k, kid) in kids.into_iter().enumerate() {
        let b = *kid.bounds();
        for c in 0..3 {
            nodes[at].lo[c][k] = b.lo[c] - PAD;
            nodes[at].hi[c][k] = b.hi[c] + PAD;
        }
        let child = pack(kid, nodes);
        nodes[at].child[k] = child;
    }
    at as u32
}

/// What a ray is to find.
#[derive(Clone, Copy, PartialEq)]
pub enum Want {
    Nearest,
    Farthest,
    Any,
}

impl Bvh {
    /// `p`: nine numbers for each triangle.
    pub fn new(p: &[f64]) -> Bvh {
        let n = p.len() / 9;
        assert!(n < (1 << 27), "too many triangles");
        let mut items: Vec<Item> = (0..n)
            .map(|t| {
                let v = &p[t * 9..t * 9 + 9];
                let mut b = Box3::NONE;
                for k in 0..3 {
                    let q = [v[k * 3] as f32, v[k * 3 + 1] as f32, v[k * 3 + 2] as f32];
                    b.grow(&Box3 { lo: q, hi: q });
                }
                let mid = [(b.lo[0] + b.hi[0]) * 0.5, (b.lo[1] + b.hi[1]) * 0.5, (b.lo[2] + b.hi[2]) * 0.5];
                Item { bounds: b, mid, tri: t as u32 }
            })
            .collect();
        let mut nodes = Vec::new();
        if n > 0 {
            let root = split(&mut items, 0);
            let root = match root {
                // a single leaf still needs a node around it
                Built::Leaf(b, f, k) => Built::Two(b, Box::new(Built::Leaf(b, f, k)), Box::new(Built::Leaf(b, f, 0))),
                two => two,
            };
            pack(root, &mut nodes);
        }
        let tris = items
            .iter()
            .map(|i| {
                let v = &p[i.tri as usize * 9..i.tri as usize * 9 + 9];
                Tri { a: [v[0], v[1], v[2]], e1: [v[3] - v[0], v[4] - v[1], v[5] - v[2]], e2: [v[6] - v[0], v[7] - v[1], v[8] - v[2]] }
            })
            .collect();
        let ids = items.iter().map(|i| i.tri).collect();
        Bvh { nodes, tris, ids }
    }

    /// The hit along `o + t d` within `max` that `want` asks for, else -1.
    pub fn ray(&self, o: [f64; 3], d: [f64; 3], max: f64, want: Want) -> f64 {
        self.cast(o, d, max, want).0
    }

    /// The nearest hit: how far, which triangle, and where on it (the shares of its second and third corner).
    pub fn hit(&self, o: [f64; 3], d: [f64; 3], max: f64) -> Option<(f64, usize, f64, f64)> {
        let (t, at, u, v) = self.cast(o, d, max, Want::Nearest);
        (t >= 0.0).then(|| (t, self.ids[at] as usize, u, v))
    }

    fn cast(&self, o: [f64; 3], d: [f64; 3], mut max: f64, want: Want) -> (f64, usize, f64, f64) {
        if self.nodes.is_empty() {
            return (-1.0, 0, 0.0, 0.0);
        }
        let mut found = (0usize, 0.0, 0.0);
        let of = [o[0] as f32, o[1] as f32, o[2] as f32];
        let inv = d.map(|v| if v.abs() < 1e-12 { 1e12f32.copysign(v as f32) } else { (1.0 / v) as f32 });
        let back = [inv[0] < 0.0, inv[1] < 0.0, inv[2] < 0.0];
        let mut best = -1.0f64;
        let mut limit = (max * 1.0001) as f32 + 0.01;
        let mut stack = [(0u32, 0.0f32); 256];
        let mut top = 0;
        let mut at = 0u32;
        loop {
            if at & IS_LEAF != 0 {
                let (from, n) = (((at & !IS_LEAF) >> 4) as usize, (at & 15) as usize);
                for (which, tri) in self.tris[from..from + n].iter().enumerate() {
                    let (e1, e2) = (&tri.e1, &tri.e2);
                    let px = d[1] * e2[2] - d[2] * e2[1];
                    let py = d[2] * e2[0] - d[0] * e2[2];
                    let pz = d[0] * e2[1] - d[1] * e2[0];
                    let det = e1[0] * px + e1[1] * py + e1[2] * pz;
                    if det > -1e-9 && det < 1e-9 {
                        continue;
                    }
                    let inv = 1.0 / det;
                    let (tx, ty, tz) = (o[0] - tri.a[0], o[1] - tri.a[1], o[2] - tri.a[2]);
                    let u = (tx * px + ty * py + tz * pz) * inv;
                    if u < 0.0 || u > 1.0 {
                        continue;
                    }
                    let qx = ty * e1[2] - tz * e1[1];
                    let qy = tz * e1[0] - tx * e1[2];
                    let qz = tx * e1[1] - ty * e1[0];
                    let v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
                    if v < 0.0 || u + v > 1.0 {
                        continue;
                    }
                    let t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) * inv;
                    if t <= 0.0 || t > max {
                        continue;
                    }
                    match want {
                        Want::Any => return (t, from + which, u, v),
                        Want::Farthest => best = best.max(t),
                        Want::Nearest => {
                            best = t;
                            max = t;
                            limit = (max * 1.0001) as f32 + 0.01;
                            found = (from + which, u, v);
                        }
                    }
                }
            } else {
                let node = &self.nodes[at as usize];
                let mut near = [0.0f32; 4];
                let mut far = [limit; 4];
                for c in 0..3 {
                    let (first, last) = if back[c] { (&node.hi[c], &node.lo[c]) } else { (&node.lo[c], &node.hi[c]) };
                    for k in 0..4 {
                        let a = (first[k] - of[c]) * inv[c];
                        let b = (last[k] - of[c]) * inv[c];
                        near[k] = if a > near[k] { a } else { near[k] };
                        far[k] = if b < far[k] { b } else { far[k] };
                    }
                }
                // the nearest of the hit children goes on, the others wait, farthest deepest
                let mut first = EMPTY;
                let mut first_near = f32::INFINITY;
                let base = top;
                for k in 0..4 {
                    if near[k] <= far[k] * 1.00001 && node.child[k] != EMPTY {
                        let (mut c, mut t) = (node.child[k], near[k]);
                        if first == EMPTY {
                            (first, first_near) = (c, t);
                            continue;
                        }
                        if t < first_near {
                            std::mem::swap(&mut c, &mut first);
                            std::mem::swap(&mut t, &mut first_near);
                        }
                        let mut i = top;
                        while i > base && stack[i - 1].1 < t {
                            stack[i] = stack[i - 1];
                            i -= 1;
                        }
                        stack[i] = (c, t);
                        top += 1;
                    }
                }
                if first != EMPTY {
                    at = first;
                    continue;
                }
            }
            loop {
                if top == 0 {
                    return (best, found.0, found.1, found.2);
                }
                top -= 1;
                if stack[top].1 <= limit {
                    at = stack[top].0;
                    break;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Small triangles all over a box, against trying every one of them.
    #[test]
    fn finds_what_trying_every_triangle_finds() {
        let mut s = 1u64;
        let mut r = move || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 53) as f64
        };
        let mut p = Vec::new();
        for _ in 0..3000 {
            let a = [r() * 1000.0 - 500.0, r() * 1000.0 - 500.0, r() * 200.0 - 100.0];
            p.extend(a);
            for _ in 0..2 {
                p.extend([a[0] + r() * 40.0 - 20.0, a[1] + r() * 40.0 - 20.0, a[2] + r() * 40.0 - 20.0]);
            }
        }
        let tree = Bvh::new(&p);
        let all: Vec<Bvh> = p.chunks(9).map(Bvh::new).collect();
        let mut hits = 0;
        for i in 0..2000 {
            let o = [r() * 1000.0 - 500.0, r() * 1000.0 - 500.0, r() * 200.0 - 100.0];
            // every tenth ray runs along an axis
            let d = if i % 10 == 0 { [0.0, 0.0, -1.0] } else { [r() - 0.5, r() - 0.5, r() - 0.5] };
            let found: Vec<f64> = all.iter().map(|t| t.ray(o, d, 800.0, Want::Nearest)).filter(|&t| t > 0.0).collect();
            let near = found.iter().copied().fold(f64::INFINITY, f64::min);
            let far = found.iter().copied().fold(-1.0, f64::max);
            hits += found.len().min(1);
            assert_eq!(tree.ray(o, d, 800.0, Want::Nearest), if found.is_empty() { -1.0 } else { near });
            assert_eq!(tree.ray(o, d, 800.0, Want::Farthest), far);
            assert_eq!(tree.ray(o, d, 800.0, Want::Any) > 0.0, !found.is_empty());
        }
        assert!(hits > 100, "{hits}");
    }
}
