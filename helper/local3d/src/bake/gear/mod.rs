//! Bakes the helper's GLBs into the small files the figure uses: what `bake/gear.mjs` does, without the files in
//! between once the jobs hand their pieces over.
//!
//! The undersuit of a body comes first: it gives the body, the head and the skeleton the other worn pieces are
//! measured against. The file: u32 header length, JSON header, meshopt buffers (see the script).

mod glb;
mod head;
mod shape;

pub use shape::Source as Picture;

use crate::R;
use glb::{Doc, Mat, Trs, moved, mul, turned, worlds};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use shape::{Collected, Group, Packed, Pictures, Shared, Skeleton, Thin, fixed, heaviest, list, pack, regex};
use std::path::{Path, PathBuf};

/// The undersuit every body is measured with (`bake/kinds.mjs`).
const BASE: &str = "cds_undersuit_01_02_02";

pub struct Piece<'a> {
    pub class: &'a str,
    /// `worn` or `rigid`.
    pub how: &'a str,
    /// `m`, `f` or `s` (carried).
    pub body: &'a str,
    /// What the pictures that decide the shape hold, as far as the caller knows it.
    pub masks: &'a str,
}

/// The slot of a class name, from the words the game itself uses in it (`bake/kinds.mjs`).
fn slot_of(class: &str) -> &'static str {
    if class.contains("_helmet_") {
        "helmet"
    } else if class.contains("_backpack_") {
        "backpack"
    } else if class.contains("_core_") {
        "core"
    } else if class.contains("_arms_") {
        "arms"
    } else if class.contains("_legs_") {
        "legs"
    } else if regex!("undersuit|flightsuit").is_match(class) {
        "undersuit"
    } else if class.contains("pistol") {
        "sidearm"
    } else if regex!("multitool|tractor|medgun|healing").is_match(class) {
        "gadget"
    } else if regex!("rifle|smg|lmg|shotgun|sniper").is_match(class) {
        "gun"
    } else {
        "other"
    }
}

/// How far a piece's surface may move when it is thinned, in millimetres.
fn detail() -> f64 {
    // while the value is being measured only
    std::env::var("VOIDLOG_GEAR_MM").ok().and_then(|v| v.parse().ok()).unwrap_or(0.6)
}

/// The textures a head is coloured from: skin, brows, cropped hair, eyes (`bake/head.mjs`).
pub fn head_textures(body: &str) -> [&'static str; 4] {
    const HAIR: &str = "Objects/Characters/Human/heads/shared/hair_v2/sc/female/textures/f_hair_03_scalp.tif";
    const EYES: &str = "Objects/Characters/Human/heads/shared/eyes/textures/human_eye_brown_diff.tif";
    if body == "f" {
        ["Objects/Characters/Human/heads/female/npc/female01/textures/female01_t2_head_diff.tif",
            "objects/characters/human/heads/shared/brows/male/npc/m_brows_001/textures/brows_001_opac.tif", HAIR, EYES]
    } else {
        ["Objects/Characters/Human/heads/male/npc/male02/textures/male02_t2_head_diff.tif",
            "objects/characters/human/heads/shared/brows/male/npc/m_brows_002/textures/brows_002_opac.tif", HAIR, EYES]
    }
}

/// Writes a file of the output folder, named part by part.
pub type Write<'w> = dyn Fn(&[&str], &[u8]) -> R<()> + 'w;

struct Looked {
    shared: Shared,
    key: String,
    hit: Option<Value>,
}

/// The meshes that belong to the piece itself: what is worn comes exported on a body, with a head and hair.
fn shown_nodes(d: &Doc, piece: &Piece, slot: &str) -> Vec<usize> {
    let mut nodes: Vec<usize> = (0..d.nodes.len()).filter(|&i| d.nodes[i].mesh.is_some()).collect();
    if piece.how == "worn" {
        let base = format!("{}_cds_undersuit_armor_01", piece.body);
        nodes.retain(|&i| !regex!("^[mf]_body$|_head$|_eyes$|_teeth$|eyedetails$|brows|lashes|facial_hair|scalp|snoopy|_hair").is_match(&d.nodes[i].name));
        if slot != "undersuit" {
            nodes.retain(|&i| d.nodes[i].name != base);
        }
    }
    nodes
}

/// What earlier pieces left in the folder, carried from piece to piece.
pub struct Baker<'w> {
    write: &'w Write<'w>,
    work: PathBuf,
    pub manifest: Value,
    state: Value,
    skeletons: Value,
}

fn read_json(file: &Path, otherwise: Value) -> Value {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(otherwise)
}

fn object(v: &mut Value) -> &mut Map<String, Value> {
    if !v.is_object() {
        *v = json!({});
    }
    v.as_object_mut().expect("just made")
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default()
}

/// Names and values in the order first seen, a later value of the same name in its place.
fn put_named(list: &mut Vec<(String, String)>, name: &str, value: String) {
    match list.iter_mut().find(|x| x.0 == name) {
        Some(x) => x.1 = value,
        None => list.push((name.to_string(), value)),
    }
}

fn braced(entries: &[(String, String)]) -> String {
    format!("{{{}}}", entries.iter().map(|(n, v)| format!("{}:{v}", json!(n))).collect::<Vec<_>>().join(","))
}

fn five(m: &Mat) -> String {
    list(&m.map(|x| fixed(x, 5)))
}

/// The first frame of each pose the helper exported for `body`: every joint's move, turn and stretch.
fn poses_of(exported: &[(String, Vec<u8>)]) -> R<std::collections::HashMap<String, std::collections::HashMap<String, Trs>>> {
    let mut out = std::collections::HashMap::new();
    for (name, data) in exported {
        let doc = Doc::read(data)?;
        let mut joints = std::collections::HashMap::new();
        for (node, path, value) in &doc.first_keys {
            let n = &doc.nodes[*node];
            let joint: &mut Trs = joints.entry(n.name.clone()).or_insert(n.local);
            match path {
                b't' => joint.t.copy_from_slice(value),
                b'r' => joint.r.copy_from_slice(value),
                _ => joint.s.copy_from_slice(value),
            }
        }
        out.insert(name.clone(), joints);
    }
    Ok(out)
}

/// The bare head: a plain smooth shape cut from the head's outline, never the face.
fn plain_head(d: &Doc, world: &[Mat], node: usize) -> R<Collected> {
    let c = shape::collect(d, world, &[node], "helmet", &Skeleton { names: None }, &mut Pictures::new(Vec::new()))?;
    let at_rest = &c.groups.iter().find(|g| g.0 == "solid").ok_or("no head shape")?.1.pos;
    let points: Vec<[f64; 3]> = at_rest.chunks_exact(3).map(|p| [p[0], p[1], p[2]]).collect();
    const N: usize = 30;
    const S: usize = 32;
    let z1 = points.iter().map(|p| p[2]).fold(f64::NEG_INFINITY, f64::max);
    let z0 = z1 - 0.36;
    let mut rings: Vec<[f64; 4]> = (0..=N).map(|k| {
        let z = z0 + (z1 - z0) * (1.0 - (1.0 - k as f64 / N as f64).powf(1.6));
        let near: Vec<&[f64; 3]> = points.iter().filter(|p| (p[2] - z).abs() < 0.012).collect();
        let sorted = |mut v: Vec<f64>| {
            v.sort_by(f64::total_cmp);
            v
        };
        let xs = sorted(near.iter().map(|p| p[0].abs()).collect());
        let ys = sorted(near.iter().map(|p| p[1]).collect());
        let at = |a: &[f64], f: f64| if a.is_empty() { 0.0 } else { a[((a.len() - 1) as f64 * f).floor() as usize] };
        [z, at(&xs, 0.96), at(&ys, 0.015), at(&ys, 0.985)]
    }).collect();
    for _ in 0..7 {
        rings = (0..=N).map(|i| {
            let r = rings[i];
            if i == 0 || i == N {
                return r;
            }
            let smooth = |k: usize| (rings[i - 1][k] + 2.0 * r[k] + rings[i + 1][k]) / 4.0;
            [r[0], smooth(1), smooth(2), smooth(3)]
        }).collect();
    }
    rings[N][1] *= 0.02;
    let middle = (rings[N - 1][2] + rings[N - 1][3]) / 2.0;
    (rings[N][2], rings[N][3]) = (middle, middle);
    let mut g = Group::default();
    let mut triangles = Vec::new();
    for k in 0..=N {
        for s in 0..S {
            let a = s as f64 / S as f64 * 2.0 * std::f64::consts::PI;
            let (cos, sin) = (crate::bake::js::cos(a), crate::bake::js::sin(a));
            let [z, rx, y0, y1] = rings[k];
            let [zb, rb, ..] = rings[k.saturating_sub(1)];
            let [zt, rt, ..] = rings[(k + 1).min(N)];
            let ry = (y1 - y0) / 2.0;
            let slope = -(rt - rb) / (zt - zb).max(1e-4);
            let n = [cos, sin, slope];
            let l = crate::bake::js::hypot(n);
            g.pos.extend([cos * rx, (y0 + y1) / 2.0 + sin * ry, z]);
            g.nor.extend(n.map(|x| x / l));
            g.paint.push(0);
            g.zone.push(1);
            g.ao.push(1.0);
            let w = ((z - z0 - 0.05) / 0.1).max(0.0).min(1.0);
            g.bone.push(Some(heaviest(vec![(0, 1.0 - w), (1, w)], 3)));
            if k < N {
                let (i, j) = ((k * S + s) as u32, (k * S + (s + 1) % S) as u32);
                let up = S as u32;
                triangles.extend([[i, j, i + up], [j, j + up, i + up]]);
            }
        }
    }
    let cut = rings.iter().position(|r| r[0] > z0 + 0.13).map_or(-1, |c| c as i64) * S as i64;
    let (mut neck, mut upper) = (Group::default(), Group::default());
    (neck.pos, neck.nor, neck.paint, neck.zone, neck.ao, neck.bone) = (g.pos.clone(), g.nor.clone(), g.paint.clone(), g.zone.clone(), g.ao.clone(), g.bone.clone());
    (upper.pos, upper.nor, upper.paint, upper.zone, upper.ao, upper.bone) = (g.pos, g.nor, g.paint, g.zone, g.ao, g.bone);
    for t in triangles {
        let lowest = *t.iter().min().expect("three") as i64;
        if lowest < cut { &mut neck } else { &mut upper }.idx.extend(t);
    }
    Ok(Collected { groups: vec![("solid", upper), ("neck", neck)], paint: vec!["6b6674".into()], keys: Vec::new(), bones: vec!["Neck".into(), "Head".into()] })
}

impl<'w> Baker<'w> {
    pub fn open(work: &Path, write: &'w Write<'w>) -> R<Self> {
        Ok(Baker {
            write,
            work: work.to_path_buf(),
            manifest: read_json(&work.join("models").join("manifest.json"), json!({ "items": {}, "bodies": {} })),
            state: read_json(&work.join("deps.json"), json!({})),
            skeletons: read_json(&work.join("skeleton.json"), json!({})),
        })
    }

    /// Writes a file of the models' folder under its own sum, and says what the list says of it.
    fn put(&self, name: &str, p: &Packed) -> R<Value> {
        let sha: String = Sha256::digest(&p.data).iter().map(|b| format!("{b:02x}")).collect();
        let file = format!("{name}.{}.bin", &sha[..12]);
        (self.write)(&["models", &file], &p.data)?;
        Ok(json!({ "file": file, "bytes": p.data.len(), "sha256": sha, "triangles": p.triangles }))
    }

    /// Takes the body's skeleton and poses from the undersuit, and writes its bare and its real head.
    fn body(&mut self, d: &Doc, world: &[Mat], body: &str, pictures: &mut Pictures, exported: &[(String, Vec<u8>)]) -> R<()> {
        let clips = poses_of(exported)?;
        let mut joints = Vec::new();
        let mut seen = vec![false; d.nodes.len()];
        for n in d.nodes.iter().filter(|n| n.mesh.is_some()) {
            for &j in n.skin.map_or(&[][..], |s| &d.skins[s].joints) {
                if !std::mem::replace(&mut seen[j], true) && !regex!("IK|sIk|Target|Cam$|pcap|Plane|attach|_override|WeaponBone|ItemPort|_loc$|^LookIK|GroundAl|Aim").is_match(&d.nodes[j].name) {
                    joints.push(j);
                }
            }
        }
        let names: Vec<String> = joints.iter().map(|&j| d.nodes[j].name.clone()).collect();
        object(&mut self.skeletons).insert(body.to_string(), json!(names));
        (self.write)(&["skeleton.json"], &serde_json::to_vec(&self.skeletons)?)?;
        // arms a little out from the sides, elbows a little bent
        let stand: [(&str, Mat); 4] = [("LeftArm", turned(false, -34.0)), ("RightArm", turned(false, 34.0)), ("LeftForeArm", turned(true, -12.0)), ("RightForeArm", turned(true, -12.0))];
        let turn = |name: &str| stand.iter().find(|x| x.0 == name).map(|x| x.1);
        let mut poses = Vec::new();
        for (key, clip) in [("stand", None), ("rifle", Some("stockedneutral")), ("pistol", Some("pistolneutral"))] {
            let posed = match clip {
                None => worlds(d, None, Some(&turn)),
                Some(clip) => {
                    let joints = clips.get(clip).ok_or("a pose is missing")?;
                    worlds(d, Some(&|name: &str| joints.get(name).copied()), None)
                }
            };
            let (mut bones, mut ports) = (Vec::new(), Vec::new());
            for &n in &joints {
                let a = &world[n];
                let inverse = [a[0], a[4], a[8], 0.0, a[1], a[5], a[9], 0.0, a[2], a[6], a[10], 0.0, 0.0, 0.0, 0.0, 1.0];
                let m = mul(&posed[n], &mul(&inverse, &moved(-a[12], -a[13], -a[14])));
                put_named(&mut bones, &d.nodes[n].name, list(&[0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map(|i| fixed(m[i], 4))));
            }
            for (i, n) in d.nodes.iter().enumerate() {
                if regex!("attach|WeaponBone").is_match(&n.name) {
                    put_named(&mut ports, &n.name, five(&posed[i]));
                }
            }
            poses.push(format!("\"{key}\":{{\"bones\":{},\"ports\":{}}}", braced(&bones), braced(&ports)));
        }
        let poses = format!("{{{}}}", poses.join(","));

        let head_node = d.nodes.iter().position(|n| n.mesh.is_some() && n.name.ends_with("_head")).ok_or("no head")?;
        let plain = plain_head(d, world, head_node)?;
        let p = pack(&plain, Thin::Triangles(1800), &format!(",\"poses\":{poses}"), &mut Shared::default());
        let mut record = self.put(&format!("body_{body}"), &p)?;
        record["paint"] = json!(p.paint);
        object(&mut object(&mut self.manifest).entry("bodies").or_insert(json!({}))).insert(body.to_string(), record);
        // without the real head the plain one stays
        let skeleton = Skeleton { names: Some(&names) };
        match head::real_head(d, body, &skeleton, pictures, &poses).and_then(|p| self.put(&format!("body_{body}"), &p)) {
            Ok(record) => {
                object(object(&mut self.manifest).entry("heads").or_insert(json!({}))).insert(body.to_string(), record);
            }
            Err(e) => println!("HEADFAIL\t{body}\t{e}"),
        }
        Ok(())
    }

    /// What is already known of a piece: the colour places of its class, the name of its shape, and the model if
    /// that shape is built.
    fn look_up(&self, piece: &Piece, d: &Doc, world: &[Mat], nodes: &[usize], slot: &str) -> Looked {
        let keys_name = format!("#keys {}", piece.class);
        let had = self.manifest["items"][piece.class]["paint"].clone();
        let known = &self.state[keys_name.as_str()];
        let shared = if known.is_array() && had.is_array() { Shared { keys: strings(known), paint: strings(&had) } } else { Shared::default() };
        let prefix = if piece.how == "worn" { "#geo " } else { "#geo2 " };
        let shape = shape::geometry_key(d, world, nodes, slot, piece.body, piece.how, &shared.keys);
        let key = format!("{prefix}{shape}{}", piece.masks);
        let hit = self.state.get(&key).cloned().filter(|h| h["rec"]["file"].as_str().is_some_and(|f| self.work.join("models").join(f).exists()));
        Looked { shared, key, hit }
    }

    /// Whether `bake` will find this piece's shape built already, and so need none of its pictures.
    pub fn shape_known(&self, piece: &Piece, data: &[u8]) -> R<bool> {
        let d = Doc::read(data)?;
        let slot = slot_of(piece.class);
        let world = worlds(&d, None, None);
        let nodes = shown_nodes(&d, piece, slot);
        Ok(!nodes.is_empty() && self.look_up(piece, &d, &world, &nodes, slot).hit.is_some())
    }

    /// One piece from its GLB. `textures`: its pictures by the game's path; `poses`: the GLBs of the poses, for the
    /// undersuit. Says what it made.
    pub fn bake(&mut self, piece: &Piece, data: &[u8], textures: Vec<(String, shape::Source)>, poses: &[(String, Vec<u8>)]) -> R<String> {
        let start = std::time::Instant::now();
        let mut pictures = Pictures::new(textures);
        let d = Doc::read(data)?;
        let slot = slot_of(piece.class);
        let worn = piece.how == "worn";
        let world = worlds(&d, None, None);
        let nodes = shown_nodes(&d, piece, slot);
        if piece.class == BASE {
            self.body(&d, &world, piece.body, &mut pictures, poses)?;
        }
        if nodes.is_empty() {
            return Err(crate::jobs::NOTHING_TO_DRAW.into());
        }
        let mut head = String::new();
        if !worn {
            let mut places = Vec::new();
            for (i, n) in d.nodes.iter().enumerate() {
                if regex!("(?i)attach|grip_").is_match(&n.name) && !places.iter().any(|x: &(String, String)| x.0 == n.name) {
                    places.push((n.name.clone(), five(&world[i])));
                }
            }
            head = format!(",\"loc\":{}", braced(&places));
        }

        // recolours of one mesh: same shape in, same file out. Only the colours are worked out again
        let Looked { mut shared, key, hit } = self.look_up(piece, &d, &world, &nodes, slot);
        let (record, paint, made) = if let Some(hit) = hit {
            let now = shape::colours_by_key(&d);
            for (i, k) in strings(&hit["keys"]).into_iter().enumerate() {
                if shared.keys.len() <= i {
                    shared.keys.resize(i + 1, String::new());
                    shared.paint.resize((i + 1).max(shared.paint.len()), String::new());
                }
                if let Some(colour) = now.get(&k) {
                    shared.paint[i] = colour.clone();
                }
                shared.keys[i] = k;
            }
            (hit["rec"].clone(), shared.paint.clone(), "same shape".to_string())
        } else {
            let skeletons = self.skeletons[piece.body].is_array().then(|| strings(&self.skeletons[piece.body]));
            let mut c = shape::collect(&d, &world, &nodes, slot, &Skeleton { names: skeletons.as_deref() }, &mut pictures)?;
            let loose = if worn { 0 } else { shape::drop_loose(&mut c.groups) };
            let p = pack(&c, Thin::Within(detail() / 1000.0), &head, &mut shared);
            // meshes there, and not one triangle in them (Yormandi_Weapon): no model, and the app says so
            if p.triangles == 0 {
                return Err(crate::jobs::NOTHING_TO_DRAW.into());
            }
            let low = d.nodes[nodes[0]].name.to_lowercase();
            let mut name = regex!("[^a-z0-9_-]").replace_all(&low, "_").into_owned();
            if name == "root" {
                name = slot.to_string();
            }
            name.truncate(80);
            let record = self.put(if name.is_empty() { "mesh" } else { &name }, &p)?;
            object(&mut self.state).insert(key, json!({ "rec": record, "keys": shared.keys }));
            let mut made = format!("{} tris, {} B", p.triangles, p.data.len());
            if loose > 0 {
                made += &format!(", loose triangles out: {loose}");
            }
            (record, p.paint, made)
        };

        let item = object(object(&mut self.manifest).entry("items").or_insert(json!({}))).entry(piece.class).or_insert_with(|| json!({ "slot": slot, "files": {} }));
        object(object(item).entry("files").or_insert(json!({}))).insert(piece.body.to_string(), record);
        item["slot"] = json!(slot);
        item["paint"] = json!(paint);
        object(&mut self.state).insert(format!("#keys {}", piece.class), json!(shared.keys));
        let mut taken = strings(&self.state[piece.class]);
        for m in &d.materials {
            let semantic = &m.extras["semantic"];
            let own = semantic["source_material_path"].as_str();
            let slots = semantic["texture_slots"].as_array().into_iter().flatten().filter(|t| t["is_virtual"].as_bool() != Some(true)).filter_map(|t| t["path"].as_str());
            for path in own.into_iter().chain(slots).filter(|p| !p.is_empty()) {
                if !taken.iter().any(|x| x == path) {
                    taken.push(path.to_string());
                }
            }
        }
        object(&mut self.state).insert(piece.class.to_string(), json!(taken));
        (self.write)(&["models", "manifest.json"], &serde_json::to_vec(&self.manifest)?)?;
        (self.write)(&["deps.json"], &serde_json::to_vec(&self.state)?)?;
        Ok(format!("{made}, {} ms", start.elapsed().as_millis()))
    }
}
