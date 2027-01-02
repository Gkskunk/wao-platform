//! Projection of preselected, decoded synthetic rows for team/network.mjs.
//! No handler, storage, role inference, or transition logic.
use crate::{digest, Projection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeSet;

pub const MAX_BYTES: usize = 262144;
pub const MAX_TASKS: usize = 40;
#[derive(Debug, PartialEq, Eq)]
pub enum Reject {
    Size,
    Malformed,
    Unsupported,
    Duplicate,
    Orphan,
    Stale,
    Conflict,
}
type Result<T> = std::result::Result<T, Reject>;

#[derive(Deserialize, Serialize, Debug, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Status {
    Submitted,
    Designed,
    Committed,
    Executed,
    Escalated,
    Verified,
    Settled,
}
impl Status {
    fn stage(self) -> u8 {
        match self {
            Self::Submitted => 0,
            Self::Designed => 1,
            Self::Committed => 2,
            Self::Executed | Self::Escalated => 3,
            Self::Verified => 4,
            Self::Settled => 5,
        }
    }
}
#[derive(Deserialize, Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum ReviewStatus {
    Open,
    Resolved,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Output {
    agent_id: String,
    name: String,
    role: String,
    summary: String,
    confidence: f64,
    open_question: String,
    missing_data: String,
    reasoning: String,
    source: String,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Verdict {
    agent_id: String,
    name: String,
    pass: bool,
    score: f64,
    note: String,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Checks {
    verdicts: Vec<Verdict>,
    consensus: String,
    verifiers: Vec<String>,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Mechanism {
    mechanism: String,
    name: String,
    summary: String,
    rationale: String,
    roles: Vec<Assignment>,
    rules: Vec<String>,
    stake: f64,
    simulated: bool,
    success_criteria: String,
    confidence_threshold: f64,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Assignment {
    agent_id: String,
    role: String,
    why: String,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Bid {
    name: String,
    cost: f64,
    hours: f64,
    plan: String,
    stake: f64,
    source: String,
    agent_id: String,
    role: String,
    confidence: f64,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Bids {
    bids: Vec<Bid>,
    winner: Option<Winner>,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Winner {
    agent_id: String,
    price: f64,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Task {
    id: String,
    title: String,
    description: String,
    domain: String,
    bounty: f64,
    owner: String,
    app: Option<String>,
    status: Status,
    demo: u8,
    created_at: String,
    updated_at: String,
    mechanism: Option<Mechanism>,
    bids: Option<Bids>,
    outputs: Option<Vec<Output>>,
    verdicts: Option<Checks>,
    // No settlement details admitted in this slice.
    settlement: Option<()>,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Event {
    id: u64,
    task: String,
    actor: Option<String>,
    actor_name: Option<String>,
    #[serde(rename = "type")]
    kind: String,
    message: String,
    created_at: String,
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Decision {
    id: String,
    task: String,
    agent: String,
    agent_name: Option<String>,
    domain: String,
    title: String,
    prompt: String,
    context: String,
    missing: String,
    reasoning: String,
    trigger: String,
    confidence: f64,
    threshold: f64,
    bounty: f64,
    rep_boost: f64,
    status: ReviewStatus,
    response: Option<String>,
    responder: Option<String>,
    responder_name: Option<String>,
    grade: Option<f64>,
    feedback: Option<String>,
    created_at: String,
    resolved_at: Option<String>,
}
impl Decision {
    fn view(&self, demo: bool) -> Value {
        let demo = demo
            || matches!(
                self.id.as_str(),
                "hitl-pdu"
                    | "hitl-autoreply"
                    | "hitl-reading"
                    | "hitl-webhook"
                    | "hitl-license"
                    | "hitl-done-quorum"
            );
        json!({
            "id": self.id,
            "task": self.task,
            "agent": self.agent,
            "agentName": self.agent_name,
            "domain": self.domain,
            "title": self.title,
            "prompt": self.prompt,
            "context": self.context,
            "missing": self.missing,
            "reasoning": self.reasoning,
            "trigger": self.trigger,
            "confidence": self.confidence,
            "threshold": self.threshold,
            "bounty": self.bounty,
            "repBoost": self.rep_boost,
            "status": self.status,
            "response": self.response,
            "responder": self.responder,
            "responderName": self.responder_name,
            "grade": self.grade,
            "feedback": self.feedback,
            "created": self.created_at,
            "resolved": self.resolved_at,
            "demo": demo,
        })
    }
}
#[derive(Deserialize, Serialize, Debug)]
#[serde(deny_unknown_fields)]
struct Rows {
    version: u8,
    revision: u64,
    tasks: Vec<Task>,
    events: Vec<Event>,
    hitl: Vec<Decision>,
}
#[derive(Debug)]
pub struct Snapshot(Rows);
fn id(s: &str) -> bool {
    (1..=120).contains(&s.len())
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}
fn unit(v: f64) -> bool {
    (0.0..=1.0).contains(&v)
}
fn time(s: &str) -> bool {
    // Fixed-width UTC SQLite timestamps. Validate Gregorian dates before sorting.
    let b = s.as_bytes();
    if b.len() != 19
        || !b.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            10 => *c == b' ',
            13 | 16 => *c == b':',
            _ => c.is_ascii_digit(),
        })
    {
        return false;
    }
    let n = |a: usize, l: usize| s[a..a + l].parse::<u32>().unwrap_or(0);
    let year = n(0, 4);
    let month = n(5, 2);
    let days = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        _ => 0,
    };
    year > 0 && (1..=days).contains(&n(8, 2)) && n(11, 2) < 24 && n(14, 2) < 60 && n(17, 2) < 60
}
impl Task {
    fn check(&self) -> Result<()> {
        if !id(&self.id)
            || !id(&self.owner)
            || self.demo > 1
            || self.title.trim().is_empty()
            || !matches!(
                self.domain.as_str(),
                "technical" | "hardware" | "education" | "community"
            )
            || !time(&self.created_at)
            || !time(&self.updated_at)
            || self.updated_at < self.created_at
            || !(0.0..=1e12).contains(&self.bounty)
        {
            return Err(Reject::Malformed);
        }
        let mut assigned = BTreeSet::new();
        let mut bidders = BTreeSet::new();
        if let Some(m) = &self.mechanism {
            if !unit(m.confidence_threshold)
                || m.roles.len() > 4
                || m.rules.len() > 5
                || m.stake < 0.0
            {
                return Err(Reject::Malformed);
            }
            for a in &m.roles {
                if !id(&a.agent_id) {
                    return Err(Reject::Malformed);
                }
                if !assigned.insert(&a.agent_id) {
                    return Err(Reject::Duplicate);
                }
            }
        }
        if let Some(b) = &self.bids {
            for bid in &b.bids {
                if !assigned.contains(&bid.agent_id) {
                    return Err(Reject::Orphan);
                }
                if !bidders.insert(&bid.agent_id) {
                    return Err(Reject::Duplicate);
                }
                if bid.hours < 0.0 || bid.cost < 0.0 || bid.stake < 0.0 {
                    return Err(Reject::Malformed);
                }
            }
            if b.winner
                .as_ref()
                .is_some_and(|v| !bidders.contains(&v.agent_id) || v.price < 0.0)
            {
                return Err(Reject::Conflict);
            }
            if b.bids.len() > 16
                || b.bids
                    .iter()
                    .any(|v| !id(&v.agent_id) || !unit(v.confidence))
            {
                return Err(Reject::Malformed);
            }
        }
        let outputs = self.outputs.as_deref().unwrap_or_default();
        if outputs.len() > 16 {
            return Err(Reject::Size);
        }
        if self.status.stage() < 3 && self.outputs.is_some() {
            return Err(Reject::Conflict);
        }
        let mut authors = BTreeSet::new();
        for output in outputs {
            if !bidders.contains(&output.agent_id) {
                return Err(Reject::Orphan);
            }
            if !id(&output.agent_id)
                || output.summary.trim().is_empty()
                || output.summary.chars().count() > 1800
                || !unit(output.confidence)
            {
                return Err(Reject::Malformed);
            }
            if !authors.insert(&output.agent_id) {
                return Err(Reject::Duplicate);
            }
        }
        if let Some(v) = &self.verdicts {
            if self.status.stage() < 4 || v.verifiers.len() > 16 || v.verdicts.len() > 16 {
                return Err(Reject::Unsupported);
            }
            let mut checkers = BTreeSet::new();
            for who in &v.verifiers {
                if !id(who) || authors.contains(who) {
                    return Err(Reject::Conflict);
                }
                if !checkers.insert(who) {
                    return Err(Reject::Duplicate);
                }
            }
            let mut judged = BTreeSet::new();
            for item in &v.verdicts {
                if !authors.contains(&item.agent_id) {
                    return Err(Reject::Orphan);
                }
                if !unit(item.score) {
                    return Err(Reject::Malformed);
                }
                if !judged.insert(&item.agent_id) {
                    return Err(Reject::Duplicate);
                }
            }
            if judged != authors {
                return Err(Reject::Conflict);
            }
        }
        Ok(())
    }
    fn view(&self, events: &[Event], hitl: &[Decision]) -> Value {
        let demo = self.demo == 1;
        let history: Vec<_> = events
            .iter()
            .filter(|e| e.task == self.id)
            .map(|e| {
                json!({
                    "id": e.id, "actor": e.actor, "actorName": e.actor_name,
                    "type": e.kind, "message": e.message, "at": e.created_at, "demo": demo
                })
            })
            .collect();
        let decisions: Vec<_> = hitl
            .iter()
            .filter(|h| h.task == self.id)
            .map(|h| h.view(demo))
            .collect();
        let mut task = json!({
            "id": self.id,
            "title": self.title,
            "description": self.description,
            "domain": self.domain,
            "bounty": self.bounty,
            "owner": self.owner,
            "app": self.app,
            "status": self.status,
            "demo": demo,
            "created": self.created_at,
            "updated": self.updated_at,
            "stage": self.status.stage(),
            "mechanism": self.mechanism,
            "bids": self.bids,
            "verdicts": self.verdicts,
            "settlement": Value::Null,
            "events": history,
            "hitl": decisions,
        });
        // taskView uses optional chaining. Absent outputs are omitted, not null.
        if let Some(outputs) = &self.outputs {
            task["outputs"] = json!(outputs
                .iter()
                .map(|o| {
                    let mut v = json!(o);
                    v["demo"] = json!(demo);
                    v
                })
                .collect::<Vec<_>>());
        }
        task
    }
}
impl Snapshot {
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        if bytes.len() > MAX_BYTES {
            return Err(Reject::Size);
        }
        let mut r: Rows = serde_json::from_slice(bytes).map_err(|_| Reject::Malformed)?;
        if r.version != 1 || r.revision == 0 || r.revision > 9_007_199_254_740_991 {
            return Err(Reject::Unsupported);
        }
        if r.tasks.len() > MAX_TASKS || r.events.len() > 256 || r.hitl.len() > 100 {
            return Err(Reject::Size);
        }
        let mut ids = BTreeSet::new();
        for t in &r.tasks {
            t.check()?;
            if !ids.insert(&t.id) {
                return Err(Reject::Duplicate);
            }
        }
        let mut sequence = BTreeSet::new();
        for e in &r.events {
            if !ids.contains(&e.task) {
                return Err(Reject::Orphan);
            }
            if !time(&e.created_at) || !(1..=9_007_199_254_740_991).contains(&e.id) {
                return Err(Reject::Malformed);
            }
            let parent = r
                .tasks
                .iter()
                .find(|t| t.id == e.task)
                .ok_or(Reject::Orphan)?;
            if e.created_at < parent.created_at || e.created_at > parent.updated_at {
                return Err(Reject::Stale);
            }
            if !sequence.insert(e.id) {
                return Err(Reject::Duplicate);
            }
        }
        let mut decisions = BTreeSet::new();
        for h in &r.hitl {
            let t = r
                .tasks
                .iter()
                .find(|t| t.id == h.task)
                .ok_or(Reject::Orphan)?;
            if !id(&h.id)
                || h.domain != t.domain
                || !unit(h.confidence)
                || !unit(h.threshold)
                || !time(&h.created_at)
            {
                return Err(Reject::Malformed);
            }
            if h.created_at < t.created_at
                || h.created_at > t.updated_at
                || h.resolved_at.as_ref().is_some_and(|at| at > &t.updated_at)
            {
                return Err(Reject::Stale);
            }
            if !decisions.insert(&h.id) {
                return Err(Reject::Duplicate);
            }
            if !t.outputs.iter().flatten().any(|o| o.agent_id == h.agent) {
                return Err(Reject::Orphan);
            }
            match h.status {
                ReviewStatus::Open
                    if h.response.is_some()
                        || h.resolved_at.is_some()
                        || h.responder.is_some()
                        || h.responder_name.is_some()
                        || h.grade.is_some()
                        || h.feedback.is_some() =>
                {
                    return Err(Reject::Conflict)
                }
                ReviewStatus::Resolved
                    if h.response.as_ref().is_none_or(|s| s.trim().is_empty())
                        || h.resolved_at
                            .as_ref()
                            .is_none_or(|s| !time(s) || s < &h.created_at) =>
                {
                    return Err(Reject::Conflict)
                }
                _ => {}
            }
        }
        r.tasks
            .sort_by(|a, b| b.updated_at.cmp(&a.updated_at).then(a.id.cmp(&b.id)));
        r.events.sort_by_key(|e| e.id);
        r.hitl
            .sort_by(|a, b| a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id)));
        Ok(Self(r))
    }
    pub fn list(&self) -> Projection {
        Projection {
            status: 200,
            body: json!({"tasks":self.0.tasks.iter().map(|t|t.view(&[],&[])).collect::<Vec<_>>()}),
        }
    }
    pub fn detail(&self, task: &str) -> Result<Projection> {
        if !id(task) {
            return Err(Reject::Malformed);
        }
        Ok(match self.0.tasks.iter().find(|t| t.id == task) {
            Some(t) => Projection {
                status: 200,
                body: json!({"task":t.view(&self.0.events,&self.0.hitl)}),
            },
            None => Projection {
                status: 404,
                body: json!({"error":{"code":"not_found","message":"Task not found.","docs":"/llms-full.txt#safety"}}),
            },
        })
    }
    fn canonical(&self) -> Result<Vec<u8>> {
        serde_json::to_vec(&self.0).map_err(|_| Reject::Malformed)
    }
    /// Integrity only. A trusted local baseline must be supplied separately.
    pub fn export(&self) -> Result<Vec<u8>> {
        let bytes = self.canonical()?;
        if bytes.len() > MAX_BYTES {
            return Err(Reject::Size);
        }
        let packet = json!({"format":"wao-task-v1","sha256":digest(&bytes),"rows":self.0});
        let out = serde_json::to_vec(&packet).map_err(|_| Reject::Malformed)?;
        if out.len() > MAX_BYTES + 256 {
            return Err(Reject::Size);
        }
        Ok(out)
    }
    pub fn replay(&self, bytes: &[u8]) -> Result<Self> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Packet {
            format: String,
            sha256: String,
            rows: Rows,
        }
        if bytes.len() > MAX_BYTES + 256 {
            return Err(Reject::Size);
        }
        let packet: Packet = serde_json::from_slice(bytes).map_err(|_| Reject::Malformed)?;
        if packet.format != "wao-task-v1" {
            return Err(Reject::Unsupported);
        }
        if packet.rows.revision != self.0.revision {
            return Err(Reject::Stale);
        }
        let next = Self::parse(&serde_json::to_vec(&packet.rows).map_err(|_| Reject::Malformed)?)?;
        let canonical = next.canonical()?;
        if digest(&canonical) != packet.sha256 || canonical != self.canonical()? {
            return Err(Reject::Conflict);
        }
        Ok(next)
    }
}
