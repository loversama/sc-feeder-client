//! What a city needs that a station doesn't: ground under it (the game makes its planet's ground while you fly, so none
//! comes with the city's files). Worked out from the player's own pieces, as `scripts/paint/city.mjs` does it.

use super::super::js::{hypot, sin};
use super::mesh::simplify_locked;
use rayon::prelude::*;
use serde_json::Value;

pub struct Ground {
    pub at: Vec<f32>,
    pub normal: Vec<f32>,
    pub index: Vec<u32>,
    pub base: f64,
    far: Vec<f64>,
    cells: usize,
    wide: f64,
    step: f64,
}

impl Ground {
    fn cell(&self, v: f64) -> usize {
        (((v + self.wide / 2.0) / self.step).floor().max(0.0) as usize).min(self.cells - 1)
    }
    /// Metres from here to the nearest thing that stands on the ground.
    pub fn apart(&self, x: f64, y: f64) -> f64 {
        self.far[self.cell(y) * self.cells + self.cell(x)]
    }
}

/// Ground through the lowest points of what stands there, smooth between, rolling where nothing holds it.
/// `p`: the pieces' corners (metres, z up).
pub fn city_ground(p: &[f64], g: &Value) -> Ground {
    let wide = g["span"].as_f64().unwrap_or(f64::NAN);
    let n = g["cells"].as_u64().unwrap_or(384) as usize;
    let error = g["error"].as_f64().unwrap_or(5.0);
    let near = g["near"].as_f64().unwrap_or(260.0);
    let fine = g["fine"].as_f64().unwrap_or(500.0);
    let (x0, y0, step) = (-wide / 2.0, -wide / 2.0, wide / n as f64);
    let at = |v: f64| (((v + wide / 2.0) / step).floor().max(0.0) as usize).min(n - 1);
    let mut low = vec![f64::INFINITY; n * n];
    for q in p.chunks_exact(3) {
        let k = at(q[1]) * n + at(q[0]);
        if q[2] < low[k] {
            low[k] = q[2];
        }
    }
    // the lowest height near by, so that a deck that overhangs doesn't pull the ground up into a cone
    let r = ((near / step + 0.5).floor() as usize).max(1);
    let mut pinned = vec![f64::NAN; n * n];
    pinned.par_iter_mut().enumerate().for_each(|(k, out)| {
        if low[k] == f64::INFINITY {
            return;
        }
        let (x, y) = (k % n, k / n);
        let mut m = f64::INFINITY;
        for j in y.saturating_sub(r)..=(y + r).min(n - 1) {
            for i in x.saturating_sub(r)..=(x + r).min(n - 1) {
                m = m.min(low[j * n + i]);
            }
        }
        *out = m + 4.0;
    });
    let mut heights: Vec<f64> = pinned.iter().copied().filter(|v| !v.is_nan()).collect();
    heights.sort_by(f64::total_cmp);
    let base = heights.get(heights.len() >> 1).copied().unwrap_or(f64::NAN);
    // from coarse to fine: each size starts from the one before and settles between the pinned cells
    let mut z: Vec<f64> = Vec::new();
    let mut size = 0;
    for m in [n / 8, n / 4, n / 2, n] {
        let f = n / m;
        let mut hold = vec![f64::INFINITY; m * m];
        for y in 0..n {
            for x in 0..n {
                let (v, k) = (pinned[y * n + x], (y / f) * m + x / f);
                if v < hold[k] {
                    hold[k] = v;
                }
            }
        }
        let mut a: Vec<f64> = (0..m * m).map(|k| if z.is_empty() { base } else { z[((k / m) * size / m) * size + (k % m) * size / m] }).collect();
        let mut b = vec![0.0; m * m];
        for _ in 0..200 {
            b.par_chunks_mut(m).enumerate().for_each(|(y, row)| {
                for (x, out) in row.iter_mut().enumerate() {
                    let k = y * m + x;
                    *out = if hold[k] < f64::INFINITY {
                        hold[k]
                    } else {
                        (a[if y > 0 { k - m } else { k }] + a[if y < m - 1 { k + m } else { k }] + a[if x > 0 { k - 1 } else { k }] + a[if x < m - 1 { k + 1 } else { k }]) / 4.0
                    };
                }
            });
            std::mem::swap(&mut a, &mut b);
        }
        z = a;
        size = m;
    }
    // how far each cell is from anything built: the hills grow with it
    let mut far: Vec<f64> = pinned.iter().map(|v| if v.is_nan() { 1e9 } else { 0.0 }).collect();
    for back in [false, true] {
        for i in 0..n * n {
            let k = if back { n * n - 1 - i } else { i };
            let (x, y, d) = ((k % n) as i64, (k / n) as i64, if back { 1i64 } else { -1 });
            for (dx, dy, c) in [(d, 0, 1.0), (0, d, 1.0), (d, d, 1.41), (-d, d, 1.41)] {
                let (i2, j) = (x + dx, y + dy);
                if i2 >= 0 && i2 < n as i64 && j >= 0 && j < n as i64 {
                    far[k] = far[k].min(far[j as usize * n + i2 as usize] + c * step);
                }
            }
        }
    }
    let fract = |v: f64| v - v.floor();
    let dice = |i: f64, j: f64| fract(sin(i * 127.1 + j * 311.7) * 43758.5453);
    let noise = |x: f64, y: f64, w: f64| {
        let (i, j) = ((x / w).floor(), (y / w).floor());
        let e = |t: f64| t * t * (3.0 - 2.0 * t);
        let (u, v) = (e(x / w - i), e(y / w - j));
        (dice(i, j) * (1.0 - u) + dice(i + 1.0, j) * u) * (1.0 - v) + (dice(i, j + 1.0) * (1.0 - u) + dice(i + 1.0, j + 1.0) * u) * v - 0.5
    };
    let mut pos = vec![0f32; (n + 1) * (n + 1) * 3];
    pos.par_chunks_mut((n + 1) * 3).enumerate().for_each(|(j, row)| {
        for i in 0..=n {
            let (x, y) = (x0 + i as f64 * step, y0 + j as f64 * step);
            let (mut h, mut f) = (0.0, 0.0);
            for (dx, dy) in [(0i64, 0i64), (-1, 0), (0, -1), (-1, -1)] {
                let k = (j as i64 + dy).clamp(0, n as i64 - 1) as usize * n + (i as i64 + dx).clamp(0, n as i64 - 1) as usize;
                h += z[k] / 4.0;
                f += far[k] / 4.0;
            }
            let rise = ((f - 250.0) / 3000.0).clamp(0.0, 1.0);
            h += rise * (noise(x, y, 3600.0) * 520.0 + noise(x, y, 1100.0) * 170.0 + noise(x, y, 380.0) * 50.0);
            row[i * 3..i * 3 + 3].copy_from_slice(&[x as f32, y as f32, h as f32]);
        }
    });
    let mut index = Vec::with_capacity(n * n * 6);
    for j in 0..n {
        for i in 0..n {
            let a = (j * (n + 1) + i) as u32;
            let (b, c, d) = (a + 1, a + n as u32 + 2, a + n as u32 + 1);
            index.extend([a, b, c, a, c, d]);
        }
    }
    // where something stands the sheet stays fine: the districts' light is kept per corner and would break into shards
    // over large triangles
    let lock: Vec<u8> = (0..(n + 1) * (n + 1)).map(|k| u8::from(far[(k / (n + 1)).min(n - 1) * n + (k % (n + 1)).min(n - 1)] < fine)).collect();
    let thin = simplify_locked(&index, &pos, &lock, error as f32);
    let mut normal = vec![0f32; pos.len()];
    for j in 0..=n {
        for i in 0..=n {
            let z = |x: i64, y: i64| pos[(y.clamp(0, n as i64) as usize * (n + 1) + x.clamp(0, n as i64) as usize) * 3 + 2] as f64;
            let (ii, jj) = (i as i64, j as i64);
            let (nx, ny) = ((z(ii - 1, jj) - z(ii + 1, jj)) / (2.0 * step), (z(ii, jj - 1) - z(ii, jj + 1)) / (2.0 * step));
            let l = hypot([nx, ny, 1.0]);
            normal[(j * (n + 1) + i) * 3..(j * (n + 1) + i) * 3 + 3].copy_from_slice(&[(nx / l) as f32, (ny / l) as f32, (1.0 / l) as f32]);
        }
    }
    Ground { at: pos, normal, index: thin, base, far, cells: n, wide, step }
}
