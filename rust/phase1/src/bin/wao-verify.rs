//! Synthetic evidence review only. This binary has no application entry point.
#![forbid(unsafe_code)]
use serde::{Deserialize, Serialize};
use serde_json::{json, value::RawValue, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    io::{self, Read, Write},
    process::ExitCode,
};
use wao_phase1::tasks::{Reject, Snapshot, MAX_BYTES};

const FIXTURE: &[u8] = include_bytes!("../../tests/tasks.json");
const PARENT: &str = "cfa1ed5d5eb513f065953183f5dbe631c1ac40f6";
const SOURCE: &str = "eabfab061bb180530e77c8d482cdc05565b580d7cd07c6e43773ce22d90c4111";
const REV: u64 = 3;
const FORMAT: &str = "wao-review-v1";
const LIMIT: usize = MAX_BYTES + 8192;
type Check<T> = Result<T, &'static str>;

#[derive(Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Receipt {
    id: String,
    kind: String,
    actor: String,
    origin: String,
    sha256: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Packet {
    format: String,
    parent: String,
    source_sha256: String,
    revision: u64,
    task: String,
    receipts: Vec<Receipt>,
    // Pass the original bytes to the strict phase-2 decoder, including duplicate keys.
    replay: Box<RawValue>,
}
struct Baseline {
    task: &'static str,
    snapshot: Snapshot,
    receipts: Vec<Receipt>,
    detail: Value,
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn encode<T: Serialize>(value: &T) -> Check<Vec<u8>> {
    serde_json::to_vec(value).map_err(|_| "encoding_error")
}
// The pinned fixture uses small integral floats (0.0, 1.0) that JS prints
// as integers. This is not a general-purpose JSON canonicalization scheme.
fn normalize_numbers(v: &mut Value) {
    match v {
        Value::Object(o) => o.values_mut().for_each(normalize_numbers),
        Value::Array(a) => a.iter_mut().for_each(normalize_numbers),
        Value::Number(n) if n.is_f64() => {
            if let Some(f) = n.as_f64() {
                if f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0 {
                    *v = json!(f as i64)
                }
            }
        }
        _ => {}
    }
}
fn receipt(task: &str, kind: &str, actor: &str, origin: &str, record: &Value) -> Check<Receipt> {
    let mut record = record.clone();
    normalize_numbers(&mut record);
    let id = format!("{task}:{kind}:{actor}");
    // Domain separation prevents a matching fragment from changing its meaning.
    let bytes = encode(&(FORMAT, PARENT, SOURCE, REV, task, &id, origin, record))?;
    Ok(Receipt {
        id,
        kind: kind.into(),
        actor: actor.into(),
        origin: origin.into(),
        sha256: hash(&bytes),
    })
}
impl Baseline {
    fn load(task: &'static str) -> Check<Self> {
        if hash(FIXTURE) != SOURCE {
            return Err("source_pin_mismatch");
        }
        let snapshot = Snapshot::parse(FIXTURE).map_err(|_| "baseline_invalid")?;
        let detail = snapshot.detail(task).map_err(|_| "baseline_invalid")?.body;
        let t = &detail["task"];
        let output = &t["outputs"][0];
        let human = &t["hitl"][0];
        let event = t["events"]
            .as_array()
            .and_then(|events| {
                events
                    .iter()
                    .find(|e| e["actor"] == output["agentId"] && e["type"] == "game.output")
            })
            .ok_or("baseline_invalid")?;
        if output["agentId"] != "fixture-a"
            || human["agent"] != output["agentId"]
            || human["task"] != task
        {
            return Err("baseline_invalid");
        }
        let mut receipts = vec![
            receipt(task, "output", "fixture-a", "/task/outputs/0", output)?,
            receipt(
                task,
                "event",
                "fixture-a",
                &format!("net_events:{}", event["id"]),
                event,
            )?,
        ];
        if task == "task-5" {
            if t["verdicts"]["verifiers"] != json!(["fixture-b"])
                || t["verdicts"]["verdicts"][0]["agentId"] != output["agentId"]
                || human["responder"] != "fixture-c"
            {
                return Err("baseline_invalid");
            }
            receipts.push(receipt(
                task,
                "verdict",
                "fixture-b",
                "/task/verdicts",
                &t["verdicts"],
            )?);
            receipts.push(receipt(
                task,
                "response",
                "fixture-c",
                "net_hitl:ask-5",
                human,
            )?);
        } else {
            receipts.push(receipt(
                task,
                "question",
                "fixture-a",
                "net_hitl:ask-4",
                human,
            )?);
        }
        receipts.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(Self {
            task,
            snapshot,
            receipts,
            detail,
        })
    }
    fn packet(&self) -> Check<Vec<u8>> {
        let replay = self.snapshot.export().map_err(|_| "baseline_invalid")?;
        let replay: &RawValue = serde_json::from_slice(&replay).map_err(|_| "baseline_invalid")?;
        encode(
            &json!({"format":FORMAT,"parent":PARENT,"source_sha256":SOURCE,"revision":REV,"task":self.task,"receipts":self.receipts,"replay":replay}),
        )
    }
    fn verify(&self, bytes: &[u8]) -> Check<()> {
        if bytes.len() > LIMIT {
            return Err("oversized");
        }
        let p: Packet = serde_json::from_slice(bytes).map_err(|_| "malformed")?;
        if p.format != FORMAT {
            return Err("unsupported_format");
        }
        if p.parent != PARENT || p.source_sha256 != SOURCE {
            return Err("wrong_source");
        }
        if p.revision != REV {
            return Err("stale_revision");
        }
        if p.task != self.task {
            return Err("wrong_task");
        }
        if p.receipts.len() > 8 {
            return Err("too_many_receipts");
        }
        let mut ids = BTreeSet::new();
        let mut origins = BTreeSet::new();
        let mut digests = BTreeSet::new();
        for r in &p.receipts {
            if !ids.insert(&r.id) || !origins.insert(&r.origin) || !digests.insert(&r.sha256) {
                return Err("duplicate_evidence");
            }
            if r.kind == "verdict" && r.actor == "fixture-a" {
                return Err("self_review");
            }
        }
        if p.receipts.len() != self.receipts.len() {
            return Err("receipt_count");
        }
        for r in &p.receipts {
            let known = self
                .receipts
                .iter()
                .find(|e| e.id == r.id)
                .ok_or("unknown_receipt")?;
            if known.actor != r.actor {
                return Err("actor_mismatch");
            }
            if known != r {
                return Err("substituted_receipt");
            }
        }
        self.snapshot
            .replay(p.replay.get().as_bytes())
            .map_err(|err| match err {
                Reject::Stale => "stale_revision",
                Reject::Duplicate => "duplicate_evidence",
                Reject::Size => "oversized",
                Reject::Conflict => "substituted_snapshot",
                Reject::Orphan => "orphan_evidence",
                Reject::Unsupported => "unsupported_snapshot",
                Reject::Malformed => "malformed_snapshot",
            })?;
        Ok(())
    }
    fn report(&self) -> Value {
        let t = &self.detail["task"];
        let check = &t["verdicts"];
        let review = &t["hitl"][0];
        let confidence = &t["outputs"][0]["confidence"];
        let threshold = &t["mechanism"]["confidenceThreshold"];
        let below = confidence
            .as_f64()
            .zip(threshold.as_f64())
            .map(|(a, b)| a < b);
        let independent =
            check["verifiers"] == json!(["fixture-b"]) && t["outputs"][0]["agentId"] == "fixture-a";
        let reason = if review["status"] != "resolved" {
            "unresolved_review"
        } else if !independent {
            "checker_not_distinct"
        } else if check["verdicts"][0]["pass"] != true || t["status"] != "verified" {
            "unverified_evidence"
        } else {
            "packet_matches"
        };
        let mut result = report(self.task, reason);
        result["packet_matched"] = json!(true);
        result["receipts"] = json!(self.receipts);
        result["checker"] = json!({"contributor":t["outputs"][0]["agentId"],"verifiers":check["verifiers"],"distinct_fixture_ids":independent,"real_independence_verified":false});
        result["uncertainty"] = json!({"confidence":confidence,"threshold":threshold,"below_threshold":below,
 "review_status":review["status"],"verdict_score":check["verdicts"][0]["score"],"truth_verified":false});
        result["accounting"]["source_count"] = json!(1);
        result["accounting"]["unique_finding_count"] = json!(1);
        result["accounting"]["finding_id"] = json!(format!("{}:r{}:fixture-a", self.task, REV));
        result
    }
}
fn report(task: &str, reason: &str) -> Value {
    json!({"format":"wao-review-result-v1","decision":if reason=="packet_matches"{"PASS"}else{"HOLD"},
 "reason":reason,"synthetic_only":true,"authorized":false,"packet_matched":false,
 "expected":{"parent":PARENT,"path":"rust/phase1/tests/tasks.json","source_sha256":SOURCE,"revision":REV,"task":task},
 "receipts":[],"checker":null,"uncertainty":null,
 "accounting":{"source_count":0,"unique_finding_count":0,"credits_issued":0,"reputation_delta":0}})
}
fn read_packet() -> Check<Vec<u8>> {
    let mut bytes = Vec::new();
    io::stdin()
        .take((LIMIT + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| "read_error")?;
    if bytes.len() > LIMIT {
        return Err("oversized");
    }
    Ok(bytes)
}
fn run(task: &'static str, cmd: &str) -> Check<(Vec<u8>, u8)> {
    let baseline = Baseline::load(task)?;
    let packet = match cmd {
        "emit" => return Ok((baseline.packet()?, 0)),
        "demo" => baseline.packet()?,
        "verify" => read_packet()?,
        _ => return Err("usage"),
    };
    baseline.verify(&packet)?;
    let verdict = baseline.report();
    Ok((
        encode(&verdict)?,
        if verdict["decision"] == "PASS" { 0 } else { 2 },
    ))
}
fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let cmd = args.next().unwrap_or_default();
    let task = match args.next() {
        None => "task-5",
        Some(s) if s == "open" => "task-4",
        _ => "invalid",
    };
    let result = if task == "invalid" || args.next().is_some() {
        Err("usage")
    } else {
        run(task, cmd.to_str().unwrap_or(""))
    };
    let (mut out, code) =
        result.unwrap_or_else(|reason| (report(task, reason).to_string().into_bytes(), 2));
    out.push(b'\n');
    if io::stdout().write_all(&out).is_err() {
        return ExitCode::from(3);
    }
    ExitCode::from(code)
}
