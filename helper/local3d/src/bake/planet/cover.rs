//! Where the forests are. The rules come from the planet's own files; the evaluation is the one the map's engine uses for
//! single trees (utils/starmap/planet/cover.ts on the website), run once for the whole planet.

use super::{CLIMATE, H, W};
use crate::R;
use rayon::prelude::*;
use serde_json::{Map, Value, json};

/// What the rules file says about the whole planet.
pub struct General {
    /// The climate assets the planet uses, in the file's order.
    pub assets: Vec<String>,
    rain: [f64; 2],
    degrees: [f64; 2],
    soil: f64,
    kept: Map<String, Value>,
}

/// The `General` part of the planet's rules file (`<body>.ale`).
pub fn general_of(rules: &[u8]) -> R<General> {
    let v = super::value_after(rules, "General")?.ok_or("the planet's rules file has no general part")?;
    let number = |v: &Value| v.as_f64().ok_or("the planet's rules lack a number");
    let range = |key: &str| -> R<[f64; 2]> { Ok([number(&v[key][0])?, number(&v[key][1])?]) };
    let assets = v["uniqueClimateAssetsGUIDs"].as_array().ok_or("the planet's rules list no plants")?;
    Ok(General {
        assets: assets.iter().filter_map(|a| a.as_str().map(str::to_ascii_lowercase)).collect(),
        rain: range("vAnnualRainfallRange")?,
        degrees: range("vTemperatureRange")?,
        soil: number(&v["fMaxSoilDepth"])?,
        kept: ["vTemperatureRange", "vAnnualRainfallRange", "fMaxSoilDepth"].iter().map(|&k| (k.to_string(), v[k].clone())).collect(),
    })
}

/// One kind of tree and where it grows.
pub struct Rule {
    shown: Value,
    lies_low: bool,
    skip: bool,
    scarce: bool,
    slope: [f64; 2],
    elevation: [f64; 2],
    rain: [f64; 2],
    degrees: [f64; 2],
    soil: [f64; 2],
}

/// A climate asset file as a tree rule, with its id; None for what is not a tree.
pub fn rule_of(file: &[u8]) -> Option<(String, Rule)> {
    let from = file.iter().position(|&b| b == b'{')?;
    let v = serde_json::Deserializer::from_slice(&file[from..]).into_iter::<Value>().next()?.ok()?;
    let paths = v["subAssets"].as_array()?;
    if !paths.iter().any(|a| a["geomPath"].as_str().is_some_and(|p| p.contains("/tree"))) {
        return None;
    }
    let first = paths.first()?["geomPath"].as_str()?;
    let model = first.rsplit('/').next()?;
    let name = first.split('/').nth(4).unwrap_or(model);
    let number = |key: &str| v[key].as_f64();
    let pair = |a: &str, b: &str| Some([number(a)?, number(b)?]);
    let mut shown = json!({ "name": name, "model": model });
    for key in ["GUID", "minElevation", "maxElevation", "minAnnualRainfall", "maxAnnualRainfall", "minTemperature", "maxTemperature",
        "soilDepthMin", "soilDepthMax", "bExcludeFromSnow", "soilExclusionMask", "sparsity", "vSlopeRangeDeg"] {
        shown[key] = v[key].clone();
    }
    let rule = Rule {
        lies_low: v["bExcludeFromSnow"].as_bool()?,
        skip: model.contains("stump") || model.contains("dead"),
        scarce: name.starts_with("yucca"),
        slope: [v["vSlopeRangeDeg"][0].as_f64()?, v["vSlopeRangeDeg"][1].as_f64()?],
        elevation: pair("minElevation", "maxElevation")?,
        rain: pair("minAnnualRainfall", "maxAnnualRainfall")?,
        degrees: pair("minTemperature", "maxTemperature")?,
        soil: pair("soilDepthMin", "soilDepthMax")?,
        shown,
    };
    Some((v["GUID"].as_str()?.to_ascii_lowercase(), rule))
}

/// The rules file the engine loads.
pub fn ecology(general: &General, rules: &[Rule]) -> R<Vec<u8>> {
    let mut out = general.kept.clone();
    out.insert("rules".into(), rules.iter().map(|r| r.shown.clone()).collect());
    Ok(serde_json::to_vec(&out)?)
}

fn ramp(a: f64, b: f64, x: f64) -> f64 {
    let f = ((x - a) / (b - a)).clamp(0.0, 1.0);
    f * f * (3.0 - 2.0 * f)
}

/// A value of a map that is `w` wide and half as high, 0 to 1.
fn field(a: &[u8], u: f64, v: f64, w: usize, stride: usize, c: usize) -> f64 {
    let (fx, fy) = (u * w as f64 - 0.5, (v * w as f64 / 2.0 - 0.5).min(w as f64 / 2.0 - 1.001).max(0.0));
    let (x, y) = (fx.floor(), fy.floor());
    let (tx, ty) = (fx - x, fy - y);
    let (west, east) = ((x as i64).rem_euclid(w as i64) as usize, (x as i64 + 1).rem_euclid(w as i64) as usize);
    let row = |j: usize| a[(j * w + west) * stride + c] as f64 * (1.0 - tx) + a[(j * w + east) * stride + c] as f64 * tx;
    (row(y as usize) * (1.0 - ty) + row(y as usize + 1) * ty) / 255.0
}

/// [tree cover, bare stone, snow, wetness] at a place of a height and a slope in degrees.
fn habitat(general: &General, rules: &[Rule], depth: &[u8], climate: &[u8], u: f64, v: f64, h: f64, slope: f64) -> [f64; 4] {
    let range = |a: [f64; 2], x: f64| a[0] + x * (a[1] - a[0]);
    let wet = field(climate, u, v, CLIMATE.0, 2, 0);
    let rain = range(general.rain, wet);
    let degrees = range(general.degrees, field(climate, u, v, CLIMATE.0, 2, 1));
    let soil = field(depth, u, v, W / 2, 1, 0) * general.soil;
    let stone = ramp(13.0, 37.0, slope).max(ramp(2900.0, 4800.0, h) * 0.65);
    let snow = (1.0 - ramp(-2.0, 6.0, degrees)).max(ramp(4150.0, 5400.0, h)) * (1.0 - stone * 0.69);
    // no trees on bright slopes (stone or snow), single stands in sheltered, cool uplands
    let alpine = (1.0 - ramp(3200.0, 4220.0, h)) * (1.0 - ramp(0.54, 0.99, stone));
    let mut cover = 0.0f64;
    if h > 10.0 {
        for t in rules.iter().filter(|t| !t.skip) {
            let [lo, hi] = t.slope;
            if h < t.elevation[0] || h > t.elevation[1] || slope > hi || slope < lo || rain < t.rain[0] - 75.0 || rain > t.rain[1] + 75.0
                || degrees < t.degrees[0] - 1.2 || degrees > t.degrees[1] + 1.2 || soil < t.soil[0] || soil > t.soil[1]
            {
                continue;
            }
            let climate_fit = ramp(-1.2, 1.2, (degrees - t.degrees[0]).min(t.degrees[1] - degrees))
                * ramp(-75.0, 75.0, (rain - t.rain[0]).min(t.rain[1] - rain));
            let soil_fit = ramp(0.0, 0.21, soil - t.soil[0]) * if t.soil[1] >= general.soil { 1.0 } else { ramp(0.0, 0.16, t.soil[1] - soil) };
            let land_fit = ramp(0.0, 55.0, (h - t.elevation[0]).min(t.elevation[1] - h)) * (1.0 - ramp(0.55 * hi, hi, slope));
            let clear = if t.lies_low { 1.0 - ramp(0.035, 0.32, snow) } else { 1.0 };
            cover = cover.max(if t.scarce { 0.026 } else { 1.0 } * climate_fit * soil_fit * land_fit * clear);
        }
    }
    [cover * alpine * ramp(10.0, 23.0, h), stone, snow, wet]
}

/// The planet's cover map, half the far view's size: four bytes a cell, each the mean of the four pixels it covers.
/// `metres` is the height of each pixel, `radius` the planet's.
pub fn cover(general: &General, rules: &[Rule], metres: &[f32], depth: &[u8], climate: &[u8], radius: f64) -> Vec<u8> {
    // two pixels of the height map, in metres along the equator
    let step = 2.0 * std::f64::consts::TAU * radius / W as f64;
    let mut out = vec![0u8; W * H];
    out.par_chunks_mut(W / 2 * 4).enumerate().for_each(|(half, row)| {
        for y in [2 * half, 2 * half + 1] {
            let dx = step * (std::f64::consts::PI * (y as f64 + 0.5) / H as f64).sin().max(0.03);
            for x in 0..W {
                let at = |x: usize, y: usize| metres[y * W + x] as f64;
                let east = at((x + 1) % W, y) - at((x + W - 1) % W, y);
                let south = at(x, (y + 1).min(H - 1)) - at(x, y.saturating_sub(1));
                let slope = (east / dx).hypot(south / step).atan().to_degrees();
                let a = habitat(general, rules, depth, climate, (x as f64 + 0.5) / W as f64, (y as f64 + 0.5) / H as f64, at(x, y), slope);
                for i in 0..4 {
                    row[(x / 2) * 4 + i] += (a[i] * 63.75).floor() as u8;
                }
            }
        }
    });
    // east and west meet
    for row in out.chunks_exact_mut(W / 2 * 4) {
        let last = row.len() - 4;
        for i in 0..4 {
            let mean = ((row[i] as u16 + row[last + i] as u16) / 2) as u8;
            row[i] = mean;
            row[last + i] = mean;
        }
    }
    out
}
