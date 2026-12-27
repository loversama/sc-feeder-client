//! Where the settlements stand, from the planet's own list of what lies on it (`<body>.xml` in its container).
//! The engine keeps trees off each building's ground and levels it by this list, also while no building is there.

use crate::R;
use crate::bake::paint::input::{self, Picture};
use serde_json::{Value, json};
use std::f64::consts::{PI, TAU};

/// An element of the list: its attributes that matter here and what lies in it.
#[derive(Default)]
pub struct Node {
    /// `Child` places something; anything else only holds others.
    pub placed: bool,
    /// The container it places (`name`), lower case.
    pub file: String,
    /// What the place is called (`entityName`).
    pub title: String,
    pub kind: String,
    pub position: [f64; 3],
    /// w, x, y, z.
    pub turn: [f64; 4],
    pub children: Vec<Node>,
}

/// Turn and position, the rows of a 3x4 matrix.
type Place = [[f64; 4]; 3];

struct Site {
    title: String,
    kind: String,
    at: Place,
    parts: Vec<(String, Place)>,
}

fn place(position: [f64; 3], turn: [f64; 4]) -> Place {
    let n = turn.iter().map(|v| v * v).sum::<f64>().sqrt();
    let [w, x, y, z] = if n > 0.0 { turn.map(|v| v / n) } else { [1.0, 0.0, 0.0, 0.0] };
    [
        [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w), position[0]],
        [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w), position[1]],
        [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y), position[2]],
    ]
}

fn then(a: &Place, b: &Place) -> Place {
    let mut out = [[0.0; 4]; 3];
    for r in 0..3 {
        for c in 0..4 {
            out[r][c] = (0..3).map(|i| a[r][i] * b[i][c]).sum::<f64>() + if c == 3 { a[r][3] } else { 0.0 };
        }
    }
    out
}

fn walk(node: &Node, mut at: Place, mut inside: Option<usize>, sites: &mut Vec<Site>) {
    if node.placed {
        at = then(&at, &place(node.position, node.turn));
        if !node.kind.is_empty() || node.file.contains("graveyard") {
            inside = Some(sites.len());
            let title = node.title.rsplit('(').next().unwrap_or("").trim_end_matches(')').replace(")-", " · ");
            let kind = if node.kind.is_empty() { "3".to_string() } else { node.kind.clone() };
            sites.push(Site { title, kind, at, parts: Vec::new() });
        }
        if let (false, Some(i)) = (node.file.is_empty(), inside) {
            sites[i].parts.push((node.file.clone(), at));
        }
    }
    for child in &node.children {
        walk(child, at, inside, sites);
    }
}

/// The first `_<digits>m_` in a container's name: how wide its ground is. 20 m where the name does not say.
fn width(name: &str) -> u32 {
    let parts: Vec<&str> = name.split('_').collect();
    parts.iter().skip(1).rev().skip(1).rev().find_map(|p| p.strip_suffix('m').and_then(|n| n.parse().ok())).unwrap_or(20)
}

fn round(v: f64, places: i32) -> f64 {
    let f = 10f64.powi(places);
    (v * f).round() / f
}

/// The climate map's red (wetness) and green (warmth) at a spot, 0 to 1.
fn climate_at(map: &Picture, u: f64, v: f64) -> [f64; 2] {
    let x = ((u * map.width as f64) as usize).min(map.width - 1);
    let y = ((v * map.height as f64) as usize).min(map.height - 1);
    let at = (y * map.width + x) * 4;
    [map.data[at] as f64 / 255.0, map.data[at + 1] as f64 / 255.0]
}

fn found(root: &Node) -> Vec<Site> {
    let mut sites = Vec::new();
    walk(root, [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0]], None, &mut sites);
    sites
}

/// A container's name without folders and ending.
fn stem(file: &str) -> &str {
    let name = file.rsplit(['/', '\\']).next().unwrap_or(file);
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

/// The 4x4 matrix, row by row, that puts `part` into the frame of the place at `of`.
fn within(of: &Place, part: &Place) -> [[f64; 4]; 4] {
    let mut back = [[0.0; 4]; 3];
    for r in 0..3 {
        for c in 0..3 {
            back[r][c] = of[c][r];
        }
        back[r][3] = -(0..3).map(|i| of[i][r] * of[i][3]).sum::<f64>();
    }
    let m = then(&back, part);
    [m[0], m[1], m[2], [0.0, 0.0, 0.0, 1.0]]
}

/// One file for each settlement the recipe names, for the painter of its buildings: `(number, {"id", "place", "at",
/// "tiles"})`. `wanted` is `(our name of the place, what the game calls it)`; `at` is the way to it from the planet's
/// middle; a tile is `[container, matrix]` in the place's own frame.
///
/// A name the list does not have exactly once, or a place without buildings, is left out and named in the second list:
/// a game patch that renames one settlement must not take the whole planet with it.
pub fn settlements(root: &Node, wanted: &[(String, String)]) -> R<(Vec<(usize, Vec<u8>)>, Vec<String>)> {
    let sites = found(root);
    let mut out = Vec::new();
    let mut missing = Vec::new();
    for (place, title) in wanted {
        let mut named = sites.iter().enumerate().filter(|(_, s)| &s.title == title);
        let (Some((number, site)), None) = (named.next(), named.next()) else {
            missing.push(title.clone());
            continue;
        };
        let tiles: Vec<Value> = site
            .parts
            .iter()
            .filter(|(file, _)| stem(file).starts_with("tile_"))
            .map(|(file, at)| json!([stem(file), within(&site.at, at)]))
            .collect();
        if tiles.is_empty() {
            missing.push(title.clone());
            continue;
        }
        let p = [site.at[0][3], site.at[1][3], site.at[2][3]];
        let from_middle = p.iter().map(|v| v * v).sum::<f64>().sqrt();
        let file = json!({ "id": number, "place": place, "at": p.map(|c| round(c / from_middle, 7)), "tiles": tiles });
        out.push((number, serde_json::to_vec(&file)?));
    }
    Ok((out, missing))
}

/// `sites.json` as the engine reads it: one row a place, `[number, name, u, v, height, wet, warmth, buildings, turn, kind]`,
/// a building as `[east, north, up, width, turn, sort]` in metres from the place.
pub fn sites(root: &Node, radius: f64, climate: &Picture) -> R<Vec<u8>> {
    let found = found(root);
    let mut rows: Vec<Value> = Vec::new();
    // the number counts every place, also the ones left out: the builder's other files go by it
    for (number, site) in found.iter().enumerate() {
        let p = [site.at[0][3], site.at[1][3], site.at[2][3]];
        let from_middle = p.iter().map(|v| v * v).sum::<f64>().sqrt();
        let height = from_middle - radius;
        // kind 1 and whatever floats far off the ground is not on the map
        if height.abs() > 9200.0 || site.kind == "1" {
            continue;
        }
        let u = (p[1].atan2(p[0]) / TAU).rem_euclid(1.0);
        let v = 0.5 - (p[2] / from_middle).asin() / PI;
        let east = [-(TAU * u).sin(), (TAU * u).cos(), 0.0];
        let up = p.map(|c| c / from_middle);
        let north = [up[1] * east[2] - up[2] * east[1], up[2] * east[0] - up[0] * east[2], up[0] * east[1] - up[1] * east[0]];
        let basis = [east, north, up];
        let local = |d: [f64; 3]| basis.map(|b| b[0] * d[0] + b[1] * d[1] + b[2] * d[2]);
        let heading = |m: &Place| {
            let x = local([m[0][0], m[1][0], m[2][0]]);
            x[1].atan2(x[0])
        };
        let mut parts = Vec::new();
        for (file, at) in &site.parts {
            let l = local([at[0][3] - p[0], at[1][3] - p[1], at[2][3] - p[2]]);
            if l.iter().map(|v| v * v).sum::<f64>().sqrt() >= 700.0 {
                continue;
            }
            let name = stem(file);
            let sort = name.split('_').nth(3).unwrap_or("site");
            parts.push(json!([l[0] as i64, l[1] as i64, l[2] as i64, width(name).min(110), round(heading(at), 3), sort]));
        }
        let [wet, warm] = climate_at(climate, u, v);
        rows.push(json!([number, site.title, round(u, 9), round(v, 9), round(height, 1), round(wet, 3), round(warm, 3), parts, round(heading(&site.at), 5), site.kind]));
    }
    Ok(serde_json::to_vec(&rows)?)
}

/// The list as the game has it, turned into `Node`s. It lies in the container as plain or as binary XML.
pub fn read(file: &[u8]) -> R<Node> {
    let text = if starbreaker_cryxml::is_cryxmlb(file) {
        starbreaker_cryxml::from_bytes(file)?.to_string()
    } else {
        String::from_utf8_lossy(file).into_owned()
    };
    fn node(xml: &input::Node, depth: usize) -> R<Node> {
        if depth > 64 {
            return Err("the planet's list is nested too deeply".into());
        }
        let mut made = Node { placed: xml.tag == "Child", turn: [1.0, 0.0, 0.0, 0.0], ..Node::default() };
        for (key, value) in &xml.attrs {
            let numbers = || value.split(',').map(|v| v.trim().parse::<f64>().unwrap_or(0.0));
            match key.as_str() {
                "name" => made.file = value.to_ascii_lowercase(),
                "entityName" => made.title = plain(value),
                "locationType" => made.kind = value.to_string(),
                "pos" => made.position.iter_mut().zip(numbers()).for_each(|(to, v)| *to = v),
                "rot" => made.turn.iter_mut().zip(numbers()).for_each(|(to, v)| *to = v),
                _ => {}
            }
        }
        for child in &xml.kids {
            made.children.push(node(child, depth + 1)?);
        }
        Ok(made)
    }
    node(&input::Xml::new().parse(&text).ok_or("the planet's list is empty")?, 0)
}

/// XML's own signs, written out in attribute values.
fn plain(value: &str) -> String {
    value.replace("&quot;", "\"").replace("&apos;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn child(file: &str, title: &str, kind: &str, position: [f64; 3], children: Vec<Node>) -> Node {
        Node { placed: true, file: file.into(), title: title.into(), kind: kind.into(), position, turn: [1.0, 0.0, 0.0, 0.0], children }
    }

    #[test]
    fn a_place_lists_its_buildings_from_its_own_middle_and_far_off_ones_not() {
        let climate = Picture { width: 1, height: 1, data: vec![51, 102, 0, 255] };
        let deck = child("a/tile_ht_a_depot_040m_001.socpak", "", "", [3.0, 0.0, 20.0], vec![]);
        let away = child("tile_ht_a_cover_005m_001.socpak", "", "", [0.0, 0.0, 900.0], vec![]);
        // on the equator at longitude 0: the planet's x axis is up there, y east, z north
        let place = child("x.socpak", "Sector (Test Depot)", "3", [1000.0, 0.0, 0.0], vec![deck, away]);
        let other = child("y.socpak", "Orbit", "3", [20000.0, 0.0, 0.0], vec![]);
        let root = Node { children: vec![other, place], ..Node::default() };
        let rows: Value = serde_json::from_slice(&sites(&root, 1000.0, &climate).unwrap()).unwrap();
        assert_eq!(rows.as_array().unwrap().len(), 1);
        let row = &rows[0];
        assert_eq!((row[0].as_u64(), row[1].as_str()), (Some(1), Some("Test Depot")));
        assert_eq!((row[5].as_f64(), row[6].as_f64()), (Some(0.2), Some(0.4)));
        // the place's own container and the deck 20 m north and 3 m up; the one 900 m off is not there
        assert_eq!(row[7].as_array().unwrap().len(), 2);
        assert_eq!(row[7][1], json!([0, 20, 3, 40, row[7][1][4], "depot"]));
    }

    #[test]
    fn a_settlement_gets_its_tiles_in_its_own_frame() {
        let mut deck = child("a/tile_ht_a_depot_040m_001.socpak", "", "", [3.0, 0.0, 0.0], vec![]);
        deck.turn = [1.0, 0.0, 0.0, 0.0];
        let rock = child("rock.socpak", "", "", [9.0, 0.0, 0.0], vec![]);
        let mut place = child("x.socpak", "Sector (Test Depot)", "3", [1000.0, 0.0, 0.0], vec![deck, rock]);
        // a quarter turn about z
        place.turn = [std::f64::consts::FRAC_1_SQRT_2, 0.0, 0.0, std::f64::consts::FRAC_1_SQRT_2];
        let root = Node { children: vec![place], ..Node::default() };
        let wanted = [("test-depot".to_string(), "Test Depot".to_string())];
        let (out, missing) = settlements(&root, &wanted).unwrap();
        assert!(missing.is_empty());
        let (number, data) = &out[0];
        let file: Value = serde_json::from_slice(data).unwrap();
        assert_eq!((*number, file["id"].as_u64(), file["place"].as_str()), (0, Some(0), Some("test-depot")));
        assert_eq!(file["at"], json!([1.0, 0.0, 0.0]));
        // the rock is no building
        assert_eq!(file["tiles"].as_array().unwrap().len(), 1);
        let tile = &file["tiles"][0];
        assert_eq!(tile[0], "tile_ht_a_depot_040m_001");
        for (r, row) in [[1.0, 0.0, 0.0, 3.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]].iter().enumerate() {
            for (c, want) in row.iter().enumerate() {
                assert!((tile[1][r][c].as_f64().unwrap() - want).abs() < 1e-9);
            }
        }
        // one unknown name of two: the other is still written
        let two = [wanted[0].clone(), ("y".to_string(), "Nowhere".to_string())];
        let (out, missing) = settlements(&root, &two).unwrap();
        assert_eq!((out.len(), missing), (1, vec!["Nowhere".to_string()]));
        // all unknown: nothing to write, and still no error
        let (out, missing) = settlements(&root, &two[1..]).unwrap();
        assert_eq!((out.len(), missing), (0, vec!["Nowhere".to_string()]));
    }

    #[test]
    fn a_plain_text_list_is_read() {
        let text = br#"<?xml version="1.0"?>
<ObjectContainer><ChildObjectContainers>
  <Child name="A/B.socpak" entityName="Sector (Mo&apos;s Depot)" locationType="3" pos="1,2,3" rot="0,0,0,1">
    <ChildObjectContainers><Child name="c.socpak"/></ChildObjectContainers>
  </Child>
</ChildObjectContainers></ObjectContainer>"#;
        let root = read(text).unwrap();
        let place = &root.children[0].children[0];
        assert!(place.placed && !root.placed);
        assert_eq!((place.file.as_str(), place.title.as_str(), place.kind.as_str()), ("a/b.socpak", "Sector (Mo's Depot)", "3"));
        assert_eq!((place.position, place.turn), ([1.0, 2.0, 3.0], [0.0, 0.0, 0.0, 1.0]));
        assert_eq!(place.children[0].children[0].file, "c.socpak");
    }
}
