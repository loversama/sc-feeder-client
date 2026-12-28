//! The job kinds. Archive paths and class names in a job list are not trusted: output names are checked.

use starbreaker_3d::character::{Gender, Wearer, clips::CharacterAnimation, default_wearer_chf, wear::dress_entries, loadout::LoadoutEntry};
use starbreaker_datacore::{Database, loadout::{EntityIndex, resolve_loadout_indexed}};
use starbreaker_p4k::{MappedP4k, P4kEntry};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicUsize, Ordering};
use serde_json::json;
use std::time::Instant;
use rayon::prelude::*;

use crate::{R, say};
use crate::bake::gear::{Baker, Picture, Piece};
use crate::guard::Out;

/// What a worn piece is put on over.
pub(crate) const BASE: &str = "cds_undersuit_01_02_02";

pub struct Ctx<'a> {
    archive: &'a MappedP4k,
    db: Option<&'a Database<'a>>,
    out: &'a Out,
    /// A list is one run: each texture is made once. Jobs sent one at a time are cleared away after each, so each
    /// job makes (and reports) its own.
    one_by_one: bool,
    textures: Mutex<Textures>,
    next_texture: AtomicUsize,
    /// The default character of each body, read once.
    wearers: Mutex<Wearers>,
    reads: Mutex<Journal>,
    /// Held while a piece is put on the lists; counts them, so that a later answer is known from an earlier one.
    baking: Mutex<u64>,
}

#[derive(Default)]
struct Wearers {
    made: Vec<(Gender, Arc<Wearer>, BTreeSet<String>)>,
}

/// Who has read what. The archive keeps one list for the whole program: whoever takes it hands it on to everyone who
/// waits for it. With several jobs at once each is given the others' reads too: more than it needs, never less.
#[derive(Default)]
struct Journal {
    /// For the next "reads".
    since: BTreeSet<String>,
    /// For the jobs at work that answer with what they read.
    open: BTreeMap<u64, BTreeSet<String>>,
    next: u64,
}

impl Journal {
    fn note(&mut self, names: &BTreeSet<String>) {
        self.since.extend(names.iter().cloned());
        for list in self.open.values_mut() {
            list.extend(names.iter().cloned());
        }
    }

    fn open(&mut self) -> u64 {
        self.next += 1;
        self.open.insert(self.next, BTreeSet::new());
        self.next
    }

    fn close(&mut self, job: u64) -> BTreeSet<String> {
        self.open.remove(&job).unwrap_or_default()
    }
}

/// The textures asked for and made, by one job or by the whole list.
#[derive(Default)]
struct Textures {
    asked: BTreeSet<String>,
    made: BTreeMap<String, usize>,
}

pub struct Worker<'a, 'c> {
    ctx: &'c Ctx<'a>,
    records: Option<EntityIndex<'c>>,
    own: Textures,
}

/// What one job took and made.
#[derive(Default)]
pub struct Done {
    pub read_ms: u64,
    pub packed: u64,
    pub raw: u64,
    pub written: u64,
    /// What a job answers with, beside what it writes.
    pub data: Option<serde_json::Value>,
}

/// What the archive's index says about an entry's content. An entry without a checksum is told apart by its date too.
fn sum(e: &P4kEntry) -> String {
    let date = if e.crc32 == 0 { e.last_modified } else { 0 };
    format!("{:08x}:{}:{}:{date}", e.crc32, e.uncompressed_size, e.compressed_size)
}

impl<'a> Ctx<'a> {
    pub fn new(archive: &'a MappedP4k, db: Option<&'a Database<'a>>, out: &'a Out, one_by_one: bool) -> Self {
        Ctx { archive, db, out, one_by_one, textures: Mutex::new(Textures::default()), next_texture: AtomicUsize::new(0), wearers: Mutex::new(Wearers::default()), reads: Mutex::new(Journal::default()), baking: Mutex::new(0) }
    }

    pub fn worker<'c>(&'c self) -> Worker<'a, 'c> {
        Worker { ctx: self, records: None, own: Textures::default() }
    }

    /// Writes the list of textures made.
    pub fn finish(&self) -> R<()> {
        let textures = self.textures.lock().unwrap();
        if !textures.made.is_empty() {
            self.out.write(&["tex", "index.json"], &serde_json::to_vec(&textures.made)?)?;
        }
        Ok(())
    }

    /// The default character of `body`. What it was read from counts for every piece worn on it.
    fn wearer(&self, body: Gender, db: &Database) -> R<Arc<Wearer>> {
        let mut all = self.wearers.lock().unwrap();
        if let Some(i) = all.made.iter().position(|(g, ..)| *g == body) {
            let (_, wearer, reads) = &all.made[i];
            self.reads.lock().unwrap().note(reads);
            return Ok(wearer.clone());
        }
        self.drain();
        let chf = default_wearer_chf(self.archive, body)?;
        let wearer = Arc::new(Wearer::load(&chf, self.archive, db)?);
        let reads = self.drain();
        // (textures and clips are no part of the character; any read meanwhile were other jobs')
        let part = |n: &String| {
            let n = n.to_ascii_lowercase();
            !n.contains(".dds") && !n.ends_with(".caf") && !n.ends_with(".dba")
        };
        all.made.push((body, wearer.clone(), reads.into_iter().filter(part).collect()));
        Ok(wearer)
    }

    fn worn_glb(&self, class: &str, body: &str, undersuit: bool) -> R<Vec<u8>> {
        let db = self.db.ok_or("no database")?;
        let wearer = self.wearer(gender(body)?, db)?;
        let mut worn = vec![class.to_string()];
        if !undersuit {
            worn.insert(0, BASE.into());
        }
        let mut dressed = dress_entries(db, wearer.chf(), &[], &worn)?;
        // another undersuit finds no free port on the base one: it is worn in its place
        if !dressed.unplaced.is_empty() && !undersuit {
            let alone = dress_entries(db, wearer.chf(), &[], &[class.to_string()])?;
            if alone.unplaced.is_empty() {
                dressed = alone;
            }
        }
        // the superheavy arms and legs are of a type no port of the body takes (the game hangs them on a suit that is no
        // item of its own): they are skinned like any armour, so they go straight on the body
        if !undersuit && dressed.unplaced == [format!("{class}: no free port accepts AttachedPart")] {
            dressed = dress_entries(db, wearer.chf(), &[], &[BASE.to_string()])?;
            dressed.entries[0].children.push(LoadoutEntry { port: "AttachedPart".into(), item: class.into(), children: Vec::new() });
        }
        if !dressed.unplaced.is_empty() {
            return Err(format!("not worn: {:?}", dressed.unplaced.iter().map(|x| x.to_string()).collect::<Vec<_>>()).into());
        }
        Ok(wearer.glb(self.archive, db, &CharacterAnimation::default(), &dressed.entries)?)
    }

    fn pose_glb(&self, body: &str, source: &str, clip: &str, done: &mut Done) -> R<Vec<u8>> {
        let db = self.db.ok_or("no database")?;
        let e = self.entry(source)?;
        let data = self.read(e, done)?;
        let clip = starbreaker_3d::character::clips::load_body_clip(&data, &e.name, (!clip.is_empty()).then_some(clip))?;
        let wearer = self.wearer(gender(body)?, db)?;
        let dressed = dress_entries(db, wearer.chf(), &[], &[BASE.to_string()])?;
        Ok(wearer.glb(self.archive, db, &CharacterAnimation { face: None, body: Some(&clip) }, &dressed.entries)?)
    }

    /// A texture as width, height (u32 little endian) and RGBA, at most `widest` wide.
    fn picture(&self, path: &str, widest: u32, done: &mut Done) -> R<Vec<u8>> {
        let mut base = data_path(path);
        if let Some(i) = base.rfind('.') {
            base.truncate(i);
        }
        base.push_str(".dds");
        let data = self.read(self.entry(&base)?, done)?;
        let dds = starbreaker_dds::DdsFile::from_split(&data, &Siblings { ctx: self, base })?;
        let mut mip = 0;
        while mip + 1 < dds.mip_count() && dds.dimensions(mip).0.max(dds.dimensions(mip).1) > widest {
            mip += 1;
        }
        let (width, height) = dds.dimensions(mip);
        let pixels = dds.decode_rgba(mip)?;
        let mut file = Vec::with_capacity(8 + pixels.len());
        file.extend(width.to_le_bytes());
        file.extend(height.to_le_bytes());
        file.extend(pixels);
        Ok(file)
    }

    /// What was read from the archive since this was last asked.
    fn take_reads(&self) -> BTreeSet<String> {
        self.drain();
        std::mem::take(&mut self.reads.lock().unwrap().since)
    }

    /// Takes the archive's list and hands it on; taken under the journal's lock, so that a job that opens its own
    /// list meanwhile misses nothing.
    fn drain(&self) -> BTreeSet<String> {
        let mut journal = self.reads.lock().unwrap();
        let reads = self.archive.take_reads();
        journal.note(&reads);
        reads
    }

    /// Names with the sums of their entries; one that is no entry is left out.
    fn with_sums(&self, names: BTreeSet<String>) -> Vec<serde_json::Value> {
        names.into_iter().filter_map(|name| self.archive.entry(&name).map(|e| json!([name, sum(e)]))).collect()
    }

    fn entry(&self, path: &str) -> R<&'a P4kEntry> {
        self.archive.entry_case_insensitive(&data_path(path)).ok_or_else(|| format!("not in the archive: {path}").into())
    }

    fn read(&self, entry: &P4kEntry, done: &mut Done) -> R<Vec<u8>> {
        let t = Instant::now();
        let data = self.archive.read(entry)?;
        done.read_ms += t.elapsed().as_millis() as u64;
        done.packed += entry.compressed_size;
        done.raw += data.len() as u64;
        Ok(data)
    }

    /// Writes under `top/` with the entry's own folders.
    fn write_as_entry(&self, top: &str, name: &str, suffix: &str, data: &[u8], done: &mut Done) -> R<()> {
        let file = format!("{name}{suffix}");
        let mut parts: Vec<&str> = vec![top];
        parts.extend(file.split('\\'));
        self.out.write(&parts, data)?;
        done.written += data.len() as u64;
        Ok(())
    }
}

/// Archive paths use backslashes and start with Data.
fn data_path(path: &str) -> String {
    let p = path.replace('/', "\\");
    if p.to_ascii_lowercase().starts_with("data\\") { p } else { format!("Data\\{p}") }
}

pub(crate) fn gender(body: &str) -> R<Gender> {
    match body {
        "m" => Ok(Gender::Male),
        "f" => Ok(Gender::Female),
        _ => Err(format!("body must be m or f, not {body}").into()),
    }
}

/// The lamps a station has: every light that shines on in its resting state. An ambient one only fills a room.
fn lamps_of(lights: Vec<starbreaker_3d::PlacedLight>) -> Vec<serde_json::Value> {
    lights
        .into_iter()
        .filter(|l| l.default_state && l.intensity_raw > 0.02 && l.light_type.as_deref() != Some("Ambient"))
        .filter_map(|l| Some(json!([l.container, l.position, l.colour?])))
        .collect()
}

/// A container is named by its file name alone.
fn plain_file(name: &str) -> R<&str> {
    plain(name.strip_suffix(".socpak").ok_or("not a container")?)?;
    Ok(name)
}

/// Item classes and clip names become file names.
fn plain(name: &str) -> R<&str> {
    if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        Ok(name)
    } else {
        Err(format!("not a name: {name}").into())
    }
}

impl<'a: 'c, 'c> Worker<'a, 'c> {
    /// The textures the last job made (one-by-one only), and forgets what it asked for.
    pub fn take_textures(&mut self) -> BTreeMap<String, usize> {
        std::mem::take(&mut self.own).made
    }

    pub fn run(&mut self, job: &[&str]) -> R<Done> {
        let field = |i: usize| job.get(i).copied().ok_or_else(|| format!("job {} needs more fields", job[0]));
        let ctx = self.ctx;
        let mut done = Done::default();
        match job[0] {
            "entry" => {
                let e = ctx.entry(field(1)?)?;
                let data = ctx.read(e, &mut done)?;
                ctx.write_as_entry("entry", &e.name, "", &data, &mut done)?;
            }
            "mesh" => {
                // the vertex data is in the entry ending in "m" (.cgfm), the header in the one without
                let listed = ctx.entry(field(1)?)?;
                let name = listed.name.as_str();
                let (vertices, header) = match name.strip_suffix(['m', 'M']) {
                    Some(short) => (listed, ctx.entry(short).ok()),
                    None => match ctx.entry(&format!("{name}m")) {
                        Ok(vertices) => (vertices, Some(listed)),
                        Err(_) => (listed, None),
                    },
                };
                let data = ctx.read(vertices, &mut done)?;
                let header = header.map(|e| ctx.read(e, &mut done)).transpose()?;
                let glb = starbreaker_3d::skin_to_glb(&data, header.as_deref())?;
                ctx.write_as_entry("mesh", name, ".glb", &glb, &mut done)?;
            }
            // a texture at its full size as well, for builders that shrink it themselves
            "tex" => self.texture(field(1)?, job.get(2).map(|w| w.parse()).transpose()?.unwrap_or(1024), job.get(3).map(|s| s.parse()).transpose()?, &mut done)?,
            // a text file of the game, which may be stored as binary XML
            "xml" => {
                let e = ctx.entry(field(1)?)?;
                let data = ctx.read(e, &mut done)?;
                let data = if starbreaker_cryxml::is_cryxmlb(&data) {
                    starbreaker_cryxml::from_bytes(&data)?.to_string().into_bytes()
                } else {
                    data
                };
                ctx.write_as_entry("xml", &e.name, "", &data, &mut done)?;
            }
            // a planet's far view from the maps in the game, coloured by the caller's recipe
            "planet-far" => {
                let (system, body) = (plain(field(1)?)?, plain(field(2)?)?);
                let look = crate::bake::planet::Recipe::read(field(3)?)?;
                let path = |map: &str| format!("data/textures/planets/global/{system}/{body}/{body}_{map}.dds");
                let heights = crate::bake::planet::heights_of(&ctx.read(ctx.entry(&path("elev"))?, &mut done)?)?;
                let (rules, list) = if look.river.is_some() || look.radius.is_some() {
                    let container = ctx.read(ctx.entry(&format!("data/objectcontainers/pu/system/{system}/{body}.socpak"))?, &mut done)?;
                    let inner = starbreaker_p4k::P4kArchive::from_bytes(&container)?;
                    let entry = inner.entry_case_insensitive(&format!("{body}.ale")).ok_or("the planet's rules file is not in its container")?;
                    let listed = look.radius.map(|radius| -> R<_> {
                        let entry = inner.entry_case_insensitive(&format!("{body}.xml")).ok_or("the planet's list of places is not in its container")?;
                        Ok((radius, inner.read(entry)?))
                    });
                    (inner.read(entry)?, listed.transpose()?)
                } else {
                    (Vec::new(), None)
                };
                let rivers = match look.river {
                    Some(_) => crate::bake::planet::rivers_of(&rules)?,
                    None => Vec::new(),
                };
                let plants = match look.radius {
                    Some(_) => {
                        let general = crate::bake::planet::cover::general_of(&rules)?;
                        let mut trees = std::collections::HashMap::new();
                        let files: Vec<_> = ctx.archive.entries().iter().filter(|e| {
                            let name = e.name.to_ascii_lowercase();
                            name.ends_with(".climasset") && name.contains("\\libs\\planets\\")
                        }).collect();
                        for entry in files {
                            trees.extend(crate::bake::planet::cover::rule_of(&ctx.read(entry, &mut done)?));
                        }
                        let rules: Vec<_> = general.assets.iter().filter_map(|id| trees.remove(id)).collect();
                        Some((general, rules))
                    }
                    None => None,
                };
                let mut map = |name: &str| -> R<_> { crate::bake::paint::input::decode_picture(&ctx.picture(&path(name), 4096, &mut done)?) };
                let maps = crate::bake::planet::Maps {
                    heights,
                    climate: map("hum_temp")?,
                    soil: map("soil_color")?,
                    rock: map("rock_color")?,
                    clouds: map("cloud_global_property")?,
                    soil_depth: map("soil_amount")?,
                    rivers,
                    plants,
                };
                let mut made = crate::bake::planet::far(&maps, &look)?;
                let mut missing = Vec::new();
                if let Some((radius, list)) = &list {
                    let list = crate::bake::planet::sites::read(list)?;
                    made.files.push(("sites.json", crate::bake::planet::sites::sites(&list, *radius, &maps.climate)?));
                    let (settlements, unknown) = crate::bake::planet::sites::settlements(&list, &look.settlements)?;
                    missing = unknown;
                    for (number, data) in settlements {
                        ctx.out.write(&["planet", body, "sites", &format!("{number}.json")], &data)?;
                        done.written += data.len() as u64;
                    }
                }
                if let Some(files) = &look.close_up {
                    let named = |key: &str| files[key].as_str().ok_or_else(|| format!("the planet's recipe lacks closeUp.{key}"));
                    let mut picture = |key: &str, widest: u32| -> R<_> {
                        crate::bake::paint::input::decode_picture(&ctx.picture(named(key)?, widest, &mut done)?)
                    };
                    let (soil, leaves, crown) = (picture("soil", 1024)?, picture("leaves", 1024)?, picture("crown", 256)?);
                    let header = ctx.entry(named("tree")?)?;
                    let vertices = ctx.read(ctx.entry(&format!("{}m", header.name))?, &mut done)?;
                    let tree = starbreaker_3d::parse_skin_pair(&vertices, Some(&ctx.read(header, &mut done)?))?;
                    let scale = files["scale"].as_f64().unwrap_or(1.0) as f32;
                    made.files.extend(crate::bake::planet::ground::files(crate::bake::planet::ground::Ground { soil, leaves, crown, tree, scale })?);
                }
                for (file, data) in &made.files {
                    ctx.out.write(&["planet", body, file], data)?;
                    done.written += data.len() as u64;
                }
                done.data = Some(json!({ "land": made.land, "cloud": made.cloud, "missing": missing }));
            }
            // where a station container and its children place each mesh
            "station" => {
                let file = plain_file(field(1)?)?;
                let end = format!("\\{}", file.to_ascii_lowercase());
                let mut found: Vec<&str> = ctx.archive.entries().iter().map(|e| e.name.as_str())
                    .filter(|n| n.to_ascii_lowercase().ends_with(&end)).collect();
                found.sort_unstable();
                let root = *found.first().ok_or_else(|| format!("not in the archive: {file}"))?;
                let found_here = starbreaker_3d::socpak_placements(ctx.archive, root, ctx.db)?;
                let rows: Vec<_> = found_here.rows.into_iter().map(|p| {
                    let t = p.transform;
                    let row = |r: usize| [t[0][r], t[1][r], t[2][r], t[3][r]];
                    json!([p.container, p.mesh, [row(0), row(1), row(2)], p.entity_class_guid, p.from_class])
                }).collect();
                // one file a container, so that one run can take many
                let name = file.rsplit_once('.').map_or(file, |(stem, _)| stem).to_ascii_lowercase();
                let lamps = lamps_of(found_here.lights);
                let data = serde_json::to_vec(&json!({ "rows": rows, "lamps": lamps, "failed": found_here.failed, "no_geometry": found_here.no_geometry }))?;
                ctx.out.write(&["station", &format!("{name}.json")], &data)?;
                done.written += data.len() as u64;
            }
            "worn" => {
                let (class, body) = (plain(field(1)?)?, field(2)?);
                let glb = ctx.worn_glb(class, body, job.get(3) == Some(&"undersuit"))?;
                self.textures_of(&glb, &mut done)?;
                ctx.out.write(&["gear", &format!("{class}.{body}.glb")], &glb)?;
                done.written += glb.len() as u64;
            }
            "rigid" => {
                let class = plain(field(1)?)?;
                let glb = self.rigid_glb(class, job.get(4).copied())?;
                self.textures_of(&glb, &mut done)?;
                ctx.out.write(&["gear", &format!("{class}.s.glb")], &glb)?;
                done.written += glb.len() as u64;
            }
            "pose" => {
                let (name, body, source, clip) = (plain(field(1)?)?, field(2)?, field(3)?, field(4)?);
                let glb = ctx.pose_glb(body, source, clip, &mut done)?;
                ctx.out.write(&["pose", &format!("{name}.{body}.glb")], &glb)?;
                done.written = glb.len() as u64;
            }
            // a piece from the archive to its small file in one go: nothing is written and read back in between
            "gear" => {
                let (class, how, body) = (plain(field(1)?)?, field(2)?, field(3)?);
                // what was read for it, answered with the piece: several may be at work at once
                ctx.drain();
                let job = ctx.reads.lock().unwrap().open();
                let made = self.gear(class, how, body, &mut done);
                ctx.drain();
                let read = ctx.reads.lock().unwrap().close(job);
                made?;
                if let Some(data) = done.data.as_mut() {
                    data["reads"] = ctx.with_sums(read).into();
                }
            }
            // what was read from the archive since the last time, with each entry's sum
            "reads" => done.data = Some(ctx.with_sums(ctx.take_reads()).into()),
            // the sums of these entries now, null for one that is gone
            "sums" => {
                done.data = Some(job[1..].iter().map(|name| ctx.archive.entry(name).map(sum)).collect::<Vec<_>>().into());
            }
            // what this process holds, so that whoever keeps it open knows when to begin it anew
            "memory" => done.data = Some((crate::sys::memory_now() >> 20).into()),
            // what a piece takes from the game database
            "values" => {
                let (class, how, body) = (plain(field(1)?)?, field(2)?, field(3)?);
                let db = ctx.db.ok_or("no database")?;
                done.data = Some(crate::values::of(ctx.archive, db, class, how, body)?.into());
            }
            other => return Err(format!("unknown job {other}").into()),
        }
        Ok(done)
    }

    /// Writes the textures a model needs to be baked, so that the archive is opened once. One that cannot be made
    /// is reported and left out.
    fn textures_of(&mut self, glb: &[u8], done: &mut Done) -> R<()> {
        for path in baking_textures(glb)? {
            if let Err(e) = self.texture(&path, 1024, None, done) {
                say(json!({ "event": "texture", "ok": false, "name": path, "error": e.to_string() }));
            }
        }
        Ok(())
    }

    /// A texture as width, height (u32 little endian) and RGBA, at most `widest` wide. `side`: brought to that many
    /// pixels square, as the painter would do it itself.
    fn texture(&mut self, path: &str, widest: u32, side: Option<usize>, done: &mut Done) -> R<()> {
        let ctx = self.ctx;
        let new = if ctx.one_by_one {
            self.own.asked.insert(path.to_string())
        } else {
            ctx.textures.lock().unwrap().asked.insert(path.to_string())
        };
        if !new {
            return Ok(());
        }
        let n = ctx.next_texture.fetch_add(1, Ordering::SeqCst);
        let mut file = ctx.picture(path, widest, done)?;
        if let Some(side) = side {
            let whole = crate::bake::paint::input::decode_picture(&file)?;
            let mut small = crate::bake::paint::input::resize(&whole, side, side);
            // the painter takes only the colour; opaque, so that its own pass over these pixels leaves them as they are
            small.data.chunks_exact_mut(4).for_each(|p| p[3] = 255);
            file = [(side as u32).to_le_bytes().as_slice(), &(side as u32).to_le_bytes(), &small.data].concat();
        }
        ctx.out.write(&["tex", &format!("{n}.rgba")], &file)?;
        if ctx.one_by_one {
            self.own.made.insert(path.to_string(), n);
        } else {
            ctx.textures.lock().unwrap().made.insert(path.to_string(), n);
        }
        done.written += file.len() as u64;
        Ok(())
    }

    fn rigid_glb(&mut self, class: &str, tag: Option<&str>) -> R<Vec<u8>> {
        let db = self.ctx.db.ok_or("no database")?;
        let records = self.records.get_or_insert_with(|| EntityIndex::new(db));
        let record = records.find_record(class).ok_or("no entity record")?;
        let tree = resolve_loadout_indexed(records, record);
        let skin = if tag.is_some_and(|t| !t.is_empty()) { None } else { crate::skin::of(db, record, class) };
        let options = starbreaker_3d::ExportOptions {
            material_mode: starbreaker_3d::MaterialMode::Colors,
            lod_level: 0,
            include_interior: false,
            geometry_tag: skin.or_else(|| tag.filter(|t| !t.is_empty()).map(|t| t.to_string())),
            ..Default::default()
        };
        let result = starbreaker_3d::assemble_glb_with_loadout_with_progress(db, self.ctx.archive, record, &tree, &options, None, None, None, None)?;
        Ok(result.bundled_bytes().ok_or("no bytes")?.to_vec())
    }

    /// Exports and bakes one piece (`how`: worn or rigid; `body`: m, f or s), the undersuit with its poses, heads
    /// and skeleton. Answers with what was made and the list of models as it now stands.
    fn gear(&mut self, class: &str, how: &str, body: &str, done: &mut Done) -> R<()> {
        let ctx = self.ctx;
        let mut poses = Vec::new();
        let mut wanted: Vec<String> = Vec::new();
        let glb = if how != "worn" {
            self.rigid_glb(class, None)?
        } else if class != BASE {
            ctx.worn_glb(class, body, false)?
        } else {
            // the two ways a gun or pistol is held, from the game's own animations
            let who = if body == "f" { "female_v2" } else { "male_v7" };
            let pose = |clip: &str| {
                let path = format!("Animations/Characters/Human/{who}/interaction/carry_lowered/{clip}_neutral_stand_idle_carry_01.caf");
                ctx.pose_glb(body, &path, "", &mut Done::default()).map_err(|e| e.to_string())
            };
            let (glb, (stocked, pistol)) = rayon::join(
                || ctx.worn_glb(class, body, true).map_err(|e| e.to_string()),
                || rayon::join(|| pose("stocked"), || pose("pistol")),
            );
            poses = vec![("stockedneutral".to_string(), stocked?), ("pistolneutral".to_string(), pistol?)];
            // and what the real head is coloured from
            wanted.extend(crate::bake::gear::head_textures(body).iter().map(|t| t.to_string()));
            glb?
        };
        for path in baking_textures(&glb)? {
            if !wanted.contains(&path) {
                wanted.push(path);
            }
        }
        let made: Vec<_> = wanted.into_par_iter().map(|path| {
            let picture = ctx.picture(&path, 1024, &mut Done::default()).map_err(|e| e.to_string());
            (path, picture)
        }).collect();
        let mut textures = Vec::new();
        for (path, picture) in made {
            match picture {
                Ok(data) => textures.push((path, Picture::Held(data))),
                Err(e) => say(json!({ "event": "texture", "ok": false, "name": path, "error": e })),
            }
        }
        // one baker at a time: each carries the lists on from the one before
        let mut turn = ctx.baking.lock().unwrap_or_else(|e| e.into_inner());
        let write = |parts: &[&str], data: &[u8]| ctx.out.write(parts, data);
        let mut baker = Baker::open(ctx.out.root(), &write)?;
        let made = baker.bake(&Piece { class, how, body }, &glb, textures, &poses)?;
        *turn += 1;
        done.data = Some(json!({ "made": made, "manifest": baker.manifest, "turn": *turn }));
        Ok(())
    }
}

/// The textures a model needs to be baked: which paint covers where, and the built-in shadow.
fn baking_textures(glb: &[u8]) -> R<Vec<String>> {
    let length = glb.get(12..16).ok_or("not a glb")?;
    let length = u32::from_le_bytes(length.try_into()?) as usize;
    let json: serde_json::Value = serde_json::from_slice(glb.get(20..20 + length).ok_or("not a glb")?)?;
    let mut paths: Vec<String> = Vec::new();
    for material in json["materials"].as_array().into_iter().flatten() {
        for slot in material["extras"]["semantic"]["texture_slots"].as_array().into_iter().flatten() {
            let wanted = matches!(slot["role"].as_str(), Some("blend_mask" | "hal_control"));
            if let (true, false, Some(path)) = (wanted, slot["is_virtual"].as_bool().unwrap_or(false), slot["path"].as_str())
                && !paths.iter().any(|p| p == path)
            {
                paths.push(path.to_string());
            }
        }
    }
    Ok(paths)
}

/// The larger levels of a texture are separate entries beside it.
struct Siblings<'a, 'c> {
    ctx: &'c Ctx<'a>,
    base: String,
}

impl starbreaker_dds::ReadSibling for Siblings<'_, '_> {
    fn read_sibling(&self, suffix: &str) -> Option<Vec<u8>> {
        let e = self.ctx.archive.entry_case_insensitive(&format!("{}{suffix}", self.base))?;
        self.ctx.archive.read(e).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_job_at_work_is_told_what_any_of_them_took() {
        let names = |of: &[&str]| of.iter().map(|n| n.to_string()).collect::<BTreeSet<_>>();
        let mut journal = Journal::default();
        journal.note(&names(&["before"]));
        let first = journal.open();
        journal.note(&names(&["a"]));
        let second = journal.open();
        journal.note(&names(&["b"]));
        assert_eq!(journal.close(first), names(&["a", "b"]));
        journal.note(&names(&["c"]));
        assert_eq!(journal.close(second), names(&["b", "c"]));
        assert_eq!(journal.since, names(&["a", "b", "before", "c"]));
    }

    /// A made-up archive: a plain zip with stored entries, name, content and checksum as given.
    fn archive(entries: &[(&str, &[u8], u32)]) -> Vec<u8> {
        let (mut file, mut directory) = (Vec::new(), Vec::new());
        for (name, data, crc) in entries {
            let offset = file.len() as u32;
            // version, flags, method, time and date, then crc, both sizes, name and extra length
            let mut common = vec![20, 0, 0, 0, 0, 0, 0, 0, 0x21, 0x5a];
            common.extend(crc.to_le_bytes());
            common.extend((data.len() as u32).to_le_bytes());
            common.extend((data.len() as u32).to_le_bytes());
            common.extend((name.len() as u16).to_le_bytes());
            common.extend(0u16.to_le_bytes());
            file.extend(0x04034b50u32.to_le_bytes());
            file.extend(&common);
            file.extend(name.as_bytes());
            file.extend(*data);
            directory.extend(0x02014b50u32.to_le_bytes());
            directory.extend(20u16.to_le_bytes());
            directory.extend(&common);
            directory.extend([0; 10]); // comment, disk, attributes
            directory.extend(offset.to_le_bytes());
            directory.extend(name.as_bytes());
        }
        let (at, size, count) = (file.len() as u32, directory.len() as u32, entries.len() as u16);
        file.extend(directory);
        file.extend(0x06054b50u32.to_le_bytes());
        file.extend([0; 4]);
        file.extend(count.to_le_bytes());
        file.extend(count.to_le_bytes());
        file.extend(size.to_le_bytes());
        file.extend(at.to_le_bytes());
        file.extend(0u16.to_le_bytes());
        file
    }

    #[test]
    fn says_what_it_read_and_whether_that_changed() {
        let base = std::env::temp_dir().join(format!("local3d-reads-{}", std::process::id()));
        std::fs::create_dir_all(base.join("game")).unwrap();
        let path = base.join("game").join("Data.p4k");
        let ask = |content: &[(&str, &[u8], u32)], jobs: &[&[&str]]| {
            std::fs::write(&path, archive(content)).unwrap();
            let p4k = MappedP4k::open(&path).unwrap();
            let out = Out::create(&base.join("out"), &path).unwrap();
            let ctx = Ctx::new(&p4k, None, &out, true);
            let mut worker = ctx.worker();
            jobs.iter().map(|job| worker.run(job).unwrap().data).collect::<Vec<_>>()
        };
        let (a, b) = ("Data\\Objects\\a.bin", "Data\\Objects\\b.bin");
        let got = ask(&[(a, b"one", 1), (b, b"two", 2)], &[&["entry", "objects/a.bin"], &["reads"], &["reads"], &["sums", a, b, "Data\\gone"]]);
        let read = got[1].clone().unwrap();
        assert_eq!(read.as_array().unwrap().len(), 1, "only what was read: {read}");
        assert_eq!(read[0][0], a);
        assert_eq!(got[2], Some(json!([])), "told once");
        let before = got[3].clone().unwrap();
        assert_eq!(before[0], read[0][1]);
        assert_eq!(before[2], json!(null));
        // after an update: the same size with other content is told apart, the untouched one is not
        let after = ask(&[(a, b"new", 7), (b, b"two", 2)], &[&["sums", a, b]])[0].clone().unwrap();
        assert_ne!(after[0], before[0]);
        assert_eq!(after[1], before[1]);
        std::fs::remove_dir_all(&base).unwrap();
    }
}

#[cfg(test)]
mod lamp_tests {
    use super::lamps_of;
    use serde_json::json;
    use starbreaker_3d::PlacedLight;

    #[test]
    fn only_lamps_that_shine_at_rest_are_kept() {
        let light = |kind: &str, default_state, intensity_raw, colour| PlacedLight {
            container: "c".into(),
            position: [1.0, 2.0, 3.0],
            light_type: Some(kind.into()),
            default_state,
            intensity_raw,
            colour,
        };
        let red = Some([1.0, 0.0, 0.0]);
        let kept = lamps_of(vec![
            light("Omni", true, 20.0, red),
            light("Ambient", true, 20.0, red),
            light("Omni", false, 20.0, red),
            light("Projector", true, 0.02, red),
            light("Planar", true, 1.0, None),
        ]);
        assert_eq!(kept, vec![json!(["c", [1.0, 2.0, 3.0], [1.0, 0.0, 0.0]])]);
    }
}
