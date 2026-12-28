//! What the painter reads: our paint files, the player's meshes (glTF), materials (XML) and pictures (PNG).

use super::super::js::byte;
use crate::R;
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub fn json(path: &Path) -> R<Value> {
    Ok(serde_json::from_slice(&std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?)?)
}

/// Paths inside the extracted files, whatever their case.
pub struct Files {
    data: PathBuf,
    listed: HashMap<PathBuf, HashMap<String, std::ffi::OsString>>,
    pub read: HashMap<PathBuf, usize>,
}

impl Files {
    pub fn new(cache: &Path) -> Files {
        Files { data: cache.join("x").join("Data"), listed: HashMap::new(), read: HashMap::new() }
    }
    pub fn find(&mut self, rel: &str) -> Option<PathBuf> {
        let mut at = self.data.clone();
        for part in rel.replace('\\', "/").split('/') {
            let names = self.listed.entry(at.clone()).or_insert_with(|| {
                std::fs::read_dir(&at).map(|d| d.flatten().map(|e| (e.file_name().to_string_lossy().to_lowercase(), e.file_name())).collect()).unwrap_or_default()
            });
            if part.is_empty() {
                continue;
            }
            at = at.join(names.get(&part.to_lowercase())?);
        }
        Some(at)
    }
    pub fn bytes(&mut self, path: &Path) -> R<Vec<u8>> {
        let b = std::fs::read(path)?;
        self.read.insert(path.to_path_buf(), b.len());
        Ok(b)
    }
}

pub struct Node {
    pub tag: String,
    pub attrs: HashMap<String, String>,
    pub kids: Vec<Node>,
}

impl Node {
    /// Every tag of this name below, in the order they stand.
    pub fn all<'a>(&'a self, tag: &str, out: &mut Vec<&'a Node>) {
        for k in &self.kids {
            if k.tag == tag {
                out.push(k);
            }
            k.all(tag, out);
        }
    }
    pub fn attr(&self, name: &str) -> Option<&str> {
        self.attrs.get(name).map(String::as_str)
    }
}

/// Enough XML for what we need: the tags and their attributes, as the script's own reader takes them.
pub struct Xml {
    tag: Regex,
    attr: Regex,
}

impl Xml {
    pub fn new() -> Xml {
        Xml {
            tag: Regex::new(r#"<(/)?([0-9A-Za-z_:]+)((?:\s+[0-9A-Za-z_:]+="[^"]*")*)\s*(/)?>"#).unwrap(),
            attr: Regex::new(r#"([0-9A-Za-z_:]+)="([^"]*)""#).unwrap(),
        }
    }
    pub fn parse(&self, text: &str) -> Option<Node> {
        let mut stack = vec![Node { tag: String::new(), attrs: HashMap::new(), kids: Vec::new() }];
        for m in self.tag.captures_iter(text) {
            if m.get(1).is_some() {
                if stack.len() > 1 {
                    let done = stack.pop().unwrap();
                    stack.last_mut().unwrap().kids.push(done);
                }
                continue;
            }
            let attrs = self.attr.captures_iter(&m[3]).map(|a| (a[1].to_string(), a[2].to_string())).collect();
            let node = Node { tag: m[2].to_string(), attrs, kids: Vec::new() };
            if m.get(4).is_some() {
                stack.last_mut().unwrap().kids.push(node);
            } else {
                stack.push(node);
            }
        }
        while stack.len() > 1 {
            let done = stack.pop().unwrap();
            stack.last_mut().unwrap().kids.push(done);
        }
        stack.pop().unwrap().kids.into_iter().next()
    }
}

/// One drawn part of a mesh file.
#[derive(Clone)]
pub struct Prim {
    pub material: usize,
    pub p: Vec<f64>,
    pub n: Vec<f64>,
    pub uv: Option<Vec<f64>>,
    pub idx: Vec<u32>,
}

fn gltf(b: &[u8]) -> R<(Value, &[u8])> {
    let n = u32::from_le_bytes(b.get(12..16).ok_or("short glb")?.try_into()?) as usize;
    let head = serde_json::from_slice(b.get(20..20 + n).ok_or("short glb")?)?;
    Ok((head, b.get(28 + n..).unwrap_or_default()))
}

fn prims(b: &[u8]) -> R<Vec<Prim>> {
    let (j, bin) = gltf(b)?;
    let get = |i: &Value| -> R<Vec<f64>> {
        let a = &j["accessors"][i.as_u64().ok_or("no accessor")? as usize];
        let v = &j["bufferViews"][a["bufferView"].as_u64().ok_or("no view")? as usize];
        let per = match a["type"].as_str() {
            Some("SCALAR") => 1,
            Some("VEC2") => 2,
            Some("VEC3") => 3,
            Some("VEC4") => 4,
            _ => return Err("accessor type".into()),
        };
        let kind = a["componentType"].as_u64().ok_or("component type")?;
        let size = match kind {
            5121 => 1,
            5123 => 2,
            5125 | 5126 => 4,
            _ => return Err("component type".into()),
        };
        let stride = v["byteStride"].as_u64().map_or(per * size, |s| s as usize);
        let at = (v["byteOffset"].as_u64().unwrap_or(0) + a["byteOffset"].as_u64().unwrap_or(0)) as usize;
        let count = a["count"].as_u64().ok_or("count")? as usize;
        if count > 0 && at + (count - 1) * stride + per * size > bin.len() {
            return Err("accessor past the end".into());
        }
        let mut out = Vec::with_capacity(count * per);
        for k in 0..count {
            for c in 0..per {
                let q = &bin[at + k * stride + c * size..];
                out.push(match kind {
                    5121 => q[0] as f64,
                    5123 => u16::from_le_bytes([q[0], q[1]]) as f64,
                    5125 => u32::from_le_bytes([q[0], q[1], q[2], q[3]]) as f64,
                    _ => f32::from_le_bytes([q[0], q[1], q[2], q[3]]) as f64,
                });
            }
        }
        Ok(out)
    };
    let mut out = Vec::new();
    for m in j["meshes"].as_array().into_iter().flatten() {
        for p in m["primitives"].as_array().into_iter().flatten() {
            let name = p["material"].as_u64().and_then(|i| j["materials"][i as usize]["name"].as_str());
            let at = &p["attributes"];
            out.push(Prim {
                material: name.and_then(|n| n.rsplit('_').next()).and_then(|n| n.parse().ok()).unwrap_or(0),
                p: get(&at["POSITION"])?,
                n: get(&at["NORMAL"])?,
                uv: if at["TEXCOORD_0"].is_null() { None } else { Some(get(&at["TEXCOORD_0"])?) },
                idx: get(&p["indices"])?.into_iter().map(|v| v as u32).collect(),
            });
        }
    }
    Ok(out)
}

/// The meshes of the cache: `glb<level>/<path with / as __>.glb`, each read once.
pub struct Meshes {
    cache: PathBuf,
    sizes: Mutex<HashMap<String, f64>>,
}

pub const LEVELS: [&str; 4] = ["", "_lod2", "_lod3", "_lod4"];

impl Meshes {
    pub fn new(cache: &Path) -> Meshes {
        Meshes { cache: cache.to_path_buf(), sizes: Mutex::new(HashMap::new()) }
    }
    pub fn file(&self, base: &str, level: &str) -> Option<PathBuf> {
        let f = self.cache.join(format!("glb{level}")).join(format!("{}.glb", base.replace('/', "__")));
        std::fs::metadata(&f).is_ok_and(|m| m.len() > 0).then_some(f)
    }
    pub fn load(&self, path: &Path) -> R<Vec<Prim>> {
        prims(&std::fs::read(path)?).map_err(|e| format!("{}: {e}", path.display()).into())
    }
    /// The first level of `order` with something in it.
    pub fn first(&self, base: &str, order: [&str; 4]) -> R<Option<Vec<Prim>>> {
        for level in order {
            if let Some(f) = self.file(base, level) {
                let prims = self.load(&f)?;
                if !prims.is_empty() {
                    return Ok(Some(prims));
                }
            }
        }
        Ok(None)
    }
    /// How big the part is: its widest detail level says (the coarse ones drop long thin pieces).
    pub fn size(&self, base: &str) -> R<f64> {
        if let Some(&s) = self.sizes.lock().unwrap().get(base) {
            return Ok(s);
        }
        let mut most = 0.0f64;
        for level in LEVELS {
            let Some(f) = self.file(base, level) else { continue };
            let b = std::fs::read(&f)?;
            let (j, _) = gltf(&b)?;
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for m in j["meshes"].as_array().into_iter().flatten() {
                for p in m["primitives"].as_array().into_iter().flatten() {
                    let a = &j["accessors"][p["attributes"]["POSITION"].as_u64().ok_or("no positions")? as usize];
                    for c in 0..3 {
                        lo[c] = lo[c].min(a["min"][c].as_f64().ok_or("no min")?);
                        hi[c] = hi[c].max(a["max"][c].as_f64().ok_or("no max")?);
                    }
                }
            }
            if hi[0] >= lo[0] {
                most = most.max(super::super::js::hypot([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]));
            }
        }
        self.sizes.lock().unwrap().insert(base.to_string(), most);
        Ok(most)
    }
}

/// RGBA pictures.
#[derive(Clone)]
pub struct Picture {
    pub width: usize,
    pub height: usize,
    pub data: Vec<u8>,
}

/// A picture as a PNG, or as the helper wrote it: width, height (u32 little endian) and RGBA.
pub fn decode_picture(bytes: &[u8]) -> R<Picture> {
    if !bytes.starts_with(b"\x89PNG") {
        let side = |at: usize| bytes.get(at..at + 4).map_or(0, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
        let (width, height) = (side(0), side(4));
        if width.checked_mul(height).and_then(|n| n.checked_mul(4)).is_none_or(|n| n == 0 || n + 8 != bytes.len()) {
            return Err("not a picture".into());
        }
        return Ok(Picture { width, height, data: bytes[8..].to_vec() });
    }
    decode_png(bytes)
}

pub fn decode_png(bytes: &[u8]) -> R<Picture> {
    let mut d = png::Decoder::new(std::io::Cursor::new(bytes));
    d.set_transformations(png::Transformations::EXPAND);
    let mut r = d.read_info()?;
    let mut buf = vec![0; r.output_buffer_size().ok_or("picture too large")?];
    let info = r.next_frame(&mut buf)?;
    let channels = info.color_type.samples();
    // of 16 bits the high byte, as the script takes it
    let step = if info.bit_depth == png::BitDepth::Sixteen { 2 } else { 1 };
    let (width, height) = (info.width as usize, info.height as usize);
    let mut data = vec![0u8; width * height * 4];
    for (i, out) in data.chunks_exact_mut(4).enumerate() {
        let v = |k: usize| buf[(i * channels + k) * step];
        out.copy_from_slice(&match channels {
            4 => [v(0), v(1), v(2), v(3)],
            3 => [v(0), v(1), v(2), 255],
            2 => [v(0), v(0), v(0), v(1)],
            _ => [v(0), v(0), v(0), 255],
        });
    }
    Ok(Picture { width, height, data })
}

pub fn encode_png(p: &Picture) -> R<Vec<u8>> {
    let mut out = Vec::new();
    let mut e = png::Encoder::new(&mut out, p.width as u32, p.height as u32);
    e.set_color(png::ColorType::Rgba);
    e.set_depth(png::BitDepth::Eight);
    e.set_compression(png::Compression::Balanced);
    let mut w = e.write_header()?;
    w.write_image_data(&p.data)?;
    w.finish()?;
    Ok(out)
}

/// A picture at another size, each new pixel the mean of the ones it covers (colours weighted by their alpha).
pub fn resize(p: &Picture, w: usize, h: usize) -> Picture {
    use rayon::prelude::*;
    let mut out = vec![0u8; w * h * 4];
    out.par_chunks_mut(w * 4).enumerate().for_each(|(y, row)| {
        for x in 0..w {
            let (x0, y0) = (x * p.width / w, y * p.height / h);
            let (x1, y1) = ((x0 + 1).max((x + 1) * p.width / w), (y0 + 1).max((y + 1) * p.height / h));
            let (mut r, mut g, mut b, mut a) = (0.0f64, 0.0, 0.0, 0.0);
            for j in y0..y1 {
                for i in x0..x1 {
                    let k = (j * p.width + i) * 4;
                    let q = p.data[k + 3] as f64;
                    r += p.data[k] as f64 * q;
                    g += p.data[k + 1] as f64 * q;
                    b += p.data[k + 2] as f64 * q;
                    a += q;
                }
            }
            let mean = |v: f64| if a > 0.0 { byte(v / a) } else { 0 };
            row[x * 4..x * 4 + 4].copy_from_slice(&[mean(r), mean(g), mean(b), byte(a / ((x1 - x0) * (y1 - y0)) as f64)]);
        }
    });
    Picture { width: w, height: h, data: out }
}
