//! What a piece takes from the game database: meshes, materials, tints and where its parts sit. Kept beside a built
//! piece; after a game update the piece is built again only when this or one of its files differs.

use starbreaker_3d::{query_geometry_variant_palette, query_tint_palette};
use starbreaker_datacore::loadout::{EntityIndex, LoadoutNode, resolve_loadout_indexed, sub_geometry_variants};
use starbreaker_datacore::material_variants::{item_tags, material_node};
use starbreaker_datacore::query::value::Value;
use starbreaker_datacore::types::Record;
use starbreaker_datacore::Database;
use starbreaker_p4k::MappedP4k;

use crate::R;
use crate::jobs::{BASE, gender};

fn record_values(db: &Database, record: &Record, out: &mut Vec<String>) {
    let variants = sub_geometry_variants(db, record);
    for v in &variants {
        out.push(format!("mesh {} {} {} {} {:?}", v.tag, v.geometry_path, v.material_path, v.deformer_type,
            query_geometry_variant_palette(db, record, &v.tag)));
    }
    out.push(format!("materials {:?}", material_node(db, record)));
    out.push(format!("tags {}", item_tags(db, record)));
    out.push(format!("tint {:?}", query_tint_palette(db, record)));
    let ports = db
        .compile_path::<Value>(record.struct_id(), "Components[SItemPortContainerComponentParams].Ports")
        .map(|path| format!("{:?}", db.query::<Value>(&path, record)));
    out.push(format!("ports {}", ports.unwrap_or_default()));
}

/// The item and everything its default loadout hangs on it.
fn node_values(db: &Database, node: &LoadoutNode, out: &mut Vec<String>) {
    out.push(format!(
        "part {} on {} {:?} {} {:?} {:?} {} {:?} {} {} {:?} {:?}",
        node.entity_name, node.item_port_name, node.helper_bone_name, node.no_rotation, node.offset_position,
        node.offset_rotation, node.offset_in_owner_frame, node.detach_direction, node.port_flags, node.port_tags,
        node.geometry_path, node.material_path,
    ));
    record_values(db, &node.record, out);
    for child in &node.children {
        node_values(db, child, out);
    }
}

/// `how`: `worn`, `rigid`, or `base` for the undersuit that brings a body and its head.
pub fn of(archive: &MappedP4k, db: &Database, class: &str, how: &str, body: &str) -> R<Vec<String>> {
    let index = EntityIndex::new(db);
    let mut out = Vec::new();
    // a worn piece is put on over the undersuit
    let classes: &[&str] = if how == "worn" { &[BASE, class] } else { &[class] };
    for name in classes {
        let record = index.find_record(name).ok_or("no entity record")?;
        node_values(db, &resolve_loadout_indexed(&index, record).root, &mut out);
        // only for a weapon skin that is drawn differently for it: every other piece keeps the values it had
        if let Some(skin) = crate::skin::of(db, record, name) {
            out.push(format!("skin {skin}"));
        }
    }
    if how == "base" {
        let chf = starbreaker_3d::character::default_wearer_chf(archive, gender(body)?)?;
        let parsed = starbreaker_chf::ChfFile::from_chf(&chf)?.parse()?;
        for item in starbreaker_3d::character::items::resolve_head_items(db, &parsed.itemport, gender(body)?.tag()) {
            out.push(format!("head {item:?}"));
            if let Some(record) = db.record_by_id(&item.record) {
                record_values(db, record, &mut out);
            }
        }
    }
    Ok(out)
}
