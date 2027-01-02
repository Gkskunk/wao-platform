use serde_json::{json, Value};
use std::{
    io::Write,
    process::{Command, Stdio},
};
use wao_phase1::tasks::{Snapshot, MAX_BYTES};

const BIN: &str = env!("CARGO_BIN_EXE_wao-verify");
fn invoke(args: &[&str], input: &[u8], expected: i32) -> Vec<u8> {
    let mut child = Command::new(BIN)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    let result = child.wait_with_output().unwrap();
    assert_eq!(
        result.status.code(),
        Some(expected),
        "{}",
        String::from_utf8_lossy(&result.stdout)
    );
    assert!(result.stderr.is_empty());
    assert_eq!(result.stdout.iter().filter(|&&b| b == b'\n').count(), 1);
    result.stdout
}
fn decode(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).unwrap()
}
fn sample() -> Value {
    decode(&invoke(&["emit"], &[], 0))
}
fn write(v: &Value) -> Vec<u8> {
    serde_json::to_vec(v).unwrap()
}
fn hold(bytes: &[u8], reason: &str) {
    let raw = invoke(&["verify"], bytes, 2);
    let v = decode(&raw);
    assert_eq!(v["decision"], "HOLD");
    assert_eq!(v["reason"], reason);
    assert_eq!(v["packet_matched"], false);
    assert_eq!(v["authorized"], false);
    assert_eq!(v["accounting"]["credits_issued"], 0);
    assert_eq!(v["accounting"]["unique_finding_count"], 0);
    assert!(v["receipts"].as_array().unwrap().is_empty());
    assert!(raw.len() < 1024);
}
#[test]
fn pass_is_repeatable_and_not_an_award() {
    let original = invoke(&["emit"], &[], 0);
    assert_eq!(original, invoke(&["emit"], &[], 0));
    let expected = invoke(&["demo"], &[], 0);
    for _ in 0..3 {
        assert_eq!(invoke(&["verify"], &original, 0), expected)
    }
    let mut reversed = decode(&original);
    reversed["receipts"].as_array_mut().unwrap().reverse();
    assert_eq!(invoke(&["verify"], &write(&reversed), 0), expected);
    let result = decode(&expected);
    assert_eq!(result["decision"], "PASS");
    assert_eq!(result["authorized"], false);
    assert_eq!(result["receipts"].as_array().unwrap().len(), 4);
    assert_eq!(
        result["accounting"],
        json!({"credits_issued":0,"reputation_delta":0,"unique_finding_count":1,"source_count":1,"finding_id":"task-5:r3:fixture-a"})
    );
    assert_eq!(result["uncertainty"]["below_threshold"], true);
    assert_eq!(result["uncertainty"]["truth_verified"], false);
    assert_eq!(result["checker"]["real_independence_verified"], false);
}
#[test]
fn authentic_fixture_can_still_be_held() {
    let open = invoke(&["emit", "open"], &[], 0);
    hold(&open, "wrong_task");
    let r = decode(&invoke(&["verify", "open"], &open, 2));
    assert_eq!(r["packet_matched"], true);
    assert_eq!(r["decision"], "HOLD");
    assert_eq!(r["reason"], "unresolved_review");
    assert_eq!(r["checker"]["distinct_fixture_ids"], false);
    assert_eq!(r["uncertainty"]["review_status"], "open");
}
#[test]
fn pins_come_from_the_binary_not_the_packet() {
    let source = sample();
    for (path, value, reason) in [
        ("/parent", json!("different"), "wrong_source"),
        ("/source_sha256", json!("f".repeat(64)), "wrong_source"),
        ("/revision", json!(2), "stale_revision"),
        ("/revision", json!(4), "stale_revision"),
        ("/replay/rows/revision", json!(2), "stale_revision"),
        ("/format", json!("other"), "unsupported_format"),
        ("/task", json!("task-4"), "wrong_task"),
        (
            "/replay/rows/tasks/0/status",
            json!("invented"),
            "malformed_snapshot",
        ),
        (
            "/replay/sha256",
            json!("0".repeat(64)),
            "substituted_snapshot",
        ),
    ] {
        let mut v = source.clone();
        *v.pointer_mut(path).unwrap() = value;
        hold(&write(&v), reason);
    }
}
#[test]
fn even_a_resealed_snapshot_is_not_the_expected_source() {
    let mut v = sample();
    let mut rows = v["replay"]["rows"].clone();
    let t = rows["tasks"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|t| t["id"] == "task-5")
        .unwrap();
    t["outputs"][0]["summary"] = json!("Changed fixture evidence");
    let changed = Snapshot::parse(&write(&rows)).unwrap();
    v["replay"] = decode(&changed.export().unwrap());
    hold(&write(&v), "substituted_snapshot");
}
#[test]
fn provenance_aliases_and_self_review_are_rejected() {
    let baseline = sample();
    for field in ["id", "origin", "sha256"] {
        let mut v = baseline.clone();
        v["receipts"][1][field] = v["receipts"][0][field].clone();
        hold(&write(&v), "duplicate_evidence");
    }
    for (field, new, reason) in [
        ("actor", "fixture-a", "self_review"),
        ("actor", "fixture-z", "actor_mismatch"),
        ("origin", "net_events:9", "substituted_receipt"),
        ("id", "other", "unknown_receipt"),
        ("sha256", "incorrect", "substituted_receipt"),
    ] {
        let mut v = baseline.clone();
        let checker = v["receipts"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|r| r["kind"] == "verdict")
            .unwrap();
        checker[field] = json!(new);
        hold(&write(&v), reason);
    }
    let mut v = baseline.clone();
    v["receipts"].as_array_mut().unwrap().pop();
    hold(&write(&v), "receipt_count");
    let mut v = baseline;
    v["receipts"][0]["role"] = json!("owner");
    hold(&write(&v), "malformed");
}
#[test]
fn malformed_never_echoes_input() {
    for input in [b"".as_slice(), b"null", b"{}", b"\xff", b"{", b"[]"] {
        hold(input, "malformed")
    }
    let mut v = sample();
    v["authority"] = json!("UNTRUSTED_FIXTURE_LABEL");
    let result = invoke(&["verify"], &write(&v), 2);
    assert!(!String::from_utf8_lossy(&result).contains("UNTRUSTED_FIXTURE_LABEL"));
    let original = String::from_utf8(write(&sample())).unwrap();
    hold(
        original.replacen('{', "{\"revision\":3,", 1).as_bytes(),
        "malformed",
    );
    hold(
        original
            .replacen("\"rows\":{", "\"rows\":{\"revision\":3,", 1)
            .as_bytes(),
        "malformed_snapshot",
    );
    for args in [
        vec![],
        vec!["grant"],
        vec!["verify", "other"],
        vec!["demo", "open", "extra"],
    ] {
        let r = decode(&invoke(&args, &[], 2));
        assert_eq!(r["reason"], "usage");
        assert_eq!(r["decision"], "HOLD");
    }
}
#[test]
fn explicit_resource_limits() {
    let mut input = write(&sample());
    input.resize(MAX_BYTES + 8192, b' ');
    invoke(&["verify"], &input, 0);
    input.push(b' ');
    hold(&input, "oversized");
    let mut v = sample();
    v["receipts"] = json!(vec![v["receipts"][0].clone(); 9]);
    hold(&write(&v), "too_many_receipts");
    let deep = format!("{}0{}", "[".repeat(256), "]".repeat(256));
    hold(deep.as_bytes(), "malformed");
}
