//! `bore`: a pit that reads as a shallow dish from the map's distance, as a dark shaft of our own. What the game has
//! inside it below the rim goes, a few plain faces take its place, and lamps run round the top.

use super::super::light::Soup;

type V = [f64; 3];

/// Metres below the top that stay as the game has them: the rim.
const LIP: f64 = 6.0;
/// Faces round the shaft.
const SIDES: usize = 32;

pub struct Bore {
    /// the middle of the mouth, in the painter's frame
    pub at: V,
    pub radius: f64,
    pub depth: f64,
}

impl Bore {
    fn holds(&self, p: V) -> bool {
        let (x, y, down) = (p[0] - self.at[0], p[1] - self.at[1], self.at[2] - p[2]);
        down > LIP && down < self.depth && x * x + y * y < self.radius * self.radius
    }

    /// Drops the triangles of a mesh that lie wholly inside: one that reaches out stays, so no gap opens at the wall.
    pub fn cut(&self, p: &[V], index: &mut Vec<u32>) {
        *index = index.chunks_exact(3).filter(|t| !t.iter().all(|&i| self.holds(p[i as usize]))).flatten().copied().collect();
    }

    /// The same for the list of loose triangles.
    pub fn clear(&self, soup: &mut Soup) {
        let mut out = Soup { p: Vec::new(), n: Vec::new(), uv: Vec::new(), surf: Vec::new() };
        for (i, &surf) in soup.surf.iter().enumerate() {
            let p = &soup.p[i * 9..i * 9 + 9];
            if p.chunks_exact(3).all(|q| self.holds([q[0], q[1], q[2]])) {
                continue;
            }
            out.p.extend_from_slice(p);
            out.n.extend_from_slice(&soup.n[i * 9..i * 9 + 9]);
            out.uv.extend_from_slice(&soup.uv[i * 6..i * 6 + 6]);
            out.surf.push(surf);
        }
        *soup = out;
    }

    fn round(&self, i: usize, of: usize, down: f64) -> (V, V) {
        let (sin, cos) = (i as f64 / of as f64 * std::f64::consts::TAU).sin_cos();
        ([self.at[0] + cos * self.radius, self.at[1] + sin * self.radius, self.at[2] - down], [-cos, -sin, 0.0])
    }

    /// The wall and the floor, three corners to a triangle, each with its normal, all facing into the shaft.
    pub fn shaft(&self) -> Vec<(V, V)> {
        let mut out = Vec::with_capacity(SIDES * 9);
        let up = [0.0, 0.0, 1.0];
        for i in 0..SIDES {
            let (a, b) = (self.round(i, SIDES, LIP), self.round(i + 1, SIDES, LIP));
            let (c, d) = (self.round(i, SIDES, self.depth), self.round(i + 1, SIDES, self.depth));
            out.extend([a, b, c, b, d, c]);
            out.extend([([self.at[0], self.at[1], self.at[2] - self.depth], up), (c.0, up), (d.0, up)]);
        }
        out
    }

    /// Places for so many lamps round the mouth.
    pub fn rim(&self, count: usize) -> impl Iterator<Item = V> + '_ {
        (0..count).map(move |i| self.round(i, count, 0.0).0)
    }
}

#[cfg(test)]
mod tests {
    use super::{Bore, Soup};

    fn bore() -> Bore {
        Bore { at: [100.0, 0.0, 50.0], radius: 40.0, depth: 200.0 }
    }

    #[test]
    fn only_what_is_wholly_inside_goes() {
        let inside = [100.0, 0.0, 0.0, 110.0, 0.0, 0.0, 100.0, 10.0, 0.0];
        let across = [100.0, 0.0, 0.0, 200.0, 0.0, 0.0, 100.0, 10.0, 0.0];
        let rim = [100.0, 0.0, 49.0, 110.0, 0.0, 49.0, 100.0, 10.0, 49.0];
        let mut soup = Soup { p: [inside, across, rim].concat(), n: vec![0.0; 27], uv: vec![0.0; 18], surf: vec![1, 2, 3] };
        bore().clear(&mut soup);
        assert_eq!(soup.surf, [2, 3]);
        assert_eq!((soup.p.len(), soup.n.len(), soup.uv.len()), (18, 18, 12));
    }

    #[test]
    fn every_face_of_the_shaft_looks_inwards() {
        for t in bore().shaft().chunks_exact(3) {
            let (a, b): ([f64; 3], [f64; 3]) = (std::array::from_fn(|i| t[1].0[i] - t[0].0[i]), std::array::from_fn(|i| t[2].0[i] - t[0].0[i]));
            let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            assert!(n[0] * t[0].1[0] + n[1] * t[0].1[1] + n[2] * t[0].1[2] > 0.0);
        }
    }
}
