//! The helper's GLB files, read as the baking script's library reads them.

use crate::R;
use crate::bake::js;
use serde_json::Value;
use std::collections::HashMap;
use std::rc::Rc;

/// A 4x4 matrix, column after column.
pub type Mat = [f64; 16];

pub fn mul(a: &Mat, b: &Mat) -> Mat {
    let mut o = [0.0; 16];
    for c in 0..4 {
        for r in 0..4 {
            let mut x = 0.0;
            for k in 0..4 {
                x += a[k * 4 + r] * b[c * 4 + k];
            }
            o[c * 4 + r] = x;
        }
    }
    o
}

/// Where a joint or node stands: move, turn (x, y, z, w) and stretch.
#[derive(Clone, Copy)]
pub struct Trs {
    pub t: [f64; 3],
    pub r: [f64; 4],
    pub s: [f64; 3],
}

impl Trs {
    pub fn matrix(&self) -> Mat {
        let [x, y, z, w] = self.r;
        let (x2, y2, z2) = (x + x, y + y, z + z);
        let (xx, xy, xz) = (x * x2, x * y2, x * z2);
        let (yy, yz, zz) = (y * y2, y * z2, z * z2);
        let (wx, wy, wz) = (w * x2, w * y2, w * z2);
        let [sx, sy, sz] = self.s;
        let [tx, ty, tz] = self.t;
        [(1.0 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0.0, (xy - wz) * sy, (1.0 - (xx + zz)) * sy, (yz + wx) * sy, 0.0,
            (xz + wy) * sz, (yz - wx) * sz, (1.0 - (xx + yy)) * sz, 0.0, tx, ty, tz, 1.0]
    }

    /// A node's matrix taken apart, as the script's library does on reading (its stretch in 32-bit numbers).
    fn of(m: &Mat) -> Trs {
        let len = |a: f64, b: f64, c: f64| (a * a + b * b + c * c).sqrt();
        let mut sx = len(m[0], m[1], m[2]);
        let sy = len(m[4], m[5], m[6]);
        let sz = len(m[8], m[9], m[10]);
        if determinant(m) < 0.0 {
            sx = -sx;
        }
        let mut n = *m;
        for (from, by) in [(0, 1.0 / sx), (4, 1.0 / sy), (8, 1.0 / sz)] {
            for v in &mut n[from..from + 3] {
                *v *= by;
            }
        }
        let is = [0, 4, 8].map(|i| 1.0 / (len(n[i], n[i + 1], n[i + 2]) as f32 as f64));
        let (s11, s12, s13) = (n[0] * is[0], n[1] * is[1], n[2] * is[2]);
        let (s21, s22, s23) = (n[4] * is[0], n[5] * is[1], n[6] * is[2]);
        let (s31, s32, s33) = (n[8] * is[0], n[9] * is[1], n[10] * is[2]);
        let trace = s11 + s22 + s33;
        let r = if trace > 0.0 {
            let s = (trace + 1.0).sqrt() * 2.0;
            [(s23 - s32) / s, (s31 - s13) / s, (s12 - s21) / s, 0.25 * s]
        } else if s11 > s22 && s11 > s33 {
            let s = (1.0 + s11 - s22 - s33).sqrt() * 2.0;
            [0.25 * s, (s12 + s21) / s, (s31 + s13) / s, (s23 - s32) / s]
        } else if s22 > s33 {
            let s = (1.0 + s22 - s11 - s33).sqrt() * 2.0;
            [(s12 + s21) / s, 0.25 * s, (s23 + s32) / s, (s31 - s13) / s]
        } else {
            let s = (1.0 + s33 - s11 - s22).sqrt() * 2.0;
            [(s31 + s13) / s, (s23 + s32) / s, 0.25 * s, (s12 - s21) / s]
        };
        Trs { t: [m[12], m[13], m[14]], r, s: [sx, sy, sz] }
    }
}

fn determinant(a: &Mat) -> f64 {
    let [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = *a;
    let b0 = a00 * a11 - a01 * a10;
    let b1 = a00 * a12 - a02 * a10;
    let b2 = a01 * a12 - a02 * a11;
    let b3 = a20 * a31 - a21 * a30;
    let b4 = a20 * a32 - a22 * a30;
    let b5 = a21 * a32 - a22 * a31;
    let b6 = a00 * b5 - a01 * b4 + a02 * b3;
    let b7 = a10 * b5 - a11 * b4 + a12 * b3;
    let b8 = a20 * b2 - a21 * b1 + a22 * b0;
    let b9 = a30 * b2 - a31 * b1 + a32 * b0;
    a13 * b6 - a03 * b7 + a33 * b8 - a23 * b9
}

pub struct Node {
    pub name: String,
    pub local: Trs,
    pub children: Vec<usize>,
    pub mesh: Option<usize>,
    pub skin: Option<usize>,
}

/// An accessor's numbers, `size` to the element; whole numbers that stand for fractions are already divided.
pub struct Array {
    pub size: usize,
    pub raw: Vec<f64>,
    pub unit: Option<f64>,
}

impl Array {
    pub fn count(&self) -> usize {
        self.raw.len() / self.size
    }
    /// Element `i`, number `k`, as a fraction where the file says so.
    pub fn at(&self, i: usize, k: usize) -> f64 {
        let v = self.raw[i * self.size + k];
        match self.unit {
            Some(u) => (v / u).max(-1.0),
            None => v,
        }
    }
}

pub struct Prim {
    pub material: Option<usize>,
    pub mode: u64,
    /// Many primitives of a mesh draw from the same numbers: each is read once.
    pub position: Rc<Array>,
    pub normal: Rc<Array>,
    pub uv: Option<Rc<Array>>,
    pub joints: [Option<Rc<Array>>; 2],
    pub weights: [Option<Rc<Array>>; 2],
    pub indices: Option<Vec<u32>>,
}

pub struct Material {
    pub name: String,
    pub extras: Value,
    pub base: [f64; 3],
    pub emissive: [f64; 3],
    pub transmission: bool,
}

pub struct Skin {
    pub joints: Vec<usize>,
    pub inverse_bind: Vec<f64>,
}

pub struct Doc {
    pub nodes: Vec<Node>,
    pub meshes: Vec<Vec<Prim>>,
    pub materials: Vec<Material>,
    pub skins: Vec<Skin>,
    /// The first animation's first key of each channel: node, which of t r s, value.
    pub first_keys: Vec<(usize, u8, Vec<f64>)>,
}

fn number(v: &Value) -> usize {
    v.as_u64().unwrap_or(0) as usize
}

fn numbers<const N: usize>(v: &Value, otherwise: [f64; N]) -> [f64; N] {
    let mut out = otherwise;
    if let Some(a) = v.as_array() {
        for (o, x) in out.iter_mut().zip(a) {
            *o = x.as_f64().unwrap_or(0.0);
        }
    }
    out
}

fn array(json: &Value, bin: &[u8], at: usize) -> R<Array> {
    let a = &json["accessors"][at];
    let view = &json["bufferViews"][number(&a["bufferView"])];
    let kind = number(&a["componentType"]);
    let width = match kind {
        5120 | 5121 => 1,
        5122 | 5123 => 2,
        5125 | 5126 => 4,
        _ => return Err("glb: unknown number type".into()),
    };
    let size = match a["type"].as_str() {
        Some("SCALAR") => 1,
        Some("VEC2") => 2,
        Some("VEC3") => 3,
        Some("VEC4") => 4,
        Some("MAT4") => 16,
        _ => return Err("glb: unknown element type".into()),
    };
    let count = number(&a["count"]);
    let stride = view["byteStride"].as_u64().map_or(size * width, |s| s as usize);
    let start = number(&view["byteOffset"]) + number(&a["byteOffset"]);
    if count > 0 && start + (count - 1) * stride + size * width > bin.len() {
        return Err("glb: accessor past the end".into());
    }
    let mut raw = Vec::with_capacity(count * size);
    for i in 0..count {
        let element = &bin[start + i * stride..start + i * stride + size * width];
        for b in element.chunks_exact(width) {
            raw.push(match kind {
                5120 => b[0] as i8 as f64,
                5121 => b[0] as f64,
                5122 => i16::from_le_bytes([b[0], b[1]]) as f64,
                5123 => u16::from_le_bytes([b[0], b[1]]) as f64,
                5125 => u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64,
                _ => f32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64,
            });
        }
    }
    let unit = a["normalized"].as_bool().unwrap_or(false).then_some(match kind {
        5120 => 127.0,
        5121 => 255.0,
        5122 => 32767.0,
        _ => 65535.0,
    });
    Ok(Array { size, raw, unit })
}

impl Doc {
    pub fn read(data: &[u8]) -> R<Doc> {
        let word = |at: usize| data.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize).ok_or("glb: cut short");
        let n = word(12)?;
        let json: Value = serde_json::from_slice(data.get(20..20 + n).ok_or("glb: cut short")?)?;
        let bin = data.get(28 + n..).unwrap_or(&[]);
        let list = |v: &Value| v.as_array().cloned().unwrap_or_default();

        let nodes = list(&json["nodes"]).iter().map(|d| {
            let local = if d["matrix"].is_array() {
                let mut m = [0.0; 16];
                (m[0], m[5], m[10], m[15]) = (1.0, 1.0, 1.0, 1.0);
                Trs::of(&numbers(&d["matrix"], m))
            } else {
                Trs { t: numbers(&d["translation"], [0.0; 3]), r: numbers(&d["rotation"], [0.0, 0.0, 0.0, 1.0]), s: numbers(&d["scale"], [1.0; 3]) }
            };
            Node {
                name: d["name"].as_str().unwrap_or("").to_string(),
                local,
                children: list(&d["children"]).iter().map(number).collect(),
                mesh: d["mesh"].as_u64().map(|v| v as usize),
                skin: d["skin"].as_u64().map(|v| v as usize),
            }
        }).collect();

        let mut read: HashMap<usize, Rc<Array>> = HashMap::new();
        let mut meshes = Vec::new();
        for mesh in list(&json["meshes"]) {
            let mut prims = Vec::new();
            for p in list(&mesh["primitives"]) {
                let mut attribute = |name: &str| -> R<Option<Rc<Array>>> {
                    let Some(i) = p["attributes"][name].as_u64().map(|i| i as usize) else { return Ok(None) };
                    if let Some(a) = read.get(&i) {
                        return Ok(Some(a.clone()));
                    }
                    let a = Rc::new(array(&json, bin, i)?);
                    read.insert(i, a.clone());
                    Ok(Some(a))
                };
                prims.push(Prim {
                    material: p["material"].as_u64().map(|v| v as usize),
                    mode: p["mode"].as_u64().unwrap_or(4),
                    position: attribute("POSITION")?.ok_or("glb: no positions")?,
                    normal: attribute("NORMAL")?.ok_or("glb: no normals")?,
                    uv: attribute("TEXCOORD_0")?,
                    joints: [attribute("JOINTS_0")?, attribute("JOINTS_1")?],
                    weights: [attribute("WEIGHTS_0")?, attribute("WEIGHTS_1")?],
                    indices: p["indices"].as_u64().map(|i| array(&json, bin, i as usize)).transpose()?.map(|a| a.raw.iter().map(|&v| v as u32).collect()),
                });
            }
            meshes.push(prims);
        }

        let materials = list(&json["materials"]).iter().map(|m| {
            let base: [f64; 4] = numbers(&m["pbrMetallicRoughness"]["baseColorFactor"], [1.0; 4]);
            Material {
                name: m["name"].as_str().unwrap_or("").to_string(),
                extras: m["extras"].clone(),
                base: [base[0], base[1], base[2]],
                emissive: numbers(&m["emissiveFactor"], [0.0; 3]),
                transmission: m["extensions"]["KHR_materials_transmission"].is_object(),
            }
        }).collect();

        let mut skins = Vec::new();
        for s in list(&json["skins"]) {
            let inverse_bind = match s["inverseBindMatrices"].as_u64() {
                Some(i) => array(&json, bin, i as usize)?.raw,
                None => Vec::new(),
            };
            skins.push(Skin { joints: list(&s["joints"]).iter().map(number).collect(), inverse_bind });
        }

        let mut first_keys = Vec::new();
        let animation = &json["animations"][0];
        for channel in list(&animation["channels"]) {
            let path = match channel["target"]["path"].as_str() {
                Some("translation") => b't',
                Some("rotation") => b'r',
                Some("scale") => b's',
                _ => continue,
            };
            let output = array(&json, bin, number(&animation["samplers"][number(&channel["sampler"])]["output"]))?;
            first_keys.push((number(&channel["target"]["node"]), path, (0..output.size).map(|k| output.at(0, k)).collect()));
        }

        Ok(Doc { nodes, meshes, materials, skins, first_keys })
    }

    /// Each node's parent: the first that names it, rings cut open.
    pub fn parents(&self) -> Vec<Option<usize>> {
        let mut par: Vec<Option<usize>> = vec![None; self.nodes.len()];
        let mut order = Vec::new();
        for (i, n) in self.nodes.iter().enumerate() {
            for &c in &n.children {
                if par[c].is_none() {
                    par[c] = Some(i);
                    order.push(c);
                }
            }
        }
        for n in order {
            let mut seen = vec![n];
            let mut q = n;
            while let Some(u) = par[q] {
                if seen.contains(&u) {
                    par[q] = None;
                    break;
                }
                seen.push(u);
                q = u;
            }
        }
        par
    }
}

/// Every node's place in the game's own directions (z up). `clip` puts joints where a pose has them, by name;
/// `turn` turns some joints and all below them about their own place.
pub fn worlds(d: &Doc, clip: Option<&dyn Fn(&str) -> Option<Trs>>, turn: Option<&dyn Fn(&str) -> Option<Mat>>) -> Vec<Mat> {
    const TO_GAME: Mat = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0];
    let par = d.parents();
    let mut w: Vec<Option<Mat>> = vec![None; d.nodes.len()];
    let mut line = Vec::new();
    for i in 0..d.nodes.len() {
        let mut n = Some(i);
        while let Some(k) = n.filter(|&k| w[k].is_none()) {
            line.push(k);
            n = par[k];
        }
        while let Some(k) = line.pop() {
            let up = par[k].and_then(|p| w[p]).unwrap_or(TO_GAME);
            let name = &d.nodes[k].name;
            let own = clip.and_then(|c| c(name)).unwrap_or(d.nodes[k].local);
            let mut m = mul(&up, &own.matrix());
            if let Some(e) = turn.and_then(|t| t(name)) {
                m = mul(&mul(&moved(m[12], m[13], m[14]), &mul(&e, &moved(-m[12], -m[13], -m[14]))), &m);
            }
            w[k] = Some(m);
        }
    }
    w.into_iter().map(|m| m.unwrap_or(TO_GAME)).collect()
}

pub fn moved(x: f64, y: f64, z: f64) -> Mat {
    [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, x, y, z, 1.0]
}

/// A turn about the x or the y axis, in degrees.
pub fn turned(about_x: bool, degrees: f64) -> Mat {
    let a = degrees * std::f64::consts::PI / 180.0;
    let (c, s) = (js::cos(a), js::sin(a));
    if about_x {
        [1.0, 0.0, 0.0, 0.0, 0.0, c, s, 0.0, 0.0, -s, c, 0.0, 0.0, 0.0, 0.0, 1.0]
    } else {
        [c, 0.0, -s, 0.0, 0.0, 1.0, 0.0, 0.0, s, 0.0, c, 0.0, 0.0, 0.0, 0.0, 1.0]
    }
}
