//! A planet's far view, made from the maps in the player's game: the height map, the climate, the ground seen from
//! space (sea depth in its alpha) and the clouds. The colours come from the caller's recipe; no planet is named here.

pub mod cover;
pub mod ground;
pub mod sites;

use crate::R;
use crate::bake::paint::input::{Picture, encode_png};
use rayon::prelude::*;
use serde_json::Value;

/// The size of the far view, and of the climate the engine reads.
const W: usize = 4096;
const H: usize = 2048;
const CLIMATE: (usize, usize) = (1024, 512);

type Rgb = [f32; 3];

/// Our own colours and the planet's numbers.
pub struct Recipe {
    low: f32,
    high: f32,
    seed: u64,
    soil: (f32, Rgb),
    wet: (f32, Rgb),
    rock: (f32, Rgb),
    snow: Rgb,
    beach: Rgb,
    deep: Rgb,
    shallow: Rgb,
    ice: Rgb,
    /// None for a planet without rivers to draw.
    pub river: Option<Rgb>,
    /// The planet's radius in metres; None for a planet without forests.
    pub radius: Option<f64>,
    /// The game files of the ground and the tree close up (`soil`, `leaves`, `crown`, `tree`, `scale`), if asked for.
    pub close_up: Option<Value>,
    /// The settlements whose buildings are painted: (our name of the place, what the game calls it).
    pub settlements: Vec<(String, String)>,
}

impl Recipe {
    pub fn read(json: &str) -> R<Self> {
        let v: Value = serde_json::from_str(json)?;
        let number = |v: &Value| v.as_f64().map(|n| n as f32).ok_or("the planet's recipe lacks a number");
        let rgb = |v: &Value| -> R<Rgb> { Ok([number(&v[0])?, number(&v[1])?, number(&v[2])?]) };
        let mixed = |v: &Value| -> R<(f32, Rgb)> { Ok((number(&v["keep"])?, rgb(&v["add"])?)) };
        Ok(Recipe {
            low: number(&v["height"]["min"])?,
            high: number(&v["height"]["max"])?,
            seed: v["cloudSeed"].as_u64().ok_or("the planet's recipe lacks cloudSeed")?,
            soil: mixed(&v["soil"])?,
            wet: mixed(&v["wet"])?,
            rock: mixed(&v["rock"])?,
            snow: rgb(&v["snow"])?,
            beach: rgb(&v["beach"])?,
            deep: rgb(&v["deep"])?,
            shallow: rgb(&v["shallow"])?,
            ice: rgb(&v["ice"])?,
            river: (!v["river"].is_null()).then(|| rgb(&v["river"])).transpose()?,
            radius: v["radius"].as_f64(),
            close_up: v.get("closeUp").cloned(),
            settlements: v.get("settlements").and_then(Value::as_object).map(|o| o.iter().filter_map(|(place, title)| Some((place.clone(), title.as_str()?.to_string()))).collect()).unwrap_or_default(),
        })
    }
}

/// The maps as the game has them: heights as 16 bit, the others as RGBA pictures of any size.
pub struct Maps {
    pub heights: Vec<u16>,
    pub climate: Picture,
    pub soil: Picture,
    pub rock: Picture,
    pub clouds: Picture,
    /// How much soil lies on the rock: bare ground is grey, soil takes the climate's colours.
    pub soil_depth: Picture,
    /// Each river's course, as parts of the map's width and height.
    pub rivers: Vec<Vec<[f64; 2]>>,
    /// What grows here, when the recipe asks for forests.
    pub plants: Option<(cover::General, Vec<cover::Rule>)>,
}

/// The height map file: raw 16 bit values behind the header. A planet with half as many each way (Nyx II) is read up to
/// the full size, so that everything after works on one size.
pub fn heights_of(file: &[u8]) -> R<Vec<u16>> {
    let body = file.get(128..).filter(|_| file.starts_with(b"DDS ")).ok_or("not the height map")?;
    let values = || body.as_chunks::<2>().0.iter().map(|&b| u16::from_le_bytes(b)).collect::<Vec<u16>>();
    if body.len() == W * H * 2 {
        Ok(values())
    } else if body.len() == W / 2 * (H / 2) * 2 {
        Ok(doubled(&values(), W / 2))
    } else {
        Err("not the height map".into())
    }
}

/// Twice as many values each way, each between the ones it came from; east and west meet, the poles don't.
fn doubled(a: &[u16], w: usize) -> Vec<u16> {
    let h = a.len() / w;
    let mut out = vec![0u16; a.len() * 4];
    out.par_chunks_mut(w * 2).enumerate().for_each(|(y, row)| {
        // where this row's middle lies among the rows it came from
        let at = (y as f32 + 0.5) / 2.0 - 0.5;
        let (top, fy) = (at.floor(), at - at.floor());
        let line = |j: f32| (j.max(0.0) as usize).min(h - 1) * w;
        let (top, low) = (line(top), line(top + 1.0));
        for (x, v) in row.iter_mut().enumerate() {
            let at = (x as f32 + 0.5) / 2.0 - 0.5;
            let (west, fx) = (at.floor(), at - at.floor());
            let (i, k) = ((west as isize).rem_euclid(w as isize) as usize, (west as isize + 1).rem_euclid(w as isize) as usize);
            let along = |line: usize| a[line + i] as f32 + (a[line + k] as f32 - a[line + i] as f32) * fx;
            *v = (along(top) + (along(low) - along(top)) * fy).round() as u16;
        }
    });
    out
}

/// The value of a key in the planet's rules file (`<body>.ale`): a chunk file whose large part is one JSON text, of
/// which only the asked parts are read.
fn value_after(rules: &[u8], key: &str) -> R<Option<Value>> {
    let key = format!("\"{key}\"");
    let Some(at) = rules.windows(key.len()).position(|w| w == key.as_bytes()) else { return Ok(None) };
    let from = at + key.len() + rules[at + key.len()..].iter().position(|&b| b == b'{').ok_or("the planet's rules are cut off")?;
    // the first value from here; what follows it is not looked at
    Ok(serde_json::Deserializer::from_slice(&rules[from..]).into_iter::<Value>().next().transpose()?)
}

/// The rivers in the planet's rules file. A file without them has none.
pub fn rivers_of(rules: &[u8]) -> R<Vec<Vec<[f64; 2]>>> {
    let Some(value) = value_after(rules, "riverParams")? else { return Ok(Vec::new()) };
    let course = |river: &Value| -> Vec<[f64; 2]> {
        river["value"]["nodes"].as_array().into_iter().flatten().filter_map(|node| {
            let p = &node["position"];
            let [x, y, z] = [p[0].as_f64()?, p[1].as_f64()?, p[2].as_f64()?];
            let r = (x * x + y * y + z * z).sqrt();
            (r > 0.0).then(|| [(y.atan2(x) / std::f64::consts::TAU).rem_euclid(1.0), 0.5 - (z / r).asin() / std::f64::consts::PI])
        }).collect()
    };
    Ok(value["data"].as_array().into_iter().flatten().map(course).collect())
}

/// Lines one pixel wide. A step that runs over the map's edge is left out.
fn draw_rivers(map: &mut [f32], rivers: &[Vec<[f64; 2]>], colour: Rgb) {
    for river in rivers {
        for step in river.windows(2) {
            let [a, b] = [step[0], step[1]];
            if (b[0] - a[0]).abs() >= 0.02 {
                continue;
            }
            let (dx, dy) = ((b[0] - a[0]) * W as f64, (b[1] - a[1]) * H as f64);
            let parts = dx.abs().max(dy.abs()).ceil().max(1.0) as usize;
            for i in 0..=parts {
                let t = i as f64 / parts as f64;
                let x = ((a[0] * W as f64 + dx * t) as usize).min(W - 1);
                let y = ((a[1] * H as f64 + dy * t) as usize).min(H - 1);
                map[(y * W + x) * 3..][..3].copy_from_slice(&colour);
            }
        }
    }
}

/// The files the engine loads, and the two numbers a build is checked by.
pub struct Far {
    pub files: Vec<(&'static str, Vec<u8>)>,
    pub land: f64,
    pub cloud: f64,
}

fn sat(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}

fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    std::array::from_fn(|c| a[c] + (b[c] - a[c]) * t)
}

/// One channel at a place given as parts of the width and height; east and west meet, the poles don't.
fn sample(p: &Picture, channel: usize, u: f32, v: f32) -> f32 {
    let (x, y) = (u * p.width as f32 - 0.5, v * p.height as f32 - 0.5);
    let (x0, y0) = (x.floor(), y.floor());
    let (fx, fy) = (x - x0, y - y0);
    let at = |dx: i64, dy: i64| {
        let i = (x0 as i64 + dx).rem_euclid(p.width as i64) as usize;
        let j = (y0 as i64 + dy).clamp(0, p.height as i64 - 1) as usize;
        p.data[(j * p.width + i) * 4 + channel] as f32
    };
    let top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
    let low = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
    top + (low - top) * fy
}

/// The mean of the pixels of `p` that one pixel of a smaller picture covers.
fn covered(p: &Picture, channel: usize, x: usize, y: usize, w: usize, h: usize) -> f32 {
    let (x0, y0) = (x * p.width / w, y * p.height / h);
    let (x1, y1) = ((x0 + 1).max((x + 1) * p.width / w), (y0 + 1).max((y + 1) * p.height / h));
    let mut sum = 0.0;
    for j in y0..y1 {
        for i in x0..x1 {
            sum += p.data[(j * p.width + i) * 4 + channel] as f32;
        }
    }
    sum / ((x1 - x0) * (y1 - y0)) as f32
}

/// The weights with which `from` pixels in a row make each of `to` pixels: a bicubic curve as wide as the step between
/// them (Pillow's default, so that the climate is the one the map was tuned with).
fn weights(from: usize, to: usize) -> Vec<(usize, Vec<f64>)> {
    let curve = |x: f64| {
        let (x, a) = (x.abs(), -0.5);
        if x < 1.0 { ((a + 2.0) * x - (a + 3.0)) * x * x + 1.0 } else if x < 2.0 { (((x - 5.0) * x + 8.0) * x - 4.0) * a } else { 0.0 }
    };
    let scale = from as f64 / to as f64;
    let wide = scale.max(1.0);
    (0..to)
        .map(|i| {
            let centre = (i as f64 + 0.5) * scale;
            let first = (centre - 2.0 * wide + 0.5).max(0.0) as usize;
            let end = ((centre + 2.0 * wide + 0.5) as usize).min(from);
            let mut w: Vec<f64> = (first..end).map(|x| curve((x as f64 + 0.5 - centre) / wide)).collect();
            let sum: f64 = w.iter().sum();
            w.iter_mut().for_each(|v| *v /= sum);
            (first, w)
        })
        .collect()
}

/// One channel of a picture made smaller: along the rows, then down the columns, in whole values after each.
fn shrink(p: &Picture, channel: usize, w: usize, h: usize) -> Vec<u8> {
    let whole = |v: f64| (v + 0.5).clamp(0.0, 255.0) as u8;
    let (along, down) = (weights(p.width, w), weights(p.height, h));
    let mut rows = vec![0u8; w * p.height];
    rows.par_chunks_mut(w).enumerate().for_each(|(y, row)| {
        for (v, (first, k)) in row.iter_mut().zip(&along) {
            *v = whole(k.iter().enumerate().map(|(i, k)| k * p.data[(y * p.width + first + i) * 4 + channel] as f64).sum());
        }
    });
    let mut out = vec![0u8; w * h];
    out.par_chunks_mut(w).zip(&down).for_each(|(row, (first, k))| {
        for (x, v) in row.iter_mut().enumerate() {
            *v = whole(k.iter().enumerate().map(|(i, k)| k * rows[(first + i) * w + x] as f64).sum());
        }
    });
    out
}

/// Takes the seam out of a map that goes round a ball: each pole's first `poles` rows lean to one value, and the
/// last `n` columns on either side lean to each other. `a` is rows of `w` pixels of `channels` values.
fn close(a: &mut [f32], w: usize, channels: usize, n: usize, poles: usize) {
    let row = w * channels;
    let h = a.len() / row;
    for south in [false, true] {
        let y = |i: usize| if south { h - 1 - i } else { i };
        let pole: Vec<f32> = (0..channels)
            .map(|c| {
                let sum: f64 = (0..2).flat_map(|i| (0..w).map(move |x| (i, x))).map(|(i, x)| a[y(i) * row + x * channels + c] as f64).sum();
                (sum / (2 * w) as f64) as f32
            })
            .collect();
        for i in 0..poles {
            let share = ((std::f32::consts::PI * i as f32 / poles as f32).cos() + 1.0) * 0.5;
            for (k, v) in a[y(i) * row..][..row].iter_mut().enumerate() {
                *v += share * (pole[k % channels] - *v);
            }
        }
    }
    for i in 0..n {
        let share = 0.5 * (1.0 - i as f32 / n as f32).powi(3);
        for line in a.chunks_exact_mut(row) {
            for c in 0..channels {
                let (west, east) = (i * channels + c, (w - 1 - i) * channels + c);
                let d = (line[west] - line[east]) * share;
                line[west] -= d;
                line[east] += d;
            }
        }
    }
}

/// A light blur (a bell curve one pixel wide), so that single steps of the height map don't read as cliffs.
fn blur(a: &[f32], w: usize) -> Vec<f32> {
    let weights: Vec<f32> = (-4i32..=4).map(|i| (-0.5 * (i * i) as f32).exp()).collect();
    let total: f32 = weights.iter().sum();
    let h = a.len() / w;
    // beyond an edge the map reads as its mirror image
    let mirror = |i: i64, n: usize| {
        let i = if i < 0 { -i - 1 } else { i };
        if i >= n as i64 { (2 * n as i64 - 1 - i) as usize } else { i as usize }
    };
    let pass = |from: &[f32], down: bool| -> Vec<f32> {
        let mut out = vec![0.0; from.len()];
        out.par_chunks_mut(w).enumerate().for_each(|(y, row)| {
            for (x, v) in row.iter_mut().enumerate() {
                let mut sum = 0.0;
                for (k, weight) in weights.iter().enumerate() {
                    let d = k as i64 - 4;
                    let at = if down { mirror(y as i64 + d, h) * w + x } else { y * w + mirror(x as i64 + d, w) };
                    sum += from[at] * weight;
                }
                *v = sum / total;
            }
        });
        out
    };
    pass(&pass(a, true), false)
}

/// Smooth noise in space, the same for the same seed.
struct Noise {
    side: usize,
    values: Vec<f32>,
}

impl Noise {
    fn new(side: usize, seed: &mut u64) -> Noise {
        let mut next = || {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            (*seed >> 11) as f64 / (1u64 << 53) as f64
        };
        // numbers around nought, spread as a bell curve
        let values = (0..side * side * side)
            .map(|_| ((-2.0 * (1.0 - next()).ln()).sqrt() * (std::f64::consts::TAU * next()).cos()) as f32)
            .collect();
        Noise { side, values }
    }

    fn at(&self, p: [f32; 3]) -> f32 {
        let base = p.map(f32::floor);
        let f: [f32; 3] = std::array::from_fn(|i| p[i] - base[i]);
        let n = self.side as i64;
        let mut sum = 0.0;
        for corner in 0..8 {
            let mut share = 1.0;
            let mut index = 0;
            for axis in 0..3 {
                let step = (corner >> axis) & 1;
                share *= if step == 1 { f[axis] } else { 1.0 - f[axis] };
                index = index * self.side + (base[axis] as i64 + step as i64).rem_euclid(n) as usize;
            }
            sum += self.values[index] * share;
        }
        sum
    }
}

fn png(rows: impl Fn(usize, &mut [u8]) + Sync) -> R<Vec<u8>> {
    let mut data = vec![255u8; W * H * 4];
    data.par_chunks_mut(W * 4).enumerate().for_each(|(y, row)| rows(y, row));
    encode_png(&Picture { width: W, height: H, data })
}

fn heights(maps: &Maps) -> Vec<u16> {
    let mut a: Vec<f32> = maps.heights.iter().map(|&v| v as f32).collect();
    close(&mut a, W, 1, 4, 3);
    a.iter().map(|&v| v.round().clamp(0.0, 65535.0) as u16).collect()
}

fn climate(maps: &Maps) -> Vec<u8> {
    let (w, h) = CLIMATE;
    let [wet, temp] = [0, 1].map(|c| shrink(&maps.climate, c, w, h));
    let mut a: Vec<f32> = wet.iter().zip(&temp).flat_map(|(&wet, &temp)| [wet as f32, temp as f32]).collect();
    close(&mut a, w, 2, 4, 5);
    a.iter().map(|&v| v.round().clamp(0.0, 255.0) as u8).collect()
}

/// The soil map at half the far view's size, its east and west edges made to meet.
fn soil_depth(maps: &Maps) -> Vec<u8> {
    let (w, h) = (W / 2, H / 2);
    let mut a = vec![0u8; w * h];
    a.par_chunks_mut(w).enumerate().for_each(|(y, row)| {
        for (x, v) in row.iter_mut().enumerate() {
            *v = covered(&maps.soil_depth, 0, x, y, w, h).round().clamp(0.0, 255.0) as u8;
        }
        let edge = ((row[0] as u16 + row[w - 1] as u16 + 1) / 2) as u8;
        row[0] = edge;
        row[w - 1] = edge;
    });
    a
}

/// The ground as seen from space, with a little light from the north west on its slopes.
fn ground(maps: &Maps, look: &Recipe) -> Vec<f32> {
    let metres = |v: u16| v as f32 * (look.high - look.low) / 65535.0 + look.low;
    let z: Vec<f32> = maps.heights.par_iter().map(|&v| metres(v)).collect();
    let soft = blur(&z, W);
    let mut out = vec![0.0f32; W * H * 3];
    out.par_chunks_mut(W * 3).enumerate().for_each(|(y, row)| {
        let v = (y as f32 + 0.5) / H as f32;
        let (up, down) = (y.saturating_sub(1), (y + 1).min(H - 1));
        for x in 0..W {
            let u = (x as f32 + 0.5) / W as f32;
            let (left, right) = (x.saturating_sub(1), (x + 1).min(W - 1));
            let gx = (soft[y * W + right] - soft[y * W + left]) / (right - left) as f32;
            let gy = (soft[down * W + x] - soft[up * W + x]) / (down - up) as f32;
            let slope = gx.hypot(gy);
            let z = z[y * W + x];
            let wet = sample(&maps.climate, 0, u, v) / 255.0;
            let temp = sample(&maps.climate, 1, u, v) / 255.0;
            let soil: Rgb = std::array::from_fn(|c| sample(&maps.soil, c, u, v));
            let rock: Rgb = std::array::from_fn(|c| sample(&maps.rock, c, u, v));
            let tinted = |from: Rgb, (keep, add): (f32, Rgb)| -> Rgb { std::array::from_fn(|c| from[c] * keep + add[c]) };
            let mut land = tinted(soil, look.soil);
            land = mix(land, tinted(soil, look.wet), sat((wet - 0.32) * 2.6) * sat((temp - 0.22) * 6.0));
            land = mix(land, tinted(rock, look.rock), sat((slope - 50.0) / 220.0 + 0.17));
            land = mix(land, look.snow, sat((0.35 - temp + sat((z - 3100.0) / 2800.0) * 0.29) * 8.0));
            land = mix(land, look.beach, sat(1.0 - z.abs() / 32.0));
            let mut sea = mix(look.deep, look.shallow, (z / 236.0).min(0.0).exp());
            sea = mix(sea, look.ice, sat((0.13 - temp) * 14.0));
            let shade = (1.0 + (gx * 0.001 - gy * 0.0014) * sat(1.0 + z / 600.0)).clamp(0.55, 1.4);
            for (c, value) in mix(sea, land, sat(z / 9.0)).into_iter().enumerate() {
                row[x * 3 + c] = (value * shade).clamp(0.0, 255.0).floor();
            }
        }
    });
    if let Some(colour) = look.river {
        draw_rivers(&mut out, &maps.rivers, colour);
    }
    close(&mut out, W, 3, 5, 6);
    out
}

/// The game's cloud cover, broken up into weather by noise that lies on the ball.
fn weather(maps: &Maps, seed: u64) -> Vec<f32> {
    let mut cover = vec![0.0f32; W * H];
    cover.par_chunks_mut(W).enumerate().for_each(|(y, row)| {
        for (x, v) in row.iter_mut().enumerate() {
            *v = sample(&maps.clouds, 2, (x as f32 + 0.5) / W as f32, (y as f32 + 0.5) / H as f32);
        }
    });
    close(&mut cover, W, 1, 30, 22);
    let mut seed = seed.max(1);
    let warp = Noise::new(32, &mut seed);
    let layers: Vec<(f32, f32, Noise)> =
        [(10.0, 0.42), (22.0, 0.29), (46.0, 0.21), (90.0, 0.15), (169.0, 0.11), (320.0, 0.08), (640.0, 0.045)]
            .into_iter()
            .map(|(scale, share)| (scale, share, Noise::new(56, &mut seed)))
            .collect();
    cover.par_chunks_mut(W).enumerate().for_each(|(y, row)| {
        let lat = (y as f32 + 0.5) * std::f32::consts::PI / H as f32;
        for (x, v) in row.iter_mut().enumerate() {
            let lon = (x as f32 + 0.5) * std::f32::consts::TAU / W as f32;
            let d = [lat.sin() * lon.cos(), lat.sin() * lon.sin(), lat.cos()];
            let swirl = warp.at(d.map(|q| q * 8.0));
            let p = [d[0] + 0.018 * swirl, d[1], d[2] - 0.014 * swirl];
            let mut amount = *v / 255.0;
            for (scale, share, noise) in &layers {
                amount += noise.at(p.map(|q| q * scale)) * share;
            }
            *v = 255.0 * sat((amount - 0.55) * 1.02);
        }
    });
    close(&mut cover, W, 1, 4, 4);
    cover
}

pub fn far(maps: &Maps, look: &Recipe) -> R<Far> {
    if maps.heights.len() != W * H {
        return Err(format!("the height map has {} values, not {W}x{H}", maps.heights.len()).into());
    }
    let height = heights(maps);
    let climate = climate(maps);
    let colours = ground(maps, look);
    // the sea's depth goes into the alpha, finest near the shore
    let terrain = png(|y, row| {
        for x in 0..W {
            let at = y * W + x;
            let z = height[at] as f32 * (look.high - look.low) / 65535.0 + look.low;
            for c in 0..3 {
                row[x * 4 + c] = colours[at * 3 + c].round().clamp(0.0, 255.0) as u8;
            }
            row[x * 4 + 3] = (128.0 + (z / 11.0).asinh() * 18.0).clamp(1.0, 255.0) as u8;
        }
    })?;
    drop(colours);
    let clouds = weather(maps, look.seed);
    let weather = png(|y, row| {
        for x in 0..W {
            row[x * 4..x * 4 + 3].fill(clouds[y * W + x].round().clamp(0.0, 255.0) as u8);
        }
    })?;
    let sea_level = (-look.low / (look.high - look.low) * 65535.0).round() as u16;
    let land = height.iter().filter(|&&v| v > sea_level).count() as f64 / height.len() as f64;
    let cloud = clouds.iter().map(|&v| v as f64).sum::<f64>() / (255.0 * clouds.len() as f64);
    let depth = soil_depth(maps);
    let mut grown = Vec::new();
    if let (Some(radius), Some((general, rules))) = (look.radius, &maps.plants) {
        let metres: Vec<f32> = height.iter().map(|&v| v as f32 * (look.high - look.low) / 65535.0 + look.low).collect();
        grown.push(("coverage.bin", cover::cover(general, rules, &metres, &depth, &climate, radius)));
        grown.push(("ecology.json", cover::ecology(general, rules)?));
    }
    let height: Vec<u8> = height.iter().flat_map(|v| v.to_le_bytes()).collect();
    let mut files = vec![("height.bin", height), ("climate.bin", climate), ("depth.bin", depth), ("terrain.png", terrain), ("weather.png", weather)];
    files.append(&mut grown);
    Ok(Far { files, land, cloud })
}

#[cfg(test)]
mod tests;
