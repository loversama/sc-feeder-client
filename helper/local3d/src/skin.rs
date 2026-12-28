//! A weapon skin's own colours. The game database gives a skin the same entry as the plain weapon but for its name:
//! the colours are one of the variants every weapon of the family lists, named by the words that end the class
//! (`maker_kind_type_01_<words>`, the variant's tag often with "01" after them). A few skins name a material of
//! their own in the entry itself, which counts before the one in the model's `.cdf`.

use starbreaker_3d::{query_geometry_variant_palette, query_tint_palette};
use starbreaker_datacore::Database;
use starbreaker_datacore::loadout::{SubGeometryVariant, sub_geometry_variants};
use starbreaker_datacore::query::value::Value;
use starbreaker_datacore::types::Record;

fn plain_key(words: &str) -> String {
    words.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_lowercase()).collect()
}

/// Which of `tags` the class names: the words after the family's number, as many of them as name one.
pub fn tag_of<'a>(class: &str, tags: &[&'a str]) -> Option<&'a str> {
    let parts: Vec<&str> = class.split('_').collect();
    let family = parts.iter().position(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))?;
    let mut rest = &parts[family + 1..];
    // the one word after the number that is part of a weapon's name, not of a skin's
    if rest.first() == Some(&"civilian") {
        rest = &rest[1..];
    }
    let find = |key: &str| tags.iter().find(|t| plain_key(t) == key).copied();
    (1..=rest.len()).rev().find_map(|n| {
        let words = plain_key(&rest[..n].concat());
        find(&words).or_else(|| if words.ends_with(|c: char| c.is_ascii_digit()) { None } else { find(&format!("{words}01")) })
    })
}

fn text(db: &Database, record: &Record, path: &str) -> String {
    db.compile_path::<String>(record.struct_id(), path)
        .ok()
        .and_then(|c| db.query_single::<String>(&c, record).ok().flatten())
        .unwrap_or_default()
}

fn weapon(db: &Database, record: &Record) -> bool {
    let kind = db
        .compile_path::<Value>(record.struct_id(), "Components[SAttachableComponentParams].AttachDef.Type")
        .ok()
        .and_then(|c| db.query_single::<Value>(&c, record).ok().flatten());
    matches!(kind, Some(Value::Enum(k)) if k == "WeaponPersonal")
}

/// What to export a weapon with: the tag of its variant, or "" when only the entry's own material counts.
/// `None`: as any other item, which is also what a weapon gets whose variant changes nothing.
pub fn of(db: &Database, record: &Record, class: &str) -> Option<String> {
    if !weapon(db, record) {
        return None;
    }
    let material = text(db, record, "Components[SGeometryResourceParams].Geometry.Geometry.Material.path");
    let geometry = text(db, record, "Components[SGeometryResourceParams].Geometry.Geometry.Geometry.path");
    let variants = sub_geometry_variants(db, record);
    let tags: Vec<&str> = variants.iter().map(|v| v.tag.as_str()).collect();
    let chosen: Option<&SubGeometryVariant> = tag_of(class, &tags)
        .and_then(|tag| variants.iter().find(|v| v.tag == tag))
        .filter(|v| !v.geometry_path.is_empty());
    let Some(variant) = chosen else {
        return (!material.is_empty()).then(String::new);
    };
    let colours = |palette: Option<starbreaker_3d::mtl::TintPalette>| {
        palette.map(|mut p| {
            p.source_name = None;
            format!("{p:?}")
        })
    };
    let own = query_geometry_variant_palette(db, record, &variant.tag);
    let differs = !material.is_empty()
        || !variant.material_path.is_empty()
        || !variant.geometry_path.eq_ignore_ascii_case(&geometry)
        || own.is_some_and(|p| colours(Some(p)) != colours(query_tint_palette(db, record)));
    differs.then(|| variant.tag.clone())
}

#[cfg(test)]
mod tests {
    use super::tag_of;

    const TAGS: [&str; 6] = ["Tint01", "Iasi01", "White02", "Pink Red01", "IAE2501", "Store01"];

    #[test]
    fn the_words_after_the_number_name_the_variant() {
        assert_eq!(tag_of("maker_rifle_energy_01_tint01", &TAGS), Some("Tint01"));
        assert_eq!(tag_of("maker_rifle_energy_01_iasi", &TAGS), Some("Iasi01"));
        assert_eq!(tag_of("maker_rifle_energy_01_pink_red01", &TAGS), Some("Pink Red01"));
        assert_eq!(tag_of("maker_rifle_energy_01_iae2501", &TAGS), Some("IAE2501"));
    }

    #[test]
    fn a_skin_of_a_skin_keeps_the_first_ones_colours() {
        assert_eq!(tag_of("maker_rifle_energy_01_white02_tow", &TAGS), Some("White02"));
        assert_eq!(tag_of("maker_rifle_energy_01_tint01_optic_001", &TAGS), Some("Tint01"));
    }

    #[test]
    fn the_civilian_model_has_skins_too() {
        assert_eq!(tag_of("maker_rifle_ballistic_02_civilian_store01", &TAGS), Some("Store01"));
        assert_eq!(tag_of("maker_rifle_ballistic_02_civilian", &TAGS), None);
    }

    #[test]
    fn the_plain_weapon_and_unknown_words_name_none() {
        assert_eq!(tag_of("maker_rifle_energy_01", &TAGS), None);
        assert_eq!(tag_of("maker_rifle_energy_01_300", &TAGS), None);
        assert_eq!(tag_of("maker_rifle_energy_01_elsewhere", &TAGS), None);
        assert_eq!(tag_of("maker_rifle_energy_tint01", &TAGS), None);
    }
}
