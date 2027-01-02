use serde::Deserialize;
use serde_json::json;
use std::{
    io::Write,
    process::{Command, Stdio},
};
use wao_phase1::{
    evidence::{receipt, Payload, Receipt},
    intent::Declaration,
    reputation, Entity,
};
#[derive(Deserialize)]
struct Fixture {
    entity: Entity,
    levels: Vec<f64>,
    receipts: Vec<Receipt>,
    payload: Payload,
    plans: Vec<Declaration>,
}
fn fixture() -> Fixture {
    serde_json::from_str(include_str!("fixtures.json")).unwrap()
}
#[test]
fn compare_with_authoritative_js() {
    let f = fixture();
    let mut responses = vec![];
    for reputation_value in f.levels {
        let mut e = f.entity.clone();
        e.reputation = reputation_value;
        responses.push(reputation(Some(&e)).unwrap());
    }
    responses.push(reputation(None).unwrap());
    for row in &f.receipts {
        responses.push(receipt(Some(row)))
    }
    responses.push(receipt(None));
    let hash = f.payload.fingerprint().unwrap();
    for row in &f.receipts {
        responses.push(f.payload.replay(&hash, &row.id, Some(row)).unwrap())
    }
    responses.push(f.payload.replay(&hash, &f.receipts[0].id, None).unwrap());
    let mut edited = f.payload.clone();
    edited.evidence_url.push_str("/changed");
    responses.push(
        edited
            .replay(&hash, &f.receipts[0].id, Some(&f.receipts[0]))
            .unwrap(),
    );
    edited = f.payload.clone();
    edited.criteria = "Changed acceptance condition.".into();
    responses.push(
        edited
            .replay(&hash, &f.receipts[0].id, Some(&f.receipts[0]))
            .unwrap(),
    );
    let normalized: Vec<_> = f.plans.iter().map(|p| p.normalize().unwrap()).collect();
    let canonical: Vec<_> = normalized
        .iter()
        .map(|p| p.canonical("game", "player").unwrap())
        .collect();
    let commitments: Vec<_> = normalized
        .iter()
        .map(|p| p.commitment("game", "player").unwrap())
        .collect();
    let mut ranked = vec![];
    for a in &normalized {
        for b in &normalized {
            ranked.push(a.matches(b))
        }
    }
    let report = json!({ "responses":responses,"hash":hash,"normalized":normalized,"canonical":canonical,"commitments":commitments,"ranked":ranked});
    let mut node = Command::new("node")
        .arg("tests/oracle.mjs")
        .stdin(Stdio::piped())
        .spawn()
        .expect("Node required for differential coverage");
    node.stdin
        .take()
        .unwrap()
        .write_all(report.to_string().as_bytes())
        .unwrap();
    assert!(node.wait().unwrap().success());
}
#[test]
fn replay_bound_to_every_payload_field() {
    let f = fixture();
    let hash = f.payload.fingerprint().unwrap();
    let row = &f.receipts[0];
    let a = f.payload.replay(&hash, &row.id, Some(row)).unwrap();
    assert_eq!(a.status, 202);
    assert_eq!(f.payload.replay(&hash, &row.id, Some(row)).unwrap(), a);
    assert_eq!(
        f.payload
            .replay(&hash, &f.receipts[0].id, None)
            .unwrap()
            .status,
        409
    );
    for name in [
        "site",
        "kind",
        "title",
        "summary",
        "audience",
        "criteria",
        "byline",
        "evidenceUrl",
    ] {
        let mut v = serde_json::to_value(&f.payload).unwrap();
        v[name] = json!(if name == "kind" {
            "wao"
        } else if name == "evidenceUrl" {
            "https://example.invalid/changed"
        } else {
            "changed fixture field"
        });
        let changed: Payload = serde_json::from_value(v).unwrap();
        assert_eq!(
            changed.replay(&hash, &row.id, Some(row)).unwrap().status,
            409,
            "{name}"
        );
    }
}
#[test]
fn scope_and_content_must_match() {
    let mut plan = fixture().plans.remove(0);
    let original = plan.normalize().unwrap();
    let h = original.commitment("game", "player").unwrap();
    assert!(original.verifies("game", "player", &h));
    assert!(!original.verifies("different", "player", &h));
    assert!(!original.verifies("game", "different", &h));
    assert!(!original.verifies("game", "player", &h.to_uppercase()));
    plan.offering[0].text.push_str(" changed");
    assert!(!plan.normalize().unwrap().verifies("game", "player", &h))
}
#[test]
fn wrong_mapping_cannot_replay() {
    let mut f = fixture();
    let hash = f.payload.fingerprint().unwrap();
    let id = f.receipts[0].id.clone();
    assert!(f.payload.replay(&hash, &id, Some(&f.receipts[1])).is_err());
    f.receipts[0].site = "different".into();
    assert!(f.payload.replay(&hash, &id, Some(&f.receipts[0])).is_err());
}
#[test]
fn strict_numeric_boundary() {
    let mut e = fixture().entity;
    for raw in [f64::INFINITY, f64::NAN, 1.01e12] {
        e.reputation = raw;
        assert!(reputation(Some(&e)).is_err())
    }
    e.reputation = 9.999;
    let result = reputation(Some(&e)).unwrap();
    assert_eq!(result.body["tier"], "newcomer");
    assert_eq!(result.body["reputation"], 10.0);
    e.reputation = 100.0 * 0.001_f64.exp_m1();
    assert!(reputation(Some(&e)).is_err())
}
#[test]
fn reject_unrepresentable_plans_and_extra_columns() {
    let mut p = fixture().plans.remove(0);
    p.offering[0].text = "ab".into();
    assert!(p.normalize().is_err());
    p.offering[0].text = "test".repeat(1025);
    assert!(p.normalize().is_err());
    p.offering[0].text = "test\\u".into();
    p.offering[0].text.push(char::from_u32(0x10000).unwrap());
    assert!(p.normalize().is_err());
    let mut v: serde_json::Value = serde_json::from_str(include_str!("fixtures.json")).unwrap();
    v["entity"]["unexpected"] = json!(true);
    assert!(serde_json::from_value::<Entity>(v["entity"].clone()).is_err())
}
