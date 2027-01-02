use serde_json::{json, Value};
use std::{
    io::Write,
    process::{Command, Stdio},
};
use wao_phase1::{
    reputation,
    tasks::{Reject, Snapshot, MAX_BYTES},
    Entity,
};

const DATA: &[u8] = include_bytes!("tasks.json");
fn data() -> Value {
    serde_json::from_slice(DATA).unwrap()
}
fn bytes(v: &Value) -> Vec<u8> {
    serde_json::to_vec(v).unwrap()
}
fn parse(v: &Value) -> Snapshot {
    Snapshot::parse(&bytes(v)).unwrap()
}
fn rejects(edit: impl FnOnce(&mut Value), expected: Reject) {
    let mut v = data();
    edit(&mut v);
    assert_eq!(Snapshot::parse(&bytes(&v)).unwrap_err(), expected);
}
fn bulk(n: usize) -> Value {
    let mut d = data();
    let mut tasks = vec![];
    for i in 0..n {
        let mut t = d["tasks"][0].clone();
        t["id"] = json!(format!("bulk-{i}"));
        tasks.push(t)
    }
    d["tasks"] = json!(tasks);
    d["events"] = json!([]);
    d["hitl"] = json!([]);
    d
}
#[test]
fn exact_js_responses() {
    let mut reversed = data();
    for key in ["tasks", "events", "hitl"] {
        reversed[key].as_array_mut().unwrap().reverse()
    }
    let mut edge = data();
    edge["tasks"][3]["outputs"] = json!([]);
    edge["hitl"][0]["id"] = json!("hitl-pdu");
    let mut variants = vec![];
    for d in [data(), bulk(0), reversed, edge, bulk(40)] {
        let snapshot = parse(&d);
        let mut detail = json!({});
        for id in d["tasks"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["id"].as_str().unwrap())
            .chain(["missing"])
        {
            detail[id] = json!(snapshot.detail(id).unwrap())
        }
        variants.push(json!({"list":snapshot.list(),"detail":detail}));
    }
    let mut registry = vec![];
    for domain in [Some("technical"), None] {
        for kind in ["agent", "human"] {
            let e: Entity = serde_json::from_value(
                json!({"id":"sample","name":"Fixture","kind":kind,"reputation":9.999,
 "hct":0,"locked":0,"domain":domain,"status":if kind=="human"{Some("active")}else{None}}),
            )
            .unwrap();
            registry.push(reputation(Some(&e)).unwrap())
        }
    }
    let mut reports = json!({});
    for (task, args, code) in [
        ("task-4", vec!["demo", "open"], 2),
        ("task-5", vec!["demo"], 0),
    ] {
        let out = Command::new(env!("CARGO_BIN_EXE_wao-verify"))
            .args(args)
            .output()
            .unwrap();
        assert_eq!(out.status.code(), Some(code));
        reports[task] = serde_json::from_slice(&out.stdout).unwrap();
    }
    let mut child = Command::new("node")
        .args([
            "--permission",
            "--allow-fs-read=../../team",
            "--allow-fs-read=tests",
            "tests/task-oracle.mjs",
        ])
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(&bytes(
            &json!({"variants":variants,"registry":registry,"reports":reports}),
        ))
        .unwrap();
    assert!(child.wait().unwrap().success())
}
#[test]
fn malformed_evidence_and_unknown_status() {
    for path in ["/tasks/0/status", "/hitl/1/status"] {
        rejects(
            |d| *d.pointer_mut(path).unwrap() = json!("unrecognized"),
            Reject::Malformed,
        );
    }
    rejects(
        |d| d["tasks"][5]["outputs"][0]["summary"] = json!(" "),
        Reject::Malformed,
    );
    rejects(
        |d| d["tasks"][5]["outputs"][0]["confidence"] = json!(1.1),
        Reject::Malformed,
    );
    rejects(
        |d| d["tasks"][5]["verdicts"]["verdicts"][0]["score"] = json!(-1),
        Reject::Malformed,
    );
    rejects(
        |d| d["tasks"][5]["updated_at"] = json!("2026-02-29 00:00:00"),
        Reject::Malformed,
    );
    rejects(|d| d["tasks"][5]["outputs"] = json!("{"), Reject::Malformed);
    rejects(
        |d| d["tasks"][5]["settlement"] = json!({"lines":[]}),
        Reject::Malformed,
    );
    rejects(
        |d| d["hitl"][0]["response"] = json!("confirmed"),
        Reject::Conflict,
    );
    rejects(
        |d| d["hitl"][1]["resolved_at"] = json!("2026-01-01 00:00:00"),
        Reject::Conflict,
    );
}
#[test]
fn reject_duplicate_and_orphan_evidence() {
    for path in [
        "/tasks",
        "/events",
        "/hitl",
        "/tasks/5/outputs",
        "/tasks/5/verdicts/verdicts",
        "/tasks/5/verdicts/verifiers",
    ] {
        rejects(
            |d| {
                let list = d.pointer_mut(path).unwrap().as_array_mut().unwrap();
                list.push(list[0].clone())
            },
            Reject::Duplicate,
        )
    }
    rejects(|d| d["events"][0]["task"] = json!("absent"), Reject::Orphan);
    rejects(|d| d["hitl"][0]["agent"] = json!("absent"), Reject::Orphan);
    rejects(
        |d| d["tasks"][5]["verdicts"]["verdicts"][0]["agentId"] = json!("absent"),
        Reject::Orphan,
    );
}
#[test]
fn roles_are_not_authority() {
    rejects(|d| d["role"] = json!("owner"), Reject::Malformed);
    rejects(
        |d| d["tasks"][4]["approved"] = json!(true),
        Reject::Malformed,
    );
    rejects(
        |d| d["hitl"][0]["approver"] = json!("owner"),
        Reject::Malformed,
    );
    rejects(
        |d| {
            d["tasks"][5]["outputs"][0]["role"] = json!("verifier");
            d["tasks"][5]["verdicts"]["verifiers"] = json!(["fixture-a"]);
        },
        Reject::Conflict,
    );
}
#[test]
fn assignments_and_time_window_are_bound() {
    rejects(
        |d| d["tasks"][4]["mechanism"]["roles"][1]["agentId"] = json!("fixture-a"),
        Reject::Duplicate,
    );
    rejects(
        |d| d["tasks"][4]["bids"]["bids"][1]["agentId"] = json!("fixture-a"),
        Reject::Duplicate,
    );
    rejects(
        |d| d["tasks"][4]["outputs"][0]["agentId"] = json!("other"),
        Reject::Orphan,
    );
    rejects(
        |d| d["events"][1]["created_at"] = json!("2025-12-31 00:00:00"),
        Reject::Stale,
    );
    rejects(
        |d| d["hitl"][1]["resolved_at"] = json!("2026-03-01 00:00:00"),
        Reject::Stale,
    );
}
#[test]
fn order_and_omission_are_stable() {
    let mut same_time = data();
    let mut second = same_time["hitl"][0].clone();
    second["id"] = json!("ask-0");
    same_time["hitl"].as_array_mut().unwrap().push(second);
    assert_eq!(
        parse(&same_time).detail("task-4").unwrap().body["task"]["hitl"][0]["id"],
        "ask-0"
    );
    let mut v = data();
    let s = parse(&v);
    let task = &s.detail("task-5").unwrap().body["task"];
    assert_eq!(task["events"][0]["id"], 1);
    assert_eq!(task["events"][1]["id"], 3);
    assert_eq!(task["hitl"][0]["status"], "resolved");
    assert!(s.detail("task-1").unwrap().body["task"]
        .get("outputs")
        .is_none());
    assert!(s.list().body["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .all(|t| t["events"] == json!([]) && t["hitl"] == json!([])));
    for _ in 0..21 {
        for k in ["tasks", "events", "hitl"] {
            v[k].as_array_mut().unwrap().rotate_left(1)
        }
        assert_eq!(s.export().unwrap(), parse(&v).export().unwrap());
    }
}
#[test]
fn stale_or_resealed_evidence_fails() {
    let anchor = Snapshot::parse(DATA).unwrap();
    let packet = anchor.export().unwrap();
    for _ in 0..3 {
        let replayed = anchor.replay(&packet).unwrap();
        assert_eq!(packet, replayed.export().unwrap());
    }
    for revision in [2, 4] {
        let mut v = data();
        v["revision"] = json!(revision);
        assert_eq!(
            anchor.replay(&parse(&v).export().unwrap()).unwrap_err(),
            Reject::Stale
        )
    }
    let mut forged = data();
    forged["tasks"][5]["outputs"][0]["summary"] = json!("Substituted observation");
    let resealed = parse(&forged).export().unwrap();
    assert_eq!(anchor.replay(&resealed).unwrap_err(), Reject::Conflict);
    let mut bad: Value = serde_json::from_slice(&packet).unwrap();
    bad["sha256"] = json!("0".repeat(64));
    assert_eq!(anchor.replay(&bytes(&bad)).unwrap_err(), Reject::Conflict);
    bad["role"] = json!("checker");
    assert_eq!(anchor.replay(&bytes(&bad)).unwrap_err(), Reject::Malformed);
}
#[test]
fn bounds_and_duplicate_keys() {
    assert_eq!(
        Snapshot::parse(&bytes(&bulk(41))).unwrap_err(),
        Reject::Size
    );
    assert_eq!(
        Snapshot::parse(&vec![b' '; MAX_BYTES + 1]).unwrap_err(),
        Reject::Size
    );
    assert!(Snapshot::parse(DATA).unwrap().detail("../other").is_err());
    let duplicate = String::from_utf8(DATA.to_vec())
        .unwrap()
        .replacen('{', "{\"revision\":1,", 1);
    assert_eq!(
        Snapshot::parse(duplicate.as_bytes()).unwrap_err(),
        Reject::Malformed
    );
    rejects(|d| d["version"] = json!(2), Reject::Unsupported);
    rejects(
        |d| d["events"][0]["id"] = json!(9007199254740992_u64),
        Reject::Malformed,
    );
}
