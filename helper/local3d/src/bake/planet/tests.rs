use super::*;

#[test]
fn closing_a_map_takes_the_seam_out() {
    // 8 wide, 6 high: west dark, east light
    let mut a: Vec<f32> = (0..48).map(|i| (i % 8) as f32 * 10.0).collect();
    close(&mut a, 8, 1, 3, 2);
    for row in a.chunks_exact(8) {
        assert!((row[0] - row[7]).abs() < 0.01, "{row:?}");
    }
    // the pole's row is one value
    assert!(a[..8].iter().all(|&v| (v - a[0]).abs() < 0.01));
}

#[test]
fn a_half_size_height_map_is_read_up_to_twice_as_many_values() {
    // 4 wide, 2 high
    let out = doubled(&[0, 100, 200, 300, 1000, 1100, 1200, 1300], 4);
    assert_eq!(out.len(), 32);
    // between two values a quarter of the way; the western edge leans to the eastern one
    assert_eq!(&out[..4], &[75, 25, 75, 125]);
    // the poles' rows keep their own values, the ones between lean to each other
    assert_eq!([out[1], out[9], out[17], out[25]], [25, 275, 775, 1025]);
}

#[test]
fn a_height_map_of_another_size_is_refused() {
    let mut file = b"DDS ".to_vec();
    file.resize(128 + 64, 0);
    assert!(heights_of(&file).is_err());
}

#[test]
fn a_recipe_without_a_colour_is_refused() {
    assert!(Recipe::read(r#"{"height":{"min":-1,"max":1},"cloudSeed":1}"#).is_err());
}

#[test]
fn rivers_are_read_from_the_rules_file_and_nothing_else_is() {
    let rules = b"CrCh\0\0{\"a\": 1, \"riverParams\": {\"data\": [{\"value\": {\"nodes\": [{\"position\": [10, 0, 0]}, {\"position\": [0, 10, 0]}]}}]}, \"rest\": [ cut";
    assert_eq!(rivers_of(rules).unwrap(), vec![vec![[0.0, 0.5], [0.25, 0.5]]]);
    assert!(rivers_of(b"no rivers here").unwrap().is_empty());
}

#[test]
fn blur_keeps_a_flat_map_flat() {
    assert!(blur(&vec![5.0; 64], 8).iter().all(|&v| (v - 5.0).abs() < 1e-4));
}

#[test]
fn noise_is_the_same_for_the_same_seed() {
    let (mut a, mut b) = (7, 7);
    assert_eq!(Noise::new(8, &mut a).at([1.3, 2.7, 3.1]), Noise::new(8, &mut b).at([1.3, 2.7, 3.1]));
}

/// With the real maps: `NYX_MAPS` = folder of the planet's .dds files, `PLANET_RECIPE` = recipe, `PLANET_OUT` = where to.
#[test]
#[ignore]
fn real_maps() {
    let folder = std::env::var("NYX_MAPS").unwrap();
    let name = std::env::var("PLANET_NAME").unwrap();
    let dds = |map: &str| -> Picture {
        let base = format!("{folder}/{name}_{map}.dds");
        let data = std::fs::read(&base).unwrap();
        struct Beside(String);
        impl starbreaker_dds::ReadSibling for Beside {
            fn read_sibling(&self, suffix: &str) -> Option<Vec<u8>> {
                std::fs::read(format!("{}{suffix}", self.0)).ok()
            }
        }
        let file = starbreaker_dds::DdsFile::from_split(&data, &Beside(base.clone())).unwrap();
        let (width, height) = file.dimensions(0);
        Picture { width: width as usize, height: height as usize, data: file.decode_rgba(0).unwrap() }
    };
    let raw = std::fs::read(format!("{folder}/{name}_elev.dds")).unwrap();
    let maps = Maps {
        heights: super::heights_of(&raw).unwrap(),
        climate: dds("hum_temp"),
        soil: dds("soil_color"),
        rock: dds("rock_color"),
        clouds: dds("cloud_global_property"),
        soil_depth: dds("soil_amount"),
        rivers: super::rivers_of(&std::env::var("PLANET_RULES").map(|p| std::fs::read(p).unwrap()).unwrap_or_default()).unwrap(),
        plants: None,
    };
    let look = Recipe::read(&std::fs::read_to_string(std::env::var("PLANET_RECIPE").unwrap()).unwrap()).unwrap();
    let started = std::time::Instant::now();
    let made = far(&maps, &look).unwrap();
    println!("land {} cloud {} in {:?}", made.land, made.cloud, started.elapsed());
    let out = std::env::var("PLANET_OUT").unwrap();
    for (file, bytes) in &made.files {
        std::fs::write(format!("{out}/{file}"), bytes).unwrap();
    }
}

#[test]
fn a_tree_rule_comes_from_a_climate_asset_and_other_plants_are_left_out() {
    let tree = br#"head{"GUID":"AB","subAssets":[{"geomPath":"objects/planets/flora/tree/oak_01/oak_01_a.cgf"}],
        "minElevation":0,"maxElevation":600,"minAnnualRainfall":650,"maxAnnualRainfall":2400,"minTemperature":14,"maxTemperature":23,
        "soilDepthMin":1,"soilDepthMax":3,"bExcludeFromSnow":true,"soilExclusionMask":1,"sparsity":0.8,"vSlopeRangeDeg":[0,20]}tail"#;
    let (id, rule) = super::cover::rule_of(tree).unwrap();
    assert_eq!(id, "ab");
    let rules = br#"x"General":{"uniqueClimateAssetsGUIDs":["AB"],"vAnnualRainfallRange":[0,3000],"vTemperatureRange":[-20,40],"fMaxSoilDepth":2}"#;
    let general = super::cover::general_of(rules).unwrap();
    assert_eq!(general.assets, ["ab"]);
    let written: serde_json::Value = serde_json::from_slice(&super::cover::ecology(&general, &[rule]).unwrap()).unwrap();
    assert_eq!(written["rules"][0]["name"], "oak_01");
    assert_eq!(written["rules"][0]["model"], "oak_01_a.cgf");
    assert!(super::cover::rule_of(br#"{"subAssets":[{"geomPath":"objects/planets/flora/bush/b.cgf"}]}"#).is_none());
}
