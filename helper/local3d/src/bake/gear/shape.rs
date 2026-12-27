//! A worn or carried item's shape, painted by its material layers and packed small: what `bake/gear.mjs` does.

use super::glb::{Array, Doc, Mat, Prim, mul};
use crate::R;
use crate::bake::js::{hypot, round};
use crate::bake::paint::mesh;
use meshopt::ffi;
use sha2::{Digest, Sha256};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::rc::Rc;

macro_rules! regex {
    ($re:literal) => {{
        static R: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new($re).expect("a fixed pattern"));
        &*R
    }};
}
pub(crate) use regex;

/// Where a piece's picture is: width, height (u32 little endian), then four bytes a point.
pub enum Source {
    File(PathBuf),
    Held(Vec<u8>),
}

/// A decoded picture, ready to be read.
pub struct Picture {
    pub w: usize,
    pub h: usize,
    data: Vec<u8>,
}

impl Picture {
    fn read(source: Source) -> R<Picture> {
        let mut data = match source {
            Source::File(file) => std::fs::read(file)?,
            Source::Held(data) => data,
        };
        let word = |d: &[u8], at: usize| d.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
        let (w, h) = (word(&data, 0).ok_or("picture cut short")?, word(&data, 4).ok_or("picture cut short")?);
        data.drain(..8);
        if w == 0 || h == 0 || data.len() < w * h * 4 {
            return Err("picture cut short".into());
        }
        Ok(Picture { w, h, data })
    }

    /// The four bytes under a texture coordinate, repeating.
    pub fn texel(&self, u: f64, v: f64) -> [u8; 4] {
        let x = (((u - u.floor()) * self.w as f64).floor().max(0.0) as usize).min(self.w - 1);
        let y = (((v - v.floor()) * self.h as f64).floor().max(0.0) as usize).min(self.h - 1);
        let at = (y * self.w + x) * 4;
        [self.data[at], self.data[at + 1], self.data[at + 2], self.data[at + 3]]
    }
}

/// The pictures of one piece, by the game's path, in the order the jobs named them.
pub struct Pictures {
    pub files: Vec<(String, Option<Source>)>,
    read: HashMap<String, Rc<Picture>>,
}

impl Pictures {
    pub fn new(files: Vec<(String, Source)>) -> Self {
        Pictures { files: files.into_iter().map(|(p, s)| (p, Some(s))).collect(), read: HashMap::new() }
    }

    pub fn get(&mut self, path: Option<&str>) -> R<Option<Rc<Picture>>> {
        let Some(path) = path else { return Ok(None) };
        if let Some(p) = self.read.get(path) {
            return Ok(Some(p.clone()));
        }
        let Some(source) = self.files.iter_mut().find(|(p, _)| p == path).and_then(|(_, s)| s.take()) else { return Ok(None) };
        let picture = Rc::new(Picture::read(source)?);
        self.read.insert(path.to_string(), picture.clone());
        Ok(Some(picture))
    }
}

/// Joint weights: a skeleton's bone by its number, the heaviest first.
pub type Weights = Vec<(usize, f64)>;

/// The heaviest `keep` of a corner's joints, small ones left out, summing to one.
pub fn heaviest(mut m: Weights, keep: usize) -> Weights {
    m.sort_by(|a, b| b.1.total_cmp(&a.1));
    m.truncate(keep);
    let Some(&(_, first)) = m.first() else { return m };
    m.retain(|x| x.1 > 0.06 * first);
    let t: f64 = m.iter().fold(0.0, |s, x| s + x.1);
    let t = if t != 0.0 { t } else { 1.0 };
    for x in &mut m {
        x.1 /= t;
    }
    m
}

pub fn add_weight<K: PartialEq>(m: &mut Vec<(K, f64)>, key: K, w: f64) {
    match m.iter_mut().find(|x| x.0 == key) {
        Some(x) => x.1 += w,
        None => m.push((key, w)),
    }
}

fn blend(a: &Weights, b: &Weights) -> Weights {
    let mut m: Weights = a.iter().map(|&(k, w)| (k, w / 2.0)).collect();
    for &(k, w) in b {
        add_weight(&mut m, k, w / 2.0);
    }
    heaviest(m, 3)
}

/// The skeleton both bodies share: an item's own extra joints count as the nearest of these above them.
pub struct Skeleton<'a> {
    pub names: Option<&'a [String]>,
}

impl Skeleton<'_> {
    pub fn bone_of<'d>(&self, d: &'d Doc, par: &[Option<usize>], node: usize) -> &'d str {
        let mut n = Some(node);
        while let Some(i) = n {
            let name = &d.nodes[i].name;
            if self.names.is_some_and(|s| s.iter().any(|x| x == name)) {
                return name;
            }
            n = par[i];
        }
        "Hips"
    }
}

/// The body part a joint belongs to: the first of the six main bones on the way up.
fn zone_of(d: &Doc, par: &[Option<usize>], node: usize) -> u8 {
    let mut n = Some(node);
    while let Some(i) = n {
        match d.nodes[i].name.as_str() {
            "Head" | "Neck" => return 1,
            "LeftArm" | "LeftForeArm" | "LeftHand" => return 3,
            "RightArm" | "RightForeArm" | "RightHand" => return 4,
            "LeftUpLeg" | "LeftLeg" | "LeftFoot" => return 5,
            "RightUpLeg" | "RightLeg" | "RightFoot" => return 6,
            s if s == "Hips" || regex!(r"^Spine\d?$").is_match(s) => return 2,
            _ => n = par[i],
        }
    }
    2
}

/// `None` for what isn't drawn.
fn kind_of(d: &Doc, material: Option<usize>) -> Option<&'static str> {
    let m = material.map(|i| &d.materials[i]);
    let low = m.map_or(String::new(), |m| m.name.to_lowercase());
    let s = low.rsplit("_mtl_").next().unwrap_or("");
    let semantic = m.map(|m| &m.extras["semantic"]);
    let flag = |k: &str| semantic.is_some_and(|x| truthy(&x[k]));
    let family = semantic.and_then(|x| x["shader_family"].as_str()).unwrap_or("");
    if regex!("nodraw|proxy|decal|_?poms?_|stencil").is_match(s) || regex!("(?i)decal|uiplane|nodraw|hologram|particle|beam").is_match(family) || flag("is_decal") || flag("is_hidden") {
        return None;
    }
    if m.is_some_and(|m| m.transmission) || s.contains("glass") || s.contains("visor") {
        return Some("glass");
    }
    if m.is_some_and(|m| m.emissive.iter().fold(f64::MIN, |a, &b| a.max(b)) > 0.0) {
        return Some("light");
    }
    Some("solid")
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|n| n != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// A linear colour as the six hex digits of the screen's.
fn hex(c: [f64; 3]) -> String {
    c.iter().map(|&x| {
        let s = if x <= 0.0031308 { 12.92 * x } else { 1.055 * x.powf(1.0 / 2.4) - 0.055 };
        format!("{:02x}", round(255.0 * s.max(0.0).min(1.0)))
    }).collect()
}

/// The colour of each of a material's layers: four, or its one base colour.
fn paints(d: &Doc, material: Option<usize>) -> Vec<[f64; 3]> {
    let m = material.map(|i| &d.materials[i]);
    let base = m.map_or([0.2; 3], |m| m.base);
    let none = Value::Null;
    let e = m.map_or(&none, |m| &m.extras);
    let Some(layers) = e["semantic"]["layer_manifest"].as_array().filter(|l| !l.is_empty()) else { return vec![base] };
    let palette = e["semantic"]["palette"]["layers"].as_array();
    let three = |v: &Value, otherwise: f64| -> [f64; 3] { [0, 1, 2].map(|j| v[j].as_f64().unwrap_or(otherwise)) };
    let found: Vec<Option<[f64; 3]>> = (1..=4).map(|i| {
        let name = format!("BaseLayer{i}");
        let k = layers.iter().position(|l| l["name"].as_str() == Some(&name))?;
        let l = &layers[k];
        let colour = palette.and_then(|p| p.iter().rev().find(|x| x["index"].as_u64() == Some(k as u64))).map(|x| &x["resolved_color"]).filter(|c| truthy(c));
        let diffuse = Some(&l["layer_snapshot"]["diffuse"]).filter(|v| truthy(v)).map_or([1.0; 3], |v| three(v, f64::NAN));
        let tint = three(&l["tint_color"], f64::NAN);
        let own = colour.map_or([1.0; 3], |c| three(c, f64::NAN));
        let c = [0, 1, 2].map(|j| own[j] * tint[j] * diffuse[j]);
        let specular = Some(&l["layer_snapshot"]["specular"]).filter(|v| truthy(v)).map_or([0.0; 3], |v| three(v, f64::NAN));
        Some(if truthy(&l["layer_snapshot"]["metallic"]) {
            [0, 1, 2].map(|j| c[j].max(0.42 * specular[j] * tint[j] * colour.and_then(|p| p[j].as_f64()).unwrap_or(1.0)))
        } else {
            c
        })
    }).collect();
    (0..4).map(|i| found[i].or_else(|| found[i..].iter().flatten().next().copied()).or_else(|| found.iter().flatten().next().copied()).unwrap_or(base)).collect()
}

fn slot_texture<'d>(d: &'d Doc, material: Option<usize>, role: &str) -> Option<&'d str> {
    let slots = d.materials[material?].extras["semantic"]["texture_slots"].as_array()?;
    slots.iter().find(|s| s["role"].as_str() == Some(role) && !truthy(&s["is_virtual"]))?["path"].as_str()
}

/// A material by its name without the body's prefix, and which of that name it is.
fn material_keys(d: &Doc) -> Vec<String> {
    let mut seen: HashMap<String, usize> = HashMap::new();
    d.materials.iter().map(|m| {
        let low = m.name.rsplit("_mtl_").next().unwrap_or("").to_lowercase();
        let b = low.strip_prefix("m_").or_else(|| low.strip_prefix("f_")).unwrap_or(&low).to_string();
        let i = seen.entry(b.clone()).or_insert(0);
        *i += 1;
        format!("{b}#{}", *i - 1)
    }).collect()
}

/// One drawn kind's corners and triangles, before thinning.
#[derive(Default)]
pub struct Group {
    pub pos: Vec<f64>,
    pub nor: Vec<f64>,
    pub paint: Vec<u8>,
    pub zone: Vec<u8>,
    pub ao: Vec<f64>,
    pub bone: Vec<Option<Weights>>,
    map: HashMap<(i64, i64, i64, i64, i64, i64, u8), u32>,
    pub idx: Vec<u32>,
}

pub struct Collected {
    pub groups: Vec<(&'static str, Group)>,
    pub paint: Vec<String>,
    pub keys: Vec<String>,
    pub bones: Vec<String>,
}

/// A point inside a triangle that was cut up.
struct Between {
    p: [f64; 3],
    n: [f64; 3],
    uv: [f64; 2],
    z: u8,
    a: f64,
    b: Option<Weights>,
}

#[derive(Clone)]
enum Corner {
    Own(usize),
    Cut(Rc<Between>),
}

/// Corners standing in the rest pose, in 32-bit numbers as the script keeps them. Primitives that share their
/// numbers share these.
struct Standing {
    x: Vec<f32>,
    q: Vec<f32>,
    zone: Vec<u8>,
    bone: Vec<Option<Weights>>,
}

/// One primitive's corners.
struct Stood {
    at: Rc<Standing>,
    uv: Vec<f32>,
    ao: Vec<f32>,
}

impl Stood {
    fn get(&self, c: &Corner) -> Rc<Between> {
        match c {
            Corner::Cut(b) => b.clone(),
            &Corner::Own(i) => Rc::new(Between {
                p: [0, 1, 2].map(|r| self.at.x[i * 3 + r] as f64),
                n: [0, 1, 2].map(|r| self.at.q[i * 3 + r] as f64),
                uv: [self.uv[i * 2] as f64, self.uv[i * 2 + 1] as f64],
                z: self.at.zone[i],
                a: self.ao[i] as f64,
                b: self.at.bone[i].clone(),
            }),
        }
    }
}

struct Cutter<'a> {
    s: &'a Stood,
    o: &'a mut Group,
    colours: &'a [u8],
    blend: Option<Rc<Picture>>,
}

fn corner_key(p: [f64; 3], n: [f64; 3], paint: u8) -> (i64, i64, i64, i64, i64, i64, u8) {
    (round(p[0] * 5e3), round(p[1] * 5e3), round(p[2] * 5e3), round(n[0] * 2.5), round(n[1] * 2.5), round(n[2] * 2.5), paint)
}

impl Cutter<'_> {
    fn corner(&mut self, c: &Corner, paint: u8) -> u32 {
        let next = self.o.paint.len() as u32;
        match c {
            &Corner::Own(i) => {
                let s = self.s;
                let p = [0, 1, 2].map(|r| s.at.x[i * 3 + r] as f64);
                let n = [0, 1, 2].map(|r| s.at.q[i * 3 + r] as f64);
                let j = *self.o.map.entry(corner_key(p, n, paint)).or_insert(next);
                if j == next {
                    self.push(p, n, paint, s.at.zone[i], s.ao[i] as f64, s.at.bone[i].clone());
                }
                j
            }
            Corner::Cut(b) => {
                let j = *self.o.map.entry(corner_key(b.p, b.n, paint)).or_insert(next);
                if j == next {
                    self.push(b.p, b.n, paint, b.z, b.a, b.b.clone());
                }
                j
            }
        }
    }

    fn push(&mut self, p: [f64; 3], n: [f64; 3], paint: u8, zone: u8, ao: f64, bone: Option<Weights>) {
        self.o.pos.extend(p);
        self.o.nor.extend(n);
        self.o.paint.push(paint);
        self.o.zone.push(zone);
        self.o.ao.push(ao);
        self.o.bone.push(bone);
    }

    fn colour_at(&self, u: f64, v: f64) -> u8 {
        let t = self.blend.as_ref().expect("only asked with a blend picture").texel(u, v);
        let r = t[0] as f64 / 255.0;
        let g = t[1] as f64 / 255.0 * (1.0 - r);
        let b = t[2] as f64 / 255.0 * (1.0 - r - g);
        let w = [r, g, b, 1.0 - r - g - b];
        let k = (1..4).fold(0, |k, i| if w[i] > w[k] { i } else { k });
        self.colours[k]
    }

    fn emit(&mut self, tri: &[Corner; 3], paint: u8) {
        let [i, j, k] = [0, 1, 2].map(|n| self.corner(&tri[n], paint));
        if i != j && j != k && i != k {
            self.o.idx.extend([i, j, k]);
        }
    }

    fn half(&self, x: &Corner, y: &Corner) -> Corner {
        let (a, b) = (self.s.get(x), self.s.get(y));
        let n = [0, 1, 2].map(|i| a.n[i] + b.n[i]);
        let l = hypot(n);
        let l = if l != 0.0 { l } else { 1.0 };
        Corner::Cut(Rc::new(Between {
            p: [0, 1, 2].map(|i| (a.p[i] + b.p[i]) / 2.0),
            n: n.map(|v| v / l),
            uv: [(a.uv[0] + b.uv[0]) / 2.0, (a.uv[1] + b.uv[1]) / 2.0],
            z: a.z,
            a: (a.a + b.a) / 2.0,
            b: a.b.as_ref().map(|ab| blend(ab, b.b.as_ref().unwrap_or(ab))),
        }))
    }

    /// Cuts a triangle into four while the layers change within it.
    fn split(&mut self, tri: [Corner; 3], depth: u32) {
        let [a, b, c] = [0, 1, 2].map(|i| self.s.get(&tri[i]));
        let at = |x: f64, y: f64, z: f64| self.colour_at(a.uv[0] * x + b.uv[0] * y + c.uv[0] * z, a.uv[1] * x + b.uv[1] * y + c.uv[1] * z);
        let m = at(1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0);
        let d = |p: &Between, q: &Between| hypot([p.p[0] - q.p[0], p.p[1] - q.p[1], p.p[2] - q.p[2]]);
        const TRIES: [[f64; 3]; 6] = [[0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [0.45, 0.45, 0.1], [0.45, 0.1, 0.45], [0.1, 0.45, 0.45]];
        if depth == 0 || d(&a, &b).max(d(&b, &c)).max(d(&a, &c)) < 0.012 || TRIES.iter().all(|t| at(t[0], t[1], t[2]) == m) {
            return self.emit(&tri, m);
        }
        let [ta, tb, tc] = tri;
        let (x, y, z) = (self.half(&ta, &tb), self.half(&tb, &tc), self.half(&tc, &ta));
        self.split([ta, x.clone(), z.clone()], depth - 1);
        self.split([x.clone(), tb, y.clone()], depth - 1);
        self.split([z.clone(), y.clone(), tc], depth - 1);
        self.split([x, y, z], depth - 1);
    }
}

#[allow(clippy::too_many_arguments)]
pub fn collect(d: &Doc, world: &[Mat], nodes: &[usize], slot: &str, skeleton: &Skeleton, pictures: &mut Pictures) -> R<Collected> {
    let par = d.parents();
    let mkeys = material_keys(d);
    let mut bones: Vec<String> = Vec::new();
    let mut pal: Vec<String> = Vec::new();
    let mut keys: Vec<String> = Vec::new();
    let mut groups: Vec<(&'static str, Group)> = Vec::new();
    for &n in nodes {
        let node = &d.nodes[n];
        let Some(mesh) = node.mesh else { continue };
        let skin = node.skin.map(|s| &d.skins[s]);
        let matrices: Option<Vec<Mat>> = skin.map(|s| s.joints.iter().enumerate().map(|(i, &j)| {
            let ib: Mat = s.inverse_bind[i * 16..i * 16 + 16].try_into().expect("sixteen numbers");
            mul(&world[j], &ib)
        }).collect());
        let zones: Option<Vec<u8>> = skin.map(|s| s.joints.iter().map(|&j| zone_of(d, &par, j)).collect());
        let joint_bones: Option<Vec<usize>> = skin.filter(|_| skeleton.names.is_some()).map(|s| s.joints.iter().map(|&j| {
            let name = skeleton.bone_of(d, &par, j);
            bones.iter().position(|b| b == name).unwrap_or_else(|| {
                bones.push(name.to_string());
                bones.len() - 1
            })
        }).collect());
        let mut standing: HashMap<[usize; 6], Rc<Standing>> = HashMap::new();
        for p in &d.meshes[mesh] {
            let Some(kind) = kind_of(d, p.material).filter(|_| p.mode == 4) else { continue };
            let at = groups.iter().position(|g| g.0 == kind).unwrap_or_else(|| {
                groups.push((kind, Group::default()));
                groups.len() - 1
            });
            let colours: Vec<u8> = paints(d, p.material).into_iter().enumerate().map(|(k, c)| {
                let key = format!("{}:{k}", p.material.map_or("none", |m| &mkeys[m]));
                let i = keys.iter().position(|x| *x == key).unwrap_or_else(|| {
                    keys.push(key);
                    pal.push(hex(c));
                    keys.len() - 1
                });
                i.min(255) as u8
            }).collect();
            let blend = if colours.len() > 1 { pictures.get(slot_texture(d, p.material, "blend_mask"))? } else { None };
            let hal = pictures.get(slot_texture(d, p.material, "hal_control"))?;
            let id = |a: Option<&Rc<Array>>| a.map_or(0, |a| Rc::as_ptr(a) as usize);
            let shared = [Some(&p.position), Some(&p.normal), p.joints[0].as_ref(), p.joints[1].as_ref(), p.weights[0].as_ref(), p.weights[1].as_ref()].map(id);
            let at_rest = standing.entry(shared).or_insert_with(|| Rc::new(stand(p, &world[n], matrices.as_deref(), zones.as_deref(), joint_bones.as_deref(), slot))).clone();
            let count = at_rest.zone.len();
            let stood = shaded(p, at_rest, hal.as_deref());
            let distinct = colours.iter().collect::<HashSet<_>>().len() > 1;
            let cut = blend.is_some() && distinct;
            let first = colours[0];
            let mut cutter = Cutter { s: &stood, o: &mut groups[at].1, colours: &colours, blend };
            let own: Vec<u32> = p.indices.clone().unwrap_or_else(|| (0..count as u32).collect());
            for t in own.chunks_exact(3) {
                let tri = [0, 1, 2].map(|i| Corner::Own(t[i] as usize));
                if cut {
                    cutter.split(tri, 3);
                } else {
                    cutter.emit(&tri, first);
                }
            }
        }
    }
    Ok(Collected { groups, paint: pal, keys, bones })
}

/// A primitive's texture coordinates and built-in shade.
fn shaded(p: &Prim, at: Rc<Standing>, hal: Option<&Picture>) -> Stood {
    let count = at.zone.len();
    let mut uv = vec![0f32; count * 2];
    if let Some(from) = &p.uv {
        for i in 0..count {
            uv[i * 2] = from.at(i, 0) as f32;
            uv[i * 2 + 1] = from.at(i, 1) as f32;
        }
    }
    let mut ao = vec![1f32; count];
    if let Some(hal) = hal {
        for i in 0..count {
            ao[i] = (hal.texel(uv[i * 2] as f64, uv[i * 2 + 1] as f64)[1] as f64 / 255.0) as f32;
        }
    }
    Stood { at, uv, ao }
}

fn stand(p: &Prim, own: &Mat, matrices: Option<&[Mat]>, zones: Option<&[u8]>, joint_bones: Option<&[usize]>, slot: &str) -> Standing {
    let count = p.position.count();
    let mut s = Standing { x: vec![0.0; count * 3], q: vec![0.0; count * 3], zone: vec![0; count], bone: vec![None; count] };
    let sets: Vec<_> = if matrices.is_some() {
        (0..2).filter_map(|i| Some((p.joints[i].as_ref()?, p.weights[i].as_ref()?))).collect()
    } else {
        Vec::new()
    };
    let mut bw: Weights = Vec::new();
    for i in 0..count {
        let mut a = *own;
        if let Some(matrices) = matrices {
            let mut m = [0.0; 16];
            let mut zw = [0.0f64; 7];
            bw.clear();
            for (js_, ws) in &sets {
                for k in 0..4 {
                    let w = ws.at(i, k);
                    if w != 0.0 {
                        let j = js_.raw[i * 4 + k] as usize;
                        zw[zones.expect("skinned")[j] as usize] += w;
                        if let Some(b) = joint_bones {
                            add_weight(&mut bw, b[j], w);
                        }
                        for e in 0..16 {
                            m[e] += w * matrices[j][e];
                        }
                    }
                }
            }
            a = m;
            let b = (1..7).fold(2, |b, k| if zw[k] > zw[b] { k } else { b });
            s.zone[i] = b as u8;
            s.bone[i] = Some(heaviest(bw.clone(), 3));
        }
        let q = [0, 1, 2].map(|k| p.normal.at(i, k));
        let [x, y, z] = [0, 1, 2].map(|k| p.position.raw[i * 3 + k]);
        let mut l = 0.0;
        for r in 0..3 {
            s.x[i * 3 + r] = (a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r]) as f32;
            let v = a[r] * q[0] + a[4 + r] * q[1] + a[8 + r] * q[2];
            s.q[i * 3 + r] = v as f32;
            l += v * v;
        }
        let l = l.sqrt();
        let l = if l != 0.0 { l } else { 1.0 };
        for r in 0..3 {
            s.q[i * 3 + r] = (s.q[i * 3 + r] as f64 / l) as f32;
        }
        // items that belong to one zone, or to a left/right pair, never spill into the torso
        if matrices.is_some() {
            let left = s.x[i * 3] < 0.0;
            match slot {
                "helmet" => s.zone[i] = 1,
                "arms" => s.zone[i] = if left { 3 } else { 4 },
                "core" if s.zone[i] != 5 && s.zone[i] != 6 => s.zone[i] = 2,
                "core" => s.zone[i] = 2,
                _ => {}
            }
        }
    }
    s
}

/// A carried item's small pieces that touch nothing (hidden or moving parts in the game's file): out when every gap
/// is over about 1 cm. Returns how many triangles went.
pub fn drop_loose(groups: &mut [(&'static str, Group)]) -> usize {
    fn root(up: &mut [usize], mut i: usize) -> usize {
        while up[i] != i {
            up[i] = up[up[i]];
            i = up[i];
        }
        i
    }
    let mut ids: HashMap<(i64, i64, i64), usize> = HashMap::new();
    let mut up: Vec<usize> = Vec::new();
    let mut at = |g: &Group, i: u32, up: &mut Vec<usize>| {
        let p = &g.pos[i as usize * 3..];
        *ids.entry((round(p[0] * 5e3), round(p[1] * 5e3), round(p[2] * 5e3))).or_insert_with(|| {
            up.push(up.len());
            up.len() - 1
        })
    };
    let mut triangles = Vec::new();
    for (gi, (_, g)) in groups.iter().enumerate() {
        for (t, tri) in g.idx.chunks_exact(3).enumerate() {
            let [a, b, c] = [0, 1, 2].map(|k| at(g, tri[k], &mut up));
            let (ra, rb) = (root(&mut up, a), root(&mut up, b));
            up[ra] = rb;
            let (rb, rc) = (root(&mut up, b), root(&mut up, c));
            up[rb] = rc;
            triangles.push((gi, t * 3, a));
        }
    }
    const H: f64 = 0.01;
    let mut cell: HashMap<(i32, i32, i32), i64> = HashMap::new();
    let mut size: HashMap<usize, usize> = HashMap::new();
    let mut cells: HashMap<usize, HashSet<(i32, i32, i32)>> = HashMap::new();
    let total = triangles.len();
    for &(gi, t, a) in &triangles {
        let r = root(&mut up, a);
        let g = &groups[gi].1;
        let p = [0, 1, 2].map(|k| {
            let v = g.idx[t + k] as usize * 3;
            [g.pos[v], g.pos[v + 1], g.pos[v + 2]]
        });
        let longest = (0..3).map(|k| hypot([0, 1, 2].map(|i| p[k][i] - p[(k + 1) % 3][i]))).fold(f64::MIN, f64::max);
        let n = ((longest / H).ceil() + 1.0).min(40.0) as usize;
        *size.entry(r).or_insert(0) += 1;
        let own = cells.entry(r).or_default();
        for i in 0..=n {
            for j in 0..=n - i {
                let k = [0, 1, 2].map(|x| ((p[0][x] * i as f64 + p[1][x] * j as f64 + p[2][x] * (n - i - j) as f64) / n as f64 / H).floor() as i32);
                let k = (k[0], k[1], k[2]);
                own.insert(k);
                let o = cell.entry(k).or_insert(r as i64);
                if *o != r as i64 {
                    *o = -1;
                }
            }
        }
    }
    let near = |r: usize, own: &HashSet<(i32, i32, i32)>| {
        own.iter().any(|&(x, y, z)| {
            (-1..2).any(|a| (-1..2).any(|b| (-1..2).any(|c| cell.get(&(x + a, y + b, z + c)).is_some_and(|&o| o != r as i64))))
        })
    };
    let out: HashSet<usize> = size.iter().filter(|&(&r, &n)| (n as f64) < total as f64 * 0.05 && !near(r, &cells[&r])).map(|(&r, _)| r).collect();
    if out.is_empty() {
        return 0;
    }
    let mut cut = 0;
    for (_, g) in groups.iter_mut() {
        let mut keep = Vec::with_capacity(g.idx.len());
        for tri in g.idx.chunks_exact(3) {
            let a = at(g, tri[0], &mut up);
            if out.contains(&root(&mut up, a)) {
                cut += 1;
            } else {
                keep.extend_from_slice(tri);
            }
        }
        g.idx = keep;
    }
    cut
}

/// The shared colour list of an item's two bodies.
#[derive(Default, Clone)]
pub struct Shared {
    pub keys: Vec<String>,
    pub paint: Vec<String>,
}

pub struct Packed {
    pub data: Vec<u8>,
    pub triangles: usize,
    pub paint: Vec<String>,
}

/// `+x.toFixed(digits)`: the exact value rounded, halves away from nothing.
pub fn fixed(x: f64, digits: usize) -> f64 {
    let exact = format!("{:.60}", x.abs());
    let dot = exact.find('.').expect("a decimal point");
    let kept = &exact[..dot + 1 + digits];
    let up = exact.as_bytes()[dot + 1 + digits] >= b'5';
    let mut v: f64 = kept.parse().expect("digits");
    if up {
        let scale = 10f64.powi(digits as i32);
        v = ((v * scale).round() + 1.0) / scale;
    }
    if x < 0.0 { -v } else { v }
}

/// A number as JavaScript writes it in JSON (the sizes used here never need an exponent).
pub fn number(x: f64) -> String {
    if x == 0.0 { "0".into() } else { format!("{x}") }
}

pub fn list(v: &[f64]) -> String {
    format!("[{}]", v.iter().map(|&x| number(x)).collect::<Vec<_>>().join(","))
}

/// The file: the header's length, the header padded to four, the buffers.
pub fn file(header: String, buffers: &[Vec<u8>]) -> Vec<u8> {
    let pad = (4 - header.len() % 4) % 4;
    let mut out = ((header.len() + pad) as u32).to_le_bytes().to_vec();
    out.extend(header.as_bytes());
    out.extend(std::iter::repeat_n(b' ', pad));
    for b in buffers {
        out.extend(b);
    }
    out
}

/// How far a shape is thinned.
#[derive(Clone, Copy)]
pub enum Thin {
    /// To this many triangles, shared among the kinds by their size (the plain head).
    Triangles(usize),
    /// As far as nothing moves more than this many metres: a simple piece gets small by itself, a rich one keeps
    /// what it needs.
    Within(f64),
}

/// Thins each kind and packs it. `head`: what else the header says (`,"loc":{…}`).
pub fn pack(c: &Collected, thin: Thin, head: &str, shared: &mut Shared) -> Packed {
    let groups: Vec<_> = c.groups.iter().filter(|g| !g.1.idx.is_empty()).collect();
    let total = groups.iter().map(|g| g.1.idx.len()).sum::<usize>() / 3;
    let (mut lo, mut hi) = ([1e9; 3], [-1e9; 3]);
    for (_, g) in &groups {
        for (i, &v) in g.pos.iter().enumerate() {
            let k = i % 3;
            if v < lo[k] {
                lo[k] = v;
            }
            if v > hi[k] {
                hi[k] = v;
            }
        }
    }
    let size = (hi[0] - lo[0]).max(hi[1] - lo[1]).max(hi[2] - lo[2]);
    let stride = if c.bones.is_empty() { 12 } else { 20 };
    let mut used = std::collections::BTreeSet::new();
    let mut thinned = Vec::new();
    for (kind, g) in groups.iter().map(|g| (g.0, &g.1)) {
        let mut idx = g.idx.clone();
        let positions: Vec<f32> = g.pos.iter().map(|&v| v as f32).collect();
        let n = g.paint.len();
        let mut attributes = Vec::with_capacity(n * 7);
        for i in 0..n {
            let p = g.paint[i] as usize;
            let rgb = [0.37, 0.61, 0.83].map(|f| (p as f64 * f % 1.0) as f32);
            attributes.extend([g.nor[i * 3] as f32, g.nor[i * 3 + 1] as f32, g.nor[i * 3 + 2] as f32, g.ao[i] as f32, rgb[0], rgb[1], rgb[2]]);
        }
        match thin {
            Thin::Triangles(budget) => {
                let glass = kind == "glass";
                let share = (budget as f64 * idx.len() as f64 / 3.0 / total as f64).floor() as usize;
                let want = share.max(if glass { 900 } else { 150 }) * 3;
                if idx.len() > want {
                    idx = simplify(&idx, &positions, &attributes, &[1.2, 1.2, 1.2, 0.12, 0.3, 0.3, 0.3], want, if glass { 0.004 } else { 0.025 });
                }
            }
            Thin::Within(metres) => idx = simplify_within(&idx, &positions, &attributes, metres as f32),
        }
        if idx.is_empty() {
            continue;
        }
        used.extend(idx.iter().map(|&i| g.paint[i as usize]));
        thinned.push((kind, g, idx));
    }
    let mut slot = [0u8; 256];
    for &i in &used {
        let key = c.keys.get(i as usize).cloned().unwrap_or_else(|| i.to_string());
        let k = shared.keys.iter().position(|x| *x == key).unwrap_or_else(|| {
            shared.keys.push(key);
            shared.paint.push(c.paint.get(i as usize).cloned().unwrap_or_default());
            shared.keys.len() - 1
        });
        if shared.paint.len() <= k {
            shared.paint.resize(k + 1, String::new());
        }
        shared.paint[k] = c.paint.get(i as usize).cloned().unwrap_or_default();
        slot[i as usize] = k as u8;
    }
    let (mut parts, mut buffers, mut off, mut triangles) = (Vec::new(), Vec::new(), 0usize, 0usize);
    for (kind, g, mut idx) in thinned {
        let (remap, n) = mesh::reorder(&mut idx);
        let mut v = vec![0u8; n * stride];
        for (i, &j) in remap.iter().enumerate() {
            if j == u32::MAX {
                continue;
            }
            let at = &mut v[j as usize * stride..(j as usize + 1) * stride];
            for k in 0..3 {
                let q = round((g.pos[i * 3 + k] as f32 as f64 - lo[k]) / size * 65535.0);
                at[k * 2..k * 2 + 2].copy_from_slice(&(q as u16).to_le_bytes());
                at[8 + k] = round(g.nor[i * 3 + k] * 127.0) as u8;
            }
            at[6] = slot[g.paint[i] as usize];
            at[7] = g.zone[i];
            at[11] = round(g.ao[i] * 255.0) as u8;
            if stride > 12 {
                let rest = vec![(0usize, 1.0)];
                let weights = g.bone[i].as_ref().unwrap_or(&rest);
                let mut left = 255i64;
                for (k, &(b, w)) in weights.iter().enumerate() {
                    let q = if k == weights.len() - 1 { left } else { left.min(round(w * 15.0) * 17) };
                    left -= q;
                    at[12 + k] = b as u8;
                    at[16 + k] = q as u8;
                }
            }
        }
        let vb = mesh::encode_vertices(&v, n, stride);
        let ib = mesh::encode_indices(&idx);
        parts.push(format!("{{\"kind\":\"{kind}\",\"n\":{n},\"i\":{},\"vb\":[{off},{}],\"ib\":[{},{}]}}", idx.len(), vb.len(), off + vb.len(), ib.len()));
        off += vb.len() + ib.len();
        triangles += idx.len() / 3;
        buffers.push(vb);
        buffers.push(ib);
    }
    let bones = if stride > 12 { format!("\"bones\":{},", json!(c.bones)) } else { String::new() };
    let header = format!("{{\"v\":2,\"stride\":{stride},{bones}\"lo\":{},\"size\":{},\"parts\":[{}]{head}}}",
        list(&lo.map(|x| fixed(x, 5))), number(fixed(size, 5)), parts.join(","));
    Packed { data: file(header, &buffers), triangles, paint: shared.paint.clone() }
}

/// meshoptimizer's thinning that looks at normals, shade and paint as well, borders between them free to move.
pub fn simplify(indices: &[u32], positions: &[f32], attributes: &[f32], weights: &[f32], target: usize, error: f32) -> Vec<u32> {
    const PERMISSIVE: u32 = 32;
    let mut out = vec![0u32; indices.len()];
    let stride = weights.len();
    // SAFETY: `out` holds as many indices as go in; `stride` attributes for every position, each with a weight
    let n = unsafe {
        ffi::meshopt_simplifyWithAttributes(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), positions.len() / 3, 12,
            attributes.as_ptr(), stride * 4, weights.as_ptr(), stride, std::ptr::null(), target, error, PERMISSIVE, std::ptr::null_mut())
    };
    out.truncate(n);
    out
}

/// What counts as much as the largest movement: a normal, shade or paint off by this. The number for normals is far
/// under the turn that shows: the thinner spreads an error over all it touches, and at 0.25 large flat plates came
/// out with big dark triangles.
const NORMAL_OFF: f32 = 0.01;
const SHADE_OFF: f32 = 0.2;
const PAINT_OFF: f32 = 0.3;
/// Normals further apart than this cosine at one place are a hard edge.
const HARD_EDGE: f32 = 0.7;

/// Thins as far as the surface moves no more than `metres` (meshoptimizer's measure, not a strict largest distance).
/// `attributes`: normal, shade and paint, seven for every position. Hard edges stay.
pub fn simplify_within(indices: &[u32], positions: &[f32], attributes: &[f32], metres: f32) -> Vec<u32> {
    const ERROR_ABSOLUTE: u32 = 4;
    const PERMISSIVE: u32 = 32;
    const PROTECT: u8 = 2;
    let n = positions.len() / 3;
    if indices.is_empty() || n == 0 {
        return Vec::new();
    }
    // meshoptimizer weighs attributes against positions scaled to the shape's own size
    let mut extent = 0f32;
    for k in 0..3 {
        let axis = positions.iter().skip(k).step_by(3);
        extent = extent.max(axis.clone().copied().fold(f32::MIN, f32::max) - axis.copied().fold(f32::MAX, f32::min));
    }
    let unit = metres / extent.max(1e-6);
    let weights = [NORMAL_OFF, NORMAL_OFF, NORMAL_OFF, SHADE_OFF, PAINT_OFF, PAINT_OFF, PAINT_OFF].map(|off| unit / off);
    let normal = |i: usize| [attributes[i * 7], attributes[i * 7 + 1], attributes[i * 7 + 2]];
    let mut first: HashMap<[u32; 3], Vec<usize>> = HashMap::new();
    for i in 0..n {
        first.entry([0, 1, 2].map(|k| positions[i * 3 + k].to_bits())).or_default().push(i);
    }
    let mut lock = vec![0u8; n];
    for same in first.values() {
        let a = normal(same[0]);
        if same.iter().any(|&i| normal(i).iter().zip(a).map(|(x, y)| x * y).sum::<f32>() < HARD_EDGE) {
            for &i in same {
                lock[i] = PROTECT;
            }
        }
    }
    let mut out = vec![0u32; indices.len()];
    // SAFETY: `out` holds as many indices as go in; seven attributes and one lock byte for every position
    let count = unsafe {
        ffi::meshopt_simplifyWithAttributes(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), n, 12,
            attributes.as_ptr(), 7 * 4, weights.as_ptr(), 7, lock.as_ptr(), 0, metres, ERROR_ABSOLUTE | PERMISSIVE, std::ptr::null_mut())
    };
    out.truncate(count);
    out
}

/// Every material's layer colours, by the name they are kept under: for a recolour of a shape already made.
pub fn colours_by_key(d: &Doc) -> HashMap<String, String> {
    let keys = material_keys(d);
    let mut out = HashMap::new();
    for (i, key) in keys.iter().enumerate() {
        for (k, c) in paints(d, Some(i)).into_iter().enumerate() {
            out.insert(format!("{key}:{k}"), hex(c));
        }
    }
    out
}

/// The same for two pieces whose shapes come out the same: everything but the colours.
pub fn geometry_key(d: &Doc, world: &[Mat], nodes: &[usize], slot: &str, body: &str, how: &str, keys: &[String]) -> String {
    let mut h = Sha256::new();
    let mkeys = material_keys(d);
    h.update(format!("{slot}|{body}|{how}|{keys:?}"));
    for &n in nodes {
        h.update(&d.nodes[n].name);
        for v in world[n] {
            h.update(v.to_le_bytes());
        }
        for p in &d.meshes[d.nodes[n].mesh.expect("a mesh node")] {
            h.update(format!("{}|{:?}|{}|{:?}|{:?}", p.material.map_or("none", |m| &mkeys[m]), kind_of(d, p.material), paints(d, p.material).len(),
                slot_texture(d, p.material, "blend_mask"), slot_texture(d, p.material, "hal_control")));
            let arrays = [Some(&p.position), Some(&p.normal), p.uv.as_ref(), p.joints[0].as_ref(), p.joints[1].as_ref(), p.weights[0].as_ref(), p.weights[1].as_ref()];
            for a in arrays.into_iter().flatten() {
                h.update((a.raw.len() as u64).to_le_bytes());
                for &v in &a.raw {
                    h.update((v as f32).to_le_bytes());
                }
            }
            for &i in p.indices.iter().flatten() {
                h.update(i.to_le_bytes());
            }
        }
    }
    if how != "worn" {
        for (i, n) in d.nodes.iter().enumerate() {
            if regex!("(?i)attach|grip_").is_match(&n.name) {
                h.update(&n.name);
                for v in world[i] {
                    h.update(v.to_le_bytes());
                }
            }
        }
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::simplify_within;

    /// A square of 0.2 m, `n` by `n` cells, lifted by `high` along its middle line.
    fn sheet(n: usize, high: f32) -> (Vec<u32>, Vec<f32>, Vec<f32>) {
        let (mut idx, mut pos, mut at) = (Vec::new(), Vec::new(), Vec::new());
        for y in 0..=n {
            for x in 0..=n {
                pos.extend([x as f32 / n as f32 * 0.2, y as f32 / n as f32 * 0.2, if x == n / 2 { high } else { 0.0 }]);
                at.extend([0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0]);
            }
        }
        for y in 0..n {
            for x in 0..n {
                let a = (y * (n + 1) + x) as u32;
                let up = n as u32 + 1;
                idx.extend([a, a + 1, a + up, a + 1, a + up + 1, a + up]);
            }
        }
        (idx, pos, at)
    }

    #[test]
    fn a_flat_sheet_gets_small_and_thin_trim_stays() {
        let (idx, pos, at) = sheet(20, 0.0);
        assert!(simplify_within(&idx, &pos, &at, 0.0006).len() / 3 < 20);
        let (idx, pos, at) = sheet(20, 0.003);
        let out = simplify_within(&idx, &pos, &at, 0.0006);
        assert!(out.len() < idx.len() / 2);
        assert!(out.iter().any(|&i| pos[i as usize * 3 + 2] > 0.0), "the raised line is still there");
    }
}
