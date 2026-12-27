//! The lamps of a station with a baked rock, by the rule of the bodies the map hosts (scripts/breakers/bake.py): a part
//! of the game's own light fixtures, one to a stretch, and a run of them along the tops of the metal, mostly warm.

use super::super::js::hypot;
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;

type V = [f64; 3];

/// A number from 0 to 1 for a place, the same on every computer.
pub(super) fn chance(p: V, salt: u64) -> f64 {
    let mut h = salt.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    for v in p {
        h = (h ^ (v * 4.0).round() as i64 as u64).wrapping_mul(0x2545_f491_4f6c_dd1d);
        h ^= h >> 29;
    }
    (h >> 11) as f64 / (1u64 << 53) as f64
}

/// Each lamp's place and colour (0 warm, 1 white, 2 red). `rows`: every placed mesh of the station, `metal`: the
/// triangles that are drawn (nine numbers each).
pub fn place<'a>(rule: &Value, rows: impl Iterator<Item = (&'a str, V)>, metal: &[f64]) -> Result<Vec<[f64; 4]>, regex::Error> {
    let fixture = Regex::new(rule["meshes"].as_str().unwrap_or("light_|_light|lamp"))?;
    let apart = rule["apart"].as_f64().unwrap_or(55.0).max(1.0);
    let cell = |p: V, size: f64| p.map(|v| (v / size).floor() as i64);
    // a fixture whose mount isn't drawn would hang in empty space
    const MOUNT: f64 = 45.0;
    let mut drawn = HashSet::new();
    for t in metal.chunks_exact(9) {
        for k in 0..3 {
            drawn.insert(cell([t[k * 3], t[k * 3 + 1], t[k * 3 + 2]], MOUNT));
        }
    }
    let mounted = |p: V| {
        let [x, y, z] = cell(p, MOUNT);
        (-1..=1).any(|a| (-1..=1).any(|b| (-1..=1).any(|c| drawn.contains(&[x + a, y + b, z + c]))))
    };
    let mut fixtures: Vec<V> = rows.filter(|(path, p)| fixture.is_match(path) && mounted(*p)).map(|(_, p)| p).collect();
    fixtures.sort_by(|a, b| chance(*a, 1).total_cmp(&chance(*b, 1)));
    let mut cells = HashSet::new();
    fixtures.retain(|p| cells.insert(cell(*p, apart)));
    fixtures.truncate(rule["count"].as_u64().unwrap_or(170) as usize);

    // the run along the metal: on top of the faces that look up, the larger ones first
    let gap = rule["gap"].as_f64().unwrap_or(75.0);
    let most = rule["along"].as_u64().unwrap_or(190) as usize;
    let mut tops: Vec<(f64, V)> = metal
        .chunks_exact(9)
        .filter_map(|t| {
            let (a, b): (V, V) = (std::array::from_fn(|i| t[3 + i] - t[i]), std::array::from_fn(|i| t[6 + i] - t[i]));
            let n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            let long = hypot(n);
            let area = long / 2.0;
            let mid: V = std::array::from_fn(|i| (t[i] + t[3 + i] + t[6 + i]) / 3.0);
            (area > 40.0 && n[2] > 0.6 * long).then(|| (libm::log(1.0 - chance(mid, 2)) / -area, mid))
        })
        .collect();
    tops.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut taken = fixtures.clone();
    for (_, p) in tops {
        if taken.len() >= fixtures.len() + most {
            break;
        }
        if taken.iter().all(|q| hypot(std::array::from_fn(|i| p[i] - q[i])) >= gap) {
            taken.push([p[0], p[1], p[2] + 9.0]);
        }
    }
    Ok(taken
        .into_iter()
        .map(|p| {
            let kind = if chance(p, 3) < 0.88 { 0.0 } else if chance(p, 4) < 0.6 { 1.0 } else { 2.0 };
            [p[0], p[1], p[2], kind]
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::place;
    use serde_json::json;

    #[test]
    fn fixtures_with_a_mount_and_a_run_along_the_tops() {
        // one flat deck of 400 x 400 m
        let metal = [0.0, 0.0, 0.0, 400.0, 0.0, 0.0, 400.0, 400.0, 0.0, 0.0, 0.0, 0.0, 400.0, 400.0, 0.0, 0.0, 400.0, 0.0];
        let rows = [("a/light_x.cgfm", [1.0, 1.0, 2.0]), ("a/light_x.cgfm", [2.0, 2.0, 2.0]), ("a/light_x.cgfm", [9000.0, 0.0, 0.0]), ("a/crate.cgfm", [50.0, 50.0, 0.0])];
        let lamps = place(&json!({}), rows.into_iter(), &metal).unwrap();
        // two fixtures share a stretch, one hangs in empty space, a crate is no lamp; the two faces give one lamp each
        assert_eq!(lamps.iter().filter(|l| l[2] == 2.0).count(), 1);
        assert_eq!(lamps.iter().filter(|l| l[2] == 9.0).count(), 2);
        assert_eq!(lamps.len(), 3);
    }
}
