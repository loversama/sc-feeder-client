//! What the ground and the trees are made of close up: the soil, a leaf picture, the far crown and the tree itself,
//! all taken from the player's game. The recipe says which files.

use crate::R;
use crate::bake::paint::input::{Picture, encode_png};
use serde_json::{Value, json};

/// The crown's colours are lifted to grey shades the engine tints; its outline (alpha) stays.
fn crown(mut p: Picture) -> Picture {
    for pixel in p.data.chunks_exact_mut(4) {
        let grey = (pixel[1] as f32 * 0.7 + 68.0).clamp(55.0, 255.0) as u8;
        pixel[..3].fill(grey);
    }
    p
}

/// The tree as the engine reads it: positions (scaled), texture places, corners, and one group a material.
fn tree(mesh: &starbreaker_3d::Mesh, scale: f32) -> R<Vec<u8>> {
    let round = |v: f32, per: f64| (v as f64 * per).round() / per;
    let uvs = mesh.uvs.as_ref().ok_or("the tree has no texture places")?;
    let positions: Vec<f64> = mesh.positions.iter().flat_map(|p| p.map(|v| round(v * scale, 1e4))).collect();
    let places: Vec<f64> = uvs.iter().flat_map(|p| p.map(|v| round(v, 1e5))).collect();
    let groups: Vec<Value> = mesh.submeshes.iter().map(|s| json!([s.material_id, s.first_index, s.num_indices])).collect();
    Ok(serde_json::to_vec(&json!([positions, places, mesh.indices, groups]))?)
}

/// The tree seen from afar: `count` upright cards crossing in the middle, showing the four views of the far picture.
fn cards(count: u32) -> R<Vec<u8>> {
    let (mut positions, mut places, mut corners) = (Vec::new(), Vec::new(), Vec::new());
    for i in 0..count {
        let a = std::f64::consts::PI * i as f64 / count as f64;
        for (x, z) in [(-8.0, -0.5), (8.0, -0.5), (8.0, 41.0), (-8.0, 41.0)] {
            positions.extend([x * a.cos(), x * a.sin(), z]);
            places.extend([(i as f64 + if x > 0.0 { 0.987 } else { 0.013 }) / 4.0, if z > 0.0 { 0.904 } else { 0.074 }]);
        }
        corners.extend([0, 1, 2, 2, 3, 0].map(|j| 4 * i + j));
    }
    Ok(serde_json::to_vec(&json!([positions, places, corners, [[3, 0, corners.len()]]]))?)
}

pub struct Ground {
    pub soil: Picture,
    pub leaves: Picture,
    pub crown: Picture,
    pub tree: starbreaker_3d::Mesh,
    pub scale: f32,
}

pub fn files(ground: Ground) -> R<Vec<(&'static str, Vec<u8>)>> {
    Ok(vec![
        ("soil.png", encode_png(&ground.soil)?),
        ("birch.png", encode_png(&ground.leaves)?),
        ("crown.png", encode_png(&crown(ground.crown))?),
        ("birch0.json", tree(&ground.tree, ground.scale)?),
        ("birch1.json", cards(3)?),
    ])
}
