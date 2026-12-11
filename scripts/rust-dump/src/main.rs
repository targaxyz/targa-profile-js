//! Reads parity cases (JSON) on stdin and writes the Rust report of each on
//! stdout.

use std::io::Read;

use serde_json::{json, Value};
use targa_profile::{scan_profile, AllowList, Avatar, Confidence, Profile, ProfileOptions, Protected};

fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|a| a.iter().map(|s| s.as_str().unwrap().to_owned()).collect())
        .unwrap_or_default()
}

fn options(spec: &Value) -> ProfileOptions {
    let mut options = ProfileOptions::new();
    if let Some(allow) = spec.get("allow") {
        options = options.allow(AllowList {
            phones: strings(&allow["phones"]),
            emails: strings(&allow["emails"]),
            handles: strings(&allow["handles"]),
            domains: strings(&allow["domains"]),
        });
    }
    if let Some(names) = spec.get("protected") {
        options = options.protected(Protected::new(strings(names)));
    }
    let flag = |key: &str| spec.get(key).and_then(Value::as_bool).unwrap_or(true);
    options = options
        .disguise(flag("disguise"))
        .contacts(flag("contacts"))
        .links(flag("links"))
        .wording(flag("wording"))
        .payments(flag("payments"))
        .qr(flag("qr"));
    if let Some(level) = spec.get("min_confidence").and_then(Value::as_str) {
        options = options.min_confidence(match level {
            "low" => Confidence::Low,
            "medium" => Confidence::Medium,
            "high" => Confidence::High,
            other => panic!("unknown confidence {other}"),
        });
    }
    options
}

/// `piece` repeated as the Rust pathological test does.
fn fill(piece: &str, size: usize) -> String {
    piece.repeat(size / piece.len() + 1)
}

fn main() {
    let mut input = String::new();
    std::io::stdin().read_to_string(&mut input).unwrap();
    let cases: Vec<Value> = serde_json::from_str(&input).unwrap();
    let mut out = Vec::new();
    for case in &cases {
        let mut profile: Profile = match case.get("fill") {
            Some(f) => {
                let big = fill(f["piece"].as_str().unwrap(), f["size"].as_u64().unwrap() as usize);
                let mut p = Profile::new()
                    .display_name(big.as_str())
                    .username(big.as_str())
                    .headline(big.as_str())
                    .bio(big.as_str());
                p.links = vec![big.clone(); f["links"].as_u64().unwrap() as usize];
                p
            }
            None => serde_json::from_value(case["profile"].clone()).unwrap(),
        };
        let mut extra = json!({});
        if let Some(qr) = case.get("qr").and_then(Value::as_str) {
            let art = qrcode::QrCode::new(qr)
                .unwrap()
                .render::<char>()
                .module_dimensions(4, 4)
                .build();
            let width = art.lines().next().unwrap().chars().count() as u32;
            let pixels: Vec<u8> = art
                .lines()
                .flat_map(|l| l.chars().map(|c| if c == ' ' { 255 } else { 0 }))
                .collect();
            let height = pixels.len() as u32 / width;
            let rows: Vec<String> = art
                .lines()
                .map(|l| l.chars().map(|c| if c == ' ' { '.' } else { '#' }).collect())
                .collect();
            extra = json!({ "width": width, "height": height, "rows": rows });
            profile = profile.avatar(Avatar::Luma { width, height, pixels });
        }
        if let Some(bytes) = case.get("encoded").and_then(Value::as_str) {
            profile = profile.avatar(Avatar::Encoded(bytes.as_bytes().to_vec()));
        }
        let report = scan_profile(&profile, &options(&case["options"]));
        out.push(json!({ "report": report, "luma": extra }));
    }
    println!("{}", Value::Array(out));
}
