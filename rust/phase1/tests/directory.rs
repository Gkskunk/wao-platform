use serde_json::{json, Value};
use std::{
    io::Write,
    process::{Command, Stdio},
};
use wao_phase1::directory::{
    project, Directory, Fault, Method, Request, Source, MAX_INPUT, MAX_PACKET, ROOT,
};
const DATA: &[u8] = include_bytes!("directory.json");
fn value() -> Value {
    serde_json::from_slice(DATA).unwrap()
}
fn bytes(v: &Value) -> Vec<u8> {
    serde_json::to_vec(v).unwrap()
}
fn fixture(v: &Value) -> Directory {
    Directory::parse(&bytes(v)).unwrap()
}
fn get(db: &Directory, suffix: &str) -> Value {
    project(
        Some(db),
        &Request {
            method: Method::Get,
            target: format!("{ROOT}{suffix}"),
        },
    )
    .unwrap()
    .body
}
fn generate(n: usize) -> Value {
    let mut rows = json!({"revision":4,"version":1,"builtins":[],"proposals":[],"listings":[]});
    for i in (0..n).rev() {
        let id = format!("id-{i:03}");
        rows["proposals"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":id,"title":format!("Sample {i:03}"),"status":"accepted"}));
        rows["listings"].as_array_mut().unwrap().push(json!({"id":id,"active":1,"focus":"Fixture","opportunity":"Inspect sample","website":""}));
    }
    rows
}
fn cases(data: Value, requests: Vec<(Method, String, bool)>) -> Value {
    let db = fixture(&data);
    let mut cases = Vec::new();
    for (method, suffix, available) in requests {
        let request = Request {
            method,
            target: format!("{ROOT}{suffix}"),
        };
        let expected = project(available.then_some(&db), &request).unwrap();
        cases.push(json!({"request":request,"available":available,"expected":expected}));
    }
    json!({"fixture":data,"cases":cases})
}
fn reads(suffixes: &[&str]) -> Vec<(Method, String, bool)> {
    suffixes
        .iter()
        .map(|s| (Method::Get, s.to_string(), true))
        .collect()
}
#[test]
fn worker_side_by_side() {
    let mut req = reads(&[
        "",
        "/hub",
        "/local",
        "/alpha",
        "/beta",
        "/delta",
        "/echo",
        "/zeta",
        "/hidden",
        "/waiting",
        "/closed",
        "/orphan",
        "/missing",
        "/Alpha",
        "/",
        "/alpha/nested",
        "/alpha/",
        "/a%2Fb",
        "/%61lpha",
        "?limit=1&offset=2",
        "?page=5&filter=missing",
        "?q=no-match&status=closed",
        "?cursor=invalid",
        "?limit=-1&limit=3",
        "/alpha?limit=0",
        "?dryRun=true",
        "?dryRun=false&dryRun=true",
    ]);
    for n in [79, 80, 81, 128] {
        req.push((Method::Get, format!("/{}", "a".repeat(n)), true))
    }
    for suffix in ["", "/alpha", "/unknown", "/", "/alpha/nested"] {
        for m in [Method::Head, Method::Options] {
            req.push((m, suffix.into(), true))
        }
    }
    for suffix in ["", "/missing", "/beta"] {
        req.push((Method::Get, suffix.into(), false))
    }
    let mut tie = value();
    tie["proposals"][0]["title"] = json!("Beta Lab");
    let mut collision = generate(1);
    collision["builtins"] =
        json!([{"id":"id-000","name":"First","focus":"Synthetic","status":"Local","url":"/demo"}]);
    let corpus = vec![
        cases(value(), req),
        cases(generate(0), reads(&["", "/unknown"])),
        cases(tie, reads(&["", "/delta", "/beta"])),
        cases(collision, reads(&["", "/id-000"])),
        cases(generate(100), reads(&["", "/id-099", "/id-100"])),
        cases(generate(101), reads(&["?limit=1", "/id-100"])),
    ];
    let mut node = Command::new("node")
        .args([
            "--permission",
            "--allow-fs-read=../../team",
            "--allow-fs-read=tests",
            "tests/directory-oracle.mjs",
        ])
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    node.stdin
        .take()
        .unwrap()
        .write_all(&serde_json::to_vec(&corpus).unwrap())
        .unwrap();
    assert!(node.wait().unwrap().success())
}
#[test]
fn inactive_and_unaccepted_never_leak() {
    let db = fixture(&value());
    let output = get(&db, "");
    let rows = output["sites"].as_array().unwrap();
    assert_eq!(
        rows.iter()
            .map(|r| r["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["hub", "local", "alpha", "beta", "delta", "zeta", "echo"]
    );
    assert!(rows[0].get("opportunity").is_none());
    assert!(rows[1]["website"].is_null());
    assert!(rows[3]["website"].is_null());
    for id in ["hidden", "waiting", "closed", "orphan"] {
        assert!(!output.to_string().contains(id));
        assert_eq!(get(&db, &format!("/{id}"))["error"]["code"], "not_found");
    }
    assert_eq!(get(&db, "?limit=1&filter=zeta"), output)
}
#[test]
fn every_local_page_visits_each_listing_once() {
    for n in [0, 1, 2, 25, 26, 99, 100, 128] {
        let db = fixture(&generate(n));
        for limit in [1, 3, 25] {
            let mut cursor = None;
            let mut ids = vec![];
            loop {
                let page = db
                    .browse(Source::Listing, limit, cursor.as_deref())
                    .unwrap();
                assert_eq!(page.total, n);
                assert!(page.sites.len() <= limit);
                ids.extend(page.sites.into_iter().map(|s| s.id.clone()));
                assert!(ids.len() <= n);
                cursor = page.next;
                if cursor.is_none() {
                    break;
                }
            }
            assert_eq!(
                ids,
                (0..n).map(|i| format!("id-{i:03}")).collect::<Vec<_>>()
            )
        }
    }
}
#[test]
fn cursor_is_bound_to_snapshot_filter_and_size() {
    let db = fixture(&value());
    assert_eq!(db.browse(Source::Builtin, 5, None).unwrap().total, 2);
    let token = db.browse(Source::Listing, 2, None).unwrap().next.unwrap();
    for bad in [
        "",
        "-1:x",
        "0:x",
        "1:bad",
        "2:bad",
        "999999999999999999999999:x",
    ] {
        assert_eq!(
            db.browse(Source::Listing, 2, Some(bad)).unwrap_err(),
            Fault::Cursor
        )
    }
    for (filter, size) in [(Source::All, 2), (Source::Listing, 1), (Source::Builtin, 2)] {
        assert_eq!(
            db.browse(filter, size, Some(&token)).unwrap_err(),
            Fault::Cursor
        )
    }
    for key in ["revision", "proposals"] {
        let mut v = value();
        if key == "revision" {
            v[key] = json!(5)
        } else {
            v[key][0]["title"] = json!("Different")
        };
        assert_eq!(
            fixture(&v)
                .browse(Source::Listing, 2, Some(&token))
                .unwrap_err(),
            Fault::Cursor
        )
    }
    for n in [0, 26, usize::MAX] {
        assert_eq!(db.browse(Source::All, n, None).unwrap_err(), Fault::Bounds)
    }
}
#[test]
fn pinned_replay_refuses_even_rehashed_substitution() {
    let db = fixture(&value());
    let exported = db.export().unwrap();
    assert_eq!(db.replay(&exported).unwrap().export().unwrap(), exported);
    let mut v = value();
    v["revision"] = json!(3);
    assert!(matches!(
        db.replay(&fixture(&v).export().unwrap()),
        Err(Fault::Stale)
    ));
    v["revision"] = json!(4);
    v["listings"][3]["active"] = json!(1);
    assert!(matches!(
        db.replay(&fixture(&v).export().unwrap()),
        Err(Fault::Substitution)
    ));
    let mut packet: Value = serde_json::from_slice(&exported).unwrap();
    packet["sha256"] = json!("bad");
    assert!(matches!(
        db.replay(&bytes(&packet)),
        Err(Fault::Substitution)
    ));
    assert!(matches!(
        db.replay(&vec![0; MAX_PACKET + 1]),
        Err(Fault::Bounds)
    ))
}
#[test]
fn strict_fixture_bounds() {
    assert!(matches!(
        Directory::parse(&vec![0; MAX_INPUT + 1]),
        Err(Fault::Bounds)
    ));
    assert!(matches!(
        Directory::parse(&bytes(&generate(129))),
        Err(Fault::Bounds)
    ));
    for key in ["proposals", "listings", "builtins"] {
        let mut v = value();
        let a = v[key].as_array_mut().unwrap();
        a.push(a[0].clone());
        assert!(matches!(
            Directory::parse(&bytes(&v)),
            Err(Fault::Duplicate)
        ))
    }
    for (path, bad) in [
        ("/proposals/0/status", json!("unknown")),
        ("/listings/0/active", json!(2)),
        ("/listings/0/website", json!("https://example.org/")),
        ("/builtins/0/url", json!("//other.invalid/")),
        ("/proposals/0/id", json!("../x")),
    ] {
        let mut v = value();
        *v.pointer_mut(path).unwrap() = bad;
        assert!(Directory::parse(&bytes(&v)).is_err())
    }
    let mut v = value();
    v["role"] = json!("admin");
    assert!(Directory::parse(&bytes(&v)).is_err());
    assert!(Directory::parse(b"{}").is_err());
}
#[test]
fn no_route_fallback() {
    let d = fixture(&value());
    for target in [
        "/api/public/me",
        "/api/public/waos/..",
        "/api/public/waos/%2e.",
        "/api/public/waos#x",
        "/api/public/waos?other=1",
        "/api/public/waos/a b",
        &"x".repeat(1025),
    ] {
        assert!(project(
            Some(&d),
            &Request {
                target: target.into(),
                method: Method::Get
            }
        )
        .is_err())
    }
    assert!(
        serde_json::from_str::<Request>(r#"{"method":"POST","target":"/api/public/waos"}"#)
            .is_err()
    )
}
#[test]
fn tie_order_and_overlapping_sources() {
    let mut data = value();
    data["proposals"][0]["title"] = json!("Beta Lab");
    data["builtins"][0]["id"] = json!("alpha");
    let d = fixture(&data);
    let list = get(&d, "");
    assert_eq!(list["sites"][3]["id"], "delta");
    assert_eq!(list["sites"][4]["id"], "beta");
    assert_eq!(get(&d, "/alpha")["name"], "Fixture Hub");
    let first = d.browse(Source::Listing, 1, None).unwrap();
    assert_eq!(first.sites[0].name, "Alpha Works");
    let second = d.browse(Source::Listing, 1, first.next.as_deref()).unwrap();
    assert_eq!(second.sites[0].id, "delta");
}
#[test]
fn malformed_replay_is_not_an_http_response() {
    let db = fixture(&value());
    let packet = String::from_utf8(db.export().unwrap()).unwrap();
    for bad in [
        packet.replacen('{', "{\"format\":\"wao-directory-v1\",", 1),
        packet.replacen("\"data\":{", "\"data\":{\"revision\":4,", 1),
        packet.replacen('{', "{\"role\":\"owner\",", 1),
        format!("{packet} trailing"),
    ] {
        assert!(matches!(db.replay(bad.as_bytes()), Err(Fault::Malformed)));
    }
}
