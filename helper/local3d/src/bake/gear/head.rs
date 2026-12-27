//! The real male and female head as a body file of its own: what `bake/head.mjs` does. Features are darkened through
//! the shade byte, and the poses are those of the plain body file.

use super::glb::{Doc, Mat, mul, worlds};
use super::shape::{Packed, Pictures, Picture, Skeleton, add_weight, file, fixed, heaviest, list, number, regex, simplify};
use crate::R;
use crate::bake::js::{hypot, round};
use crate::bake::paint::mesh;
use regex::Regex;
use serde_json::json;
use std::collections::HashMap;
use std::rc::Rc;

struct Body {
    head: &'static str,
    brows: &'static str,
    cut: f64,
    sock: f64,
    jaw: f64,
}

const MALE: Body = Body { head: "male02_t2_head_diff", brows: "brows_002_opac", cut: 1.56, sock: 1.64, jaw: 1.615 };
const FEMALE: Body = Body { head: "female01_t2_head_diff", brows: "brows_001_opac", cut: 1.51, sock: 1.57, jaw: 1.565 };
const HAIR: [f64; 3] = [58.0, 44.0, 36.0];
const BROW: [f64; 3] = [70.0, 50.0, 40.0];

#[derive(Clone)]
struct Vertex {
    p: [f64; 3],
    n: [f64; 3],
    uv: [f64; 2],
    bones: Vec<(usize, f64)>,
    rgb: [f64; 3],
    shade: f64,
}

struct Mesh {
    v: Vec<Vertex>,
    idx: Vec<usize>,
}

/// The export's meshes of these nodes and materials, standing in the skeleton's rest pose. Bones are numbers into
/// `names`.
fn meshes(d: &Doc, world: &[Mat], par: &[Option<usize>], skeleton: &Skeleton, names: &mut Vec<String>, node: &Regex, material: Option<&Regex>) -> R<Vec<Mesh>> {
    let mut out = Vec::new();
    for n in d.nodes.iter().filter(|n| n.mesh.is_some() && node.is_match(&n.name)) {
        let skin = &d.skins[n.skin.ok_or("a head part without a skin")?];
        let matrices: Vec<Mat> = skin.joints.iter().enumerate().map(|(i, &j)| mul(&world[j], skin.inverse_bind[i * 16..i * 16 + 16].try_into().expect("sixteen numbers"))).collect();
        let bone_names: Vec<usize> = skin.joints.iter().map(|&j| {
            let name = skeleton.bone_of(d, par, j);
            names.iter().position(|b| b == name).unwrap_or_else(|| {
                names.push(name.to_string());
                names.len() - 1
            })
        }).collect();
        for p in &d.meshes[n.mesh.expect("checked")] {
            if material.is_some_and(|m| !p.material.is_some_and(|i| m.is_match(&d.materials[i].name))) {
                continue;
            }
            let indices = p.indices.as_ref().ok_or("a head part without triangles")?;
            let uv = p.uv.as_ref().ok_or("a head part without texture coordinates")?;
            let sets: Vec<_> = (0..2).filter_map(|i| Some((p.joints[i].as_ref()?, p.weights[i].as_ref()?))).collect();
            let mut at: HashMap<u32, usize> = HashMap::new();
            let mut mesh = Mesh { v: Vec::new(), idx: Vec::with_capacity(indices.len()) };
            for &index in indices {
                let j = *at.entry(index).or_insert_with(|| {
                    let i = index as usize;
                    let mut m = [0.0; 16];
                    let mut bones = Vec::new();
                    for (js_, ws) in &sets {
                        for k in 0..4 {
                            let w = ws.at(i, k);
                            if w != 0.0 {
                                let joint = js_.raw[i * 4 + k] as usize;
                                add_weight(&mut bones, bone_names[joint], w);
                                for e in 0..16 {
                                    m[e] += w * matrices[joint][e];
                                }
                            }
                        }
                    }
                    let q = [0, 1, 2].map(|k| p.normal.at(i, k));
                    let [x, y, z] = [0, 1, 2].map(|k| p.position.raw[i * 3 + k]);
                    let p3 = [0, 1, 2].map(|r| m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
                    let n3 = [0, 1, 2].map(|r| m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2]);
                    let l = hypot(n3);
                    let l = if l != 0.0 { l } else { 1.0 };
                    mesh.v.push(Vertex { p: p3, n: n3.map(|v| v / l), uv: [uv.at(i, 0), uv.at(i, 1)], bones, rgb: [0.0; 3], shade: 0.0 });
                    mesh.v.len() - 1
                });
                mesh.idx.push(j);
            }
            out.push(mesh);
        }
    }
    Ok(out)
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// The closest point of a mesh: how far, and the texture coordinate there.
struct Nearest<'a> {
    mesh: &'a Mesh,
    triangles: Vec<([usize; 3], [f64; 3], f64)>,
}

impl<'a> Nearest<'a> {
    fn new(mesh: &'a Mesh) -> Self {
        let triangles = mesh.idx.chunks_exact(3).map(|t| {
            let v = [t[0], t[1], t[2]];
            let c = [0, 1, 2].map(|i| (mesh.v[v[0]].p[i] + mesh.v[v[1]].p[i] + mesh.v[v[2]].p[i]) / 3.0);
            let r = v.iter().map(|&x| hypot(sub(mesh.v[x].p, c))).fold(f64::MIN, f64::max);
            (v, c, r)
        }).collect();
        Nearest { mesh, triangles }
    }

    fn of(&self, p: [f64; 3]) -> (f64, [f64; 2]) {
        let (mut best, mut uv) = (1e9, [0.0; 2]);
        for &(v, c, r) in &self.triangles {
            if hypot(sub(p, c)) - r >= best {
                continue;
            }
            let [a, b, cc] = v.map(|x| self.mesh.v[x].p);
            let (ab, ac, ap) = (sub(b, a), sub(cc, a), sub(p, a));
            let (d1, d2) = (dot(ab, ap), dot(ac, ap));
            let bp = sub(p, b);
            let (d3, d4) = (dot(ab, bp), dot(ac, bp));
            let cp = sub(p, cc);
            let (d5, d6) = (dot(ab, cp), dot(ac, cp));
            let (va, vb, vc) = (d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2);
            let (s, q) = if d1 <= 0.0 && d2 <= 0.0 {
                (0.0, 0.0)
            } else if d3 >= 0.0 && d4 <= d3 {
                (1.0, 0.0)
            } else if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
                (d1 / (d1 - d3), 0.0)
            } else if d6 >= 0.0 && d5 <= d6 {
                (0.0, 1.0)
            } else if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
                (0.0, d2 / (d2 - d6))
            } else if va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0 {
                let q = (d4 - d3) / (d4 - d3 + d5 - d6);
                (1.0 - q, q)
            } else {
                let den = 1.0 / (va + vb + vc);
                (vb * den, vc * den)
            };
            let dist = hypot([0, 1, 2].map(|i| ap[i] - ab[i] * s - ac[i] * q));
            if dist < best {
                best = dist;
                uv = [0, 1].map(|i| self.mesh.v[v[0]].uv[i] * (1.0 - s - q) + self.mesh.v[v[1]].uv[i] * s + self.mesh.v[v[2]].uv[i] * q);
            }
        }
        (best, uv)
    }
}

fn lum(c: [f64; 3]) -> f64 {
    0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]
}
fn mix(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [0, 1, 2].map(|i| a[i] + (b[i] - a[i]) * t)
}
fn clamp(x: f64) -> f64 {
    x.min(1.0).max(0.0)
}

/// A picture by its file name, as the heads ask for them.
fn named(pictures: &mut Pictures, name: &str) -> R<Rc<Picture>> {
    let end = format!("/{name}.tif");
    let path = pictures.files.iter().find(|(p, _)| p.ends_with(&end)).map(|(p, _)| p.clone());
    pictures.get(path.as_deref())?.ok_or_else(|| format!("no texture {name}").into())
}

/// `d`: the model of the base undersuit on the default wearer. `poses`: the header's poses, already written.
pub fn real_head(d: &Doc, body: &str, skeleton: &Skeleton, pictures: &mut Pictures, poses: &str) -> R<Packed> {
    let c = if body == "f" { FEMALE } else { MALE };
    let world = worlds(d, None, None);
    let par = d.parents();
    let mut names = Vec::new();
    let mut get = |node: &Regex, material: Option<&Regex>| meshes(d, &world, &par, skeleton, &mut names, node, material);
    let mut head = get(regex!("_head$"), None)?.into_iter().next().ok_or("no head")?;
    let mut eyes = get(regex!("_eyes$"), None)?;
    let scalp_mesh = get(regex!("universal_scalp$"), None)?.into_iter().next().ok_or("no scalp")?;
    let brow_mesh = get(regex!("brows"), Some(regex!("brows_scalp")))?.into_iter().next().ok_or("no brows")?;
    let (scalp, brow) = (Nearest::new(&scalp_mesh), Nearest::new(&brow_mesh));
    let diff = named(pictures, c.head)?;
    let hair_picture = named(pictures, "f_hair_03_scalp")?;
    let brow_picture = named(pictures, c.brows)?;
    let eye_picture = named(pictures, "human_eye_brown_diff")?;
    let colour_of = |p: &Picture, uv: [f64; 2]| -> [f64; 3] {
        let t = p.texel(uv[0], uv[1]);
        [t[0] as f64, t[1] as f64, t[2] as f64]
    };
    // the scalp picture has a parting cut into it: filled where hair is on both sides of it
    let filled = |u: f64, v: f64| {
        let at = |d: f64| hair_picture.texel(u + d, v)[3] as f64;
        let side = |s: f64| (1..=5).map(|k| at(s * k as f64 * 0.012)).fold(f64::MIN, f64::max);
        at(0.0).max(side(-1.0).min(side(1.0)))
    };
    // the middle of the skin tone: what counts as "unshaded"
    let above: Vec<[f64; 3]> = head.v.iter().filter(|v| v.p[2] > c.jaw).map(|v| colour_of(&diff, v.uv)).collect();
    if above.is_empty() {
        return Err("a head without a face".into());
    }
    let middle = |mut l: Vec<f64>| {
        l.sort_by(f64::total_cmp);
        l[l.len() >> 1]
    };
    let mid = middle(above.iter().map(|&x| lum(x)).collect());
    // the middle colour of the skin; lips and flushed places are drawn most of the way towards it (no made-up look)
    let med = [0, 1, 2].map(|i| middle(above.iter().map(|x| x[i]).collect()));
    for v in &mut head.v {
        let skin = colour_of(&diff, v.uv);
        let (s_dist, s_uv) = scalp.of(v.p);
        let (b_dist, b_uv) = brow.of(v.p);
        let hair = if s_dist < 0.02 { clamp((filled(s_uv[0], s_uv[1]) / 255.0 - 0.15) / 0.7) * clamp((0.016 - s_dist) / 0.008) } else { 0.0 };
        let mut bw = 0.0;
        if b_dist < 0.008 {
            let mut n = 0.0;
            for du in -3..=3 {
                for dv in -3..=3 {
                    n += brow_picture.texel(b_uv[0] + du as f64 * 0.003, b_uv[1] + dv as f64 * 0.003)[0] as f64;
                }
            }
            bw = clamp(n / 49.0 / 45.0) * clamp((0.008 - b_dist) / 0.003);
        }
        let red = clamp((skin[0] - skin[1] - (med[0] - med[1]) - 8.0) / 25.0);
        let plain = mix(skin, med.map(|x| x * 0.9), 0.7 * red);
        v.rgb = mix(mix(plain, BROW, bw), HAIR, hair);
        v.shade = clamp((lum(skin) / mid).min(1.0).powf(1.6) * (1.0 - 0.8 * bw) * (1.0 - 0.62 * hair));
        // a little body for the cropped hair
        if hair > 0.0 {
            v.p = [0, 1, 2].map(|i| v.p[i] + v.n[i] * 0.0045 * hair);
        }
    }
    for e in &mut eyes {
        for v in &mut e.v {
            let r = hypot([v.uv[0] - 0.5, v.uv[1] - 0.5, 0.0]);
            v.rgb = colour_of(&eye_picture, v.uv);
            v.shade = if r < 0.13 { 0.0 } else if r < 0.27 { 0.12 } else { 0.72 };
            if r >= 0.27 {
                v.rgb = [158.0, 150.0, 146.0];
            }
        }
    }
    // the export reaches down to the chest: keep what the neck sock can cover, and pull the hidden rim in
    let keep: Vec<usize> = head.idx.chunks_exact(3).filter(|t| t.iter().all(|&i| head.v[i].p[2] > c.cut)).flatten().copied().collect();
    let ring: Vec<[f64; 3]> = head.v.iter().filter(|v| (v.p[2] - c.sock).abs() < 0.008).map(|v| v.p).collect();
    let ax = [0, 1].map(|i| (ring.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min) + ring.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max)) / 2.0);
    for v in &mut head.v {
        if v.p[2] < c.sock {
            let k = 1.0 - 0.14 * clamp((c.sock - v.p[2]) / 0.04);
            v.p = [ax[0] + (v.p[0] - ax[0]) * k, ax[1] + (v.p[1] - ax[1]) * k, v.p[2]];
        }
    }
    // under a helmet the neck stays: higher at the back, where helmets sit higher than the chin
    let nape = |p: [f64; 3]| 0.085 * clamp((ax[1] + 0.025 - p[1]) / 0.05);
    let (mut neck, mut upper) = (Vec::new(), Vec::new());
    for t in keep.chunks_exact(3) {
        if t.iter().all(|&i| head.v[i].p[2] < c.jaw + nape(head.v[i].p)) { &mut neck } else { &mut upper }.extend_from_slice(t);
    }
    // eyes go with the head, so that a helmet hides them too
    let mut solid = head.v.clone();
    let mut eye_triangles = Vec::new();
    for e in &eyes {
        let base = solid.len();
        solid.extend(e.v.iter().cloned());
        eye_triangles.extend(e.idx.iter().map(|&i| i + base));
    }
    let groups: [(&str, &[Vertex], Vec<(&[usize], usize)>); 2] =
        [("solid", &solid, vec![(&upper, 6200), (&eye_triangles, 700)]), ("neck", &head.v, vec![(&neck, 1600)])];

    let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for (_, v, lists) in &groups {
        for &i in lists.iter().flat_map(|(idx, _)| idx.iter()) {
            for k in 0..3 {
                lo[k] = lo[k].min(v[i].p[k]);
                hi[k] = hi[k].max(v[i].p[k]);
            }
        }
    }
    let size = (0..3).map(|k| hi[k] - lo[k]).fold(f64::NEG_INFINITY, f64::max);
    let (mut bones, mut colours): (Vec<usize>, Vec<String>) = (Vec::new(), Vec::new());
    let (mut parts, mut buffers, mut cols, mut off, mut triangles) = (Vec::new(), Vec::new(), Vec::new(), 0usize, 0usize);
    for (kind, v, lists) in &groups {
        let positions: Vec<f32> = v.iter().flat_map(|v| v.p.map(|x| x as f32)).collect();
        let attributes: Vec<f32> = v.iter().flat_map(|v| [v.n[0], v.n[1], v.n[2], v.shade, v.rgb[0] / 255.0, v.rgb[1] / 255.0, v.rgb[2] / 255.0].map(|x| x as f32)).collect();
        let mut idx = Vec::new();
        for &(own, want) in lists {
            let own: Vec<u32> = own.iter().map(|&i| i as u32).collect();
            if own.len() > want * 3 {
                idx.extend(simplify(&own, &positions, &attributes, &[0.2, 0.2, 0.2, 0.5, 0.25, 0.25, 0.25], want * 3, 0.02));
            } else {
                idx.extend(own);
            }
        }
        let (remap, n) = mesh::reorder(&mut idx);
        const S: usize = 20;
        let mut b = vec![0u8; n * S];
        let mut col = vec![0u8; n];
        for (i, &j) in remap.iter().enumerate() {
            if j == u32::MAX {
                continue;
            }
            let v = &v[i];
            let at = &mut b[j as usize * S..(j as usize + 1) * S];
            for k in 0..3 {
                at[k * 2..k * 2 + 2].copy_from_slice(&(round((v.p[k] - lo[k]) / size * 65535.0) as u16).to_le_bytes());
                at[8 + k] = round(v.n[k] * 127.0) as u8;
            }
            at[7] = 1;
            at[11] = round(v.shade * 255.0) as u8;
            let q: String = v.rgb.iter().map(|&x| format!("{:02x}", (round(x / 12.0) * 12).min(255))).collect();
            col[j as usize] = colours.iter().position(|x| *x == q).unwrap_or_else(|| {
                colours.push(q);
                colours.len() - 1
            }) as u8;
            let weights = heaviest(v.bones.clone(), 4);
            let mut left = 255i64;
            for (k, &(bone, w)) in weights.iter().enumerate() {
                let q = if k == weights.len() - 1 { left } else { left.min(round(w * 255.0)) };
                left -= q;
                at[12 + k] = bones.iter().position(|&x| x == bone).unwrap_or_else(|| {
                    bones.push(bone);
                    bones.len() - 1
                }) as u8;
                at[16 + k] = q as u8;
            }
        }
        let vb = mesh::encode_vertices(&b, n, S);
        let ib = mesh::encode_indices(&idx);
        parts.push((format!("\"kind\":\"{kind}\",\"n\":{n},\"i\":{},\"vb\":[{off},{}],\"ib\":[{},{}]", idx.len(), vb.len(), off + vb.len(), ib.len()), col));
        off += vb.len() + ib.len();
        triangles += idx.len() / 3;
        buffers.push(vb);
        buffers.push(ib);
    }
    let parts: Vec<String> = parts.into_iter().map(|(text, col)| {
        let part = format!("{{{text},\"col\":[{off},{}]}}", col.len());
        off += col.len();
        cols.push(col);
        part
    }).collect();
    buffers.append(&mut cols);
    let bone_names: Vec<&str> = bones.iter().map(|&i| names[i].as_str()).collect();
    let header = format!("{{\"v\":2,\"stride\":20,\"bones\":{},\"lo\":{},\"size\":{},\"parts\":[{}],\"colors\":{},\"poses\":{poses}}}",
        json!(bone_names), list(&lo.map(|x| fixed(x, 5))), number(fixed(size, 5)), parts.join(","), json!(colours));
    Ok(Packed { data: file(header, &buffers), triangles, paint: Vec::new() })
}
