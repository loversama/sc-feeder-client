//! What each surface looks like: our paint over what the player's material file says, and the sheet of the pictures
//! the surfaces use, as factors on the paint (stored halved).

use super::input::{Files, Node, Xml, decode_picture, resize};
use crate::R;
use serde_json::Value;
use std::collections::HashMap;

pub const CELL: usize = 256;
pub const ACROSS: usize = 8;

pub fn lin(v: f64) -> f64 {
    if v <= 0.04045 { v / 12.92 } else { libm::pow((v + 0.055) / 1.055, 2.4) }
}
pub fn srgb(v: f64) -> f64 {
    if v <= 0.0031308 { v * 12.92 } else { 1.055 * libm::pow(v, 1.0 / 2.4) - 0.055 }
}
pub fn hex(s: &str) -> [f64; 3] {
    [1, 3, 5].map(|i| lin(s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).map_or(f64::NAN, f64::from) / 255.0))
}

fn nums(s: Option<&str>) -> [f64; 3] {
    match s.filter(|s| !s.is_empty()) {
        Some(s) => {
            let mut v = s.split(',').map(|n| n.trim().parse().unwrap_or(f64::NAN));
            std::array::from_fn(|_| v.next().unwrap_or(f64::NAN))
        }
        None => [1.0, 1.0, 1.0],
    }
}
fn number(s: Option<&str>, other: f64) -> f64 {
    s.map_or(other, |s| if s.trim().is_empty() { 0.0 } else { s.trim().parse().unwrap_or(f64::NAN) })
}

#[derive(Clone, Copy)]
pub struct Surface {
    pub colour: [f64; 3],
    pub rough: f64,
    pub metal: f64,
    pub glow: f64,
    pub glow_colour: Option<[f64; 3]>,
    pub tile: usize,
    pub scale: f64,
    pub wear: bool,
    pub glow_by_texture: bool,
    pub hidden: bool,
    pub plain: bool,
    pub stone: bool,
    pub ground: bool,
    pub windows: bool,
    pub night_only: bool,
    pub snow: f64,
}

pub fn plain(colour: [f64; 3]) -> Surface {
    Surface {
        colour, rough: 0.6, metal: 0.0, glow: 0.0, glow_colour: None, tile: 0, scale: 1.0, wear: false, glow_by_texture: false,
        hidden: false, plain: false, stone: false, ground: false, windows: false, night_only: false, snow: 0.0,
    }
}

/// A surface by its number in the kinds, or one still without.
#[derive(Clone, Copy)]
pub struct Kind {
    pub surface: Surface,
    pub id: Option<i32>,
}

struct Described {
    name: String,
    kind: Kind,
}

pub struct Surfaces<'a> {
    family: &'a Value,
    overrides: Vec<&'a Value>,
    xml: Xml,
    mtls: HashMap<String, Option<std::rc::Rc<Vec<Node>>>>,
    known: HashMap<(String, usize, String), Option<Described>>,
    tiles: HashMap<(String, bool), usize>,
    pub pictures: Vec<Vec<f32>>,
    pub kinds: Vec<Surface>,
}

fn f(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}

impl<'a> Surfaces<'a> {
    pub fn new(family: &'a Value, station: &'a Value) -> Surfaces<'a> {
        let overrides = [family, station].into_iter().flat_map(|v| v["surfaces"].as_array().into_iter().flatten()).collect();
        Surfaces { family, overrides, xml: Xml::new(), mtls: HashMap::new(), known: HashMap::new(), tiles: HashMap::new(), pictures: Vec::new(), kinds: Vec::new() }
    }

    pub fn add(&mut self, surface: Surface) -> i32 {
        self.kinds.push(surface);
        self.kinds.len() as i32 - 1
    }

    fn painted(&self, mut s: Surface) -> Surface {
        let p = &self.family["painted"];
        if let Some(v) = p["rough"].as_f64() {
            s.rough = v;
        }
        if let Some(v) = p["metal"].as_f64() {
            s.metal = v;
        }
        s
    }

    pub fn family_painted(&self, colour: [f64; 3]) -> Surface {
        let mut s = self.painted(plain(colour));
        s.wear = true;
        s
    }

    fn parse(&mut self, files: &mut Files, path: &std::path::Path) -> R<Option<Node>> {
        let text = String::from_utf8_lossy(&files.bytes(path)?).into_owned();
        Ok(self.xml.parse(&text))
    }

    fn sub_materials(&mut self, files: &mut Files, mtl: &str) -> R<Option<std::rc::Rc<Vec<Node>>>> {
        if let Some(m) = self.mtls.get(mtl) {
            return Ok(m.clone());
        }
        let root = match files.find(&format!("{mtl}.mtl")) {
            Some(path) => self.parse(files, &path)?,
            None => None,
        };
        let subs = root.map(|mut root| {
            std::rc::Rc::new(match root.kids.iter().position(|k| k.tag == "SubMaterials") {
                Some(i) => root.kids.swap_remove(i).kids,
                None => vec![root],
            })
        });
        self.mtls.insert(mtl.to_string(), subs.clone());
        Ok(subs)
    }

    fn tile(&mut self, files: &mut Files, tif: Option<&str>, grey: bool) -> R<usize> {
        let Some(tif) = tif.filter(|t| !t.is_empty()) else { return Ok(0) };
        let key = (tif.to_string(), grey);
        if let Some(&t) = self.tiles.get(&key) {
            return Ok(t);
        }
        let name = match tif.rfind('.') {
            Some(at) if tif[at + 1..].chars().all(|c| c.is_ascii_alphanumeric() || c == '_') && at + 1 < tif.len() => format!("{}.png", &tif[..at]),
            _ => tif.to_string(),
        };
        let path = files.find(&name);
        let Some(path) = path.filter(|_| self.pictures.len() < ACROSS * ACROSS - 1) else {
            self.tiles.insert(key, 0);
            return Ok(0);
        };
        let picture = resize(&decode_picture(&files.bytes(&path)?)?, CELL, CELL);
        let mut rgb = vec![0f32; CELL * CELL * 3];
        for i in 0..CELL * CELL {
            for c in 0..3 {
                rgb[i * 3 + c] = lin(picture.data[i * 4 + c] as f64 / 255.0) as f32;
            }
        }
        if grey {
            // the palette gives the colour; the picture only its light and dark
            let light = |p: &[f32]| 0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64;
            let mut sum = 0.0;
            for p in rgb.chunks_exact(3) {
                sum += light(p);
            }
            let mean = (sum / (rgb.len() / 3) as f64).max(0.02);
            for p in rgb.chunks_exact_mut(3) {
                let v = (light(p) / mean) as f32;
                p.fill(v);
            }
        }
        self.pictures.push(rgb);
        self.tiles.insert(key, self.pictures.len());
        Ok(self.pictures.len())
    }

    /// The colour and normal pictures a sub-material names, by their endings. `plain`: a normal map called `_normal` too.
    pub fn pictures_of(&mut self, files: &mut Files, mtl: &str, index: usize, plain: bool) -> R<(Option<String>, Option<String>)> {
        let subs = self.sub_materials(files, mtl)?;
        let Some(sub) = subs.as_ref().and_then(|s| s.get(index)) else { return Ok((None, None)) };
        let mut all = Vec::new();
        sub.all("Texture", &mut all);
        let named = |endings: &[&str]| {
            all.iter().filter_map(|t| t.attr("File")).find_map(|file| {
                let stem = file.rsplit_once('.').map_or(file, |f| f.0);
                endings.iter().any(|e| stem.to_ascii_lowercase().ends_with(e)).then(|| format!("{stem}.png"))
            })
        };
        Ok((named(&["_diff"]), named(&["_ddna", "_ddn"]).or_else(|| if plain { named(&["_normal"]) } else { None })))
    }

    fn describe(&mut self, files: &mut Files, mtl: &str, index: usize, pal: &str) -> R<Option<(String, Surface)>> {
        let family = self.family;
        let palette = &family["palettes"][pal];
        let first = hex(palette["1"].as_str().unwrap_or("#5a5c60"));
        let subs = self.sub_materials(files, mtl)?;
        let Some(sub) = subs.as_ref().and_then(|s| s.get(index)) else {
            return Ok(Some(("?".into(), self.painted(plain(first)))));
        };
        let name = sub.attr("Name").map_or_else(|| format!("sub{index}"), str::to_string);
        if sub.attr("Shader") == Some("NoDraw") || name.starts_with("proxy") || name.contains("decal") {
            return Ok(None);
        }
        let textures = |node: &Node| {
            let mut all = Vec::new();
            node.all("Texture", &mut all);
            all.into_iter().filter_map(|t| Some((t.attr("Map")?.to_string(), t.attr("File")?.to_string()))).collect::<HashMap<_, _>>()
        };
        let tex = textures(sub);
        let mut layers = Vec::new();
        sub.all("Layer", &mut layers);
        let l = layers.iter().rev().find(|l| l.attr("Name") == Some("Primary")).copied();
        let diffuse = nums(sub.attr("Diffuse"));
        let glow = number(sub.attr("Glow"), 0.0);
        let windows = &family["windows"];
        if !windows.is_null() && name.starts_with("window") {
            let lay = if l.and_then(|l| l.attr("Path")).is_some_and(|p| p.contains("window_b")) { "b" } else { "d" };
            let mut s = plain(hex(windows["colour"].as_str().unwrap_or("")));
            s.rough = f(&windows["rough"]);
            s.metal = f(&windows["metal"]);
            s.tile = self.tile(files, Some(&format!("textures/pu/trims/window/trim_window_{lay}_diff.tif")), false)?;
            s.windows = true;
            return Ok(Some((name, s)));
        }
        if let Some(l) = l {
            let Some(path) = l.attr("Path").and_then(|p| files.find(p)) else {
                return Ok(Some((name, self.painted(plain(first)))));
            };
            let Some(root) = self.parse(files, &path)? else { return Err(format!("no tags in {}", path.display()).into()) };
            let t = textures(&root);
            let slot1 = t.get("TexSlot1").map(String::as_str);
            let mut public = Vec::new();
            root.all("PublicParams", &mut public);
            let scale = number(l.attr("UVTiling"), 1.0) * number(public.first().and_then(|p| p.attr("LayerTiling")), 1.0);
            let tint = nums(l.attr("TintColor"));
            let slot = format!("{}", number(l.attr("PaletteTint"), 0.0));
            if name.contains("window") || (glow > 0.05 && !name.contains("tint")) {
                let w = &family["glow"]["window"];
                let mut s = plain([0.012, 0.016, 0.022]);
                s.rough = 0.12;
                s.tile = self.tile(files, slot1, false)?;
                s.scale = scale;
                s.glow = f(&w["power"]);
                s.glow_colour = Some(hex(w["colour"].as_str().unwrap_or("")));
                s.glow_by_texture = true;
                return Ok(Some((name, s)));
            }
            let tinted = |v: [f64; 3]| [v[0] * tint[0], v[1] * tint[1], v[2] * tint[2]];
            if let Some(colour) = palette[&slot].as_str() {
                let mut s = self.painted(plain(tinted(hex(colour))));
                s.tile = self.tile(files, slot1, true)?;
                s.scale = scale;
                s.wear = true;
                return Ok(Some((name, s)));
            }
            let (d, spec) = (nums(root.attr("Diffuse")), nums(root.attr("Specular")));
            if (d[0] + d[1] + d[2]) / 3.0 < 0.06 && (spec[0] + spec[1] + spec[2]) / 3.0 > 0.2 {
                let mut s = plain(tinted(spec));
                s.rough = 0.42;
                s.metal = 1.0;
                return Ok(Some((name, s)));
            }
            let mut colour = tinted(d);
            let at = self.tile(files, slot1, false)?;
            if at == 0 && (colour[0] + colour[1] + colour[2]) / 3.0 > 0.6 {
                colour = colour.map(|v| v * 0.25);
            }
            let mut s = plain(colour);
            s.rough = 0.55;
            s.tile = at;
            s.scale = scale;
            return Ok(Some((name, s)));
        }
        let slot1 = tex.get("TexSlot1").map(String::as_str);
        if name.starts_with("illumination") {
            let mut s = plain([0.02, 0.02, 0.02]);
            s.tile = self.tile(files, slot1, false)?;
            s.glow = f(&family["glow"]["illumination"]["power"]);
            s.glow_colour = Some([1.0, 1.0, 1.0]);
            s.glow_by_texture = true;
            return Ok(Some((name, s)));
        }
        if (name == "trim_b" || name == "pipe_a") && slot1.is_none_or(|t| t.is_empty() || t.ends_with("white.dds")) {
            return Ok(None);
        }
        // an Organic material's first picture is the mask that mixes its layers, not a colour
        let at = if sub.attr("Shader") == Some("Organic") { 0 } else { self.tile(files, slot1, false)? };
        let mut s = plain(diffuse.map(|v| v * if at > 0 { 0.5 } else { 0.2 }));
        s.rough = 0.55;
        s.tile = at;
        Ok(Some((name, s)))
    }

    /// The surface of one sub-material on one mesh, with the paint file's exception on top. What no exception changes
    /// is one kind wherever it is used; each excepted use is a kind of its own, as in the script.
    pub fn of(&mut self, files: &mut Files, base: &str, mtl: &str, index: usize, pal: &str) -> R<Option<(Surface, i32)>> {
        let key = (mtl.to_string(), index, pal.to_string());
        if !self.known.contains_key(&key) {
            let s = self.describe(files, mtl, index, pal)?.map(|(name, surface)| Described { name, kind: Kind { surface, id: None } });
            self.known.insert(key.clone(), s);
        }
        let name = self.known[&key].as_ref().map(|d| d.name.clone());
        let own = self.overrides.iter().copied().find(|o| {
            (o["mesh"] == "*" || o["mesh"].as_str().is_some_and(|m| base.contains(m)))
                && (o["material"] == "*" || o["material"].as_str().is_some_and(|m| mtl.ends_with(m)))
                && match &o["sub"] {
                    Value::Null => true,
                    Value::Number(n) => n.as_u64() == Some(index as u64),
                    Value::String(s) => name.as_deref() == Some(s),
                    _ => false,
                }
        });
        let Some(d) = self.known[&key].as_ref() else { return Ok(None) };
        let Some(own) = own else {
            let mut kind = d.kind;
            if kind.id.is_none() && !kind.surface.hidden {
                kind.id = Some(self.add(kind.surface));
                self.known.get_mut(&key).unwrap().as_mut().unwrap().kind = kind;
            }
            return Ok(kind.id.map(|id| (kind.surface, id)));
        };
        let mut s = d.kind.surface;
        let on = |v: &Value| v.as_bool().unwrap_or(false) || v.as_f64().is_some_and(|v| v != 0.0);
        if let Some(c) = own["colour"].as_str() {
            s.colour = hex(c);
        }
        if let Some(v) = own["rough"].as_f64() {
            s.rough = v;
        }
        if let Some(v) = own["metal"].as_f64() {
            s.metal = v;
        }
        if let Some(v) = own["glow"].as_f64() {
            s.glow = v;
        }
        if on(&own["hidden"]) {
            s.hidden = true;
        }
        if on(&own["plain"]) {
            (s.plain, s.tile, s.glow_by_texture) = (true, 0, false);
        }
        if let Some(t) = own["texture"].as_str().filter(|t| !t.is_empty()) {
            s.tile = self.tile(files, Some(t), false)?;
            s.scale = own["scale"].as_f64().unwrap_or(s.scale);
        }
        if on(&own["ground"]) {
            s.ground = true;
        }
        if on(&own["stone"]) {
            (s.stone, s.wear, s.tile) = (true, false, 0);
        }
        if let Some(v) = own["snow"].as_f64() {
            s.snow = v;
        }
        if let Some(v) = own["night"].as_f64() {
            s.glow = v;
            s.glow_colour = Some(hex(own["light"].as_str().unwrap_or("#ffd9a8")));
            s.glow_by_texture = false;
            s.night_only = true;
        }
        if s.hidden {
            return Ok(None);
        }
        let id = self.add(s);
        Ok(Some((s, id)))
    }
}
