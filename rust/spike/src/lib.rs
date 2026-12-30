//! WAO Rust rebuild, Phase 0 feasibility spike (local only).
//! Serves a few Phase 1 read-only routes from workers-rs:
//!   GET  /llms.txt                         (embedded frozen copy, origin rewritten)
//!   GET  /api/public/reputation/{id}       (local D1 read, same shape as JS)
//!   POST /mcp  initialize and tools/list   (embedded frozen responses)
//!   GET  /__rust/d1-probe                  (D1 batch + changes() experiment, spike only)
//!   GET  /__rust/health
use serde::Deserialize;
use serde_json::{json, Value};
use worker::*;

const LLMS: &str = include_str!("../assets/llms.txt");
const TOOLS_LIST: &str = include_str!("../assets/tools-list.json");
const INITIALIZE: &str = include_str!("../assets/initialize.json");
const SNAPSHOT_ORIGIN: &str = "http://127.0.0.1:8811";

const CSP: &str = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; worker-src 'self' blob:";
const ACA_HEADERS: &str = "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Last-Event-ID, Idempotency-Key, X-WAO-Sandbox, X-WAO-Sandbox-Owner, X-WAO-Dry-Run, X-WAO-Human-Confirmed, X-WAO-Workspace, X-WAO-Agent";
const ACE_HEADERS: &str = "Mcp-Session-Id, Mcp-Protocol-Version, Allow, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After, X-WAO-Sandbox, X-WAO-Dry-Run, Idempotency-Replayed, RateLimit-Policy, X-WAO-Sandbox-Expires-In";

fn security(h: &mut Headers) -> Result<()> {
    h.set("Content-Security-Policy", CSP)?;
    h.set("Referrer-Policy", "no-referrer")?;
    h.set("X-Content-Type-Options", "nosniff")?;
    Ok(())
}

// Mirrors the CORS + no-store headers the JS safety wrapper adds on /api and /mcp.
fn api_headers(h: &mut Headers) -> Result<()> {
    security(h)?;
    h.set("Access-Control-Allow-Origin", "*")?;
    h.set("Cache-Control", "no-store")?;
    h.set("Access-Control-Allow-Headers", ACA_HEADERS)?;
    h.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")?;
    h.set("Access-Control-Expose-Headers", ACE_HEADERS)?;
    h.set("Access-Control-Max-Age", "86400")?;
    Ok(())
}

fn json_response(v: &Value, status: u16) -> Result<Response> {
    let mut r = Response::from_bytes(serde_json::to_vec(v)?)?.with_status(status);
    r.headers_mut().set("Content-Type", "application/json; charset=utf-8")?;
    api_headers(r.headers_mut())?;
    Ok(r)
}

fn problem(status: u16, code: &str, message: &str, docs: Option<&str>) -> Result<Response> {
    let mut e = json!({ "code": code, "message": message });
    if let Some(d) = docs { e["docs"] = json!(d); }
    json_response(&json!({ "error": e }), status)
}

fn llms(origin: &str, head: bool) -> Result<Response> {
    let body = LLMS.replace(SNAPSHOT_ORIGIN, origin);
    let mut r = if head { Response::empty()? } else { Response::from_bytes(body.into_bytes())? };
    r.headers_mut().set("Content-Type", "text/plain; charset=utf-8")?;
    r.headers_mut().set("Cache-Control", "public, max-age=300")?;
    security(r.headers_mut())?;
    Ok(r)
}

#[derive(Deserialize)]
struct Entity {
    id: String,
    name: String,
    kind: String,
    domain: Option<String>,
    status: String,
    reputation: Option<f64>,
    hct: Option<f64>,
    locked: Option<f64>,
}

// JS Math.round: half rounds toward +infinity.
fn js_round(x: f64) -> f64 { (x + 0.5).floor() }
fn round_d(x: f64, d: i32) -> f64 { let m = 10f64.powi(d); js_round(x * m) / m }
fn tier_for(rep: f64) -> &'static str {
    if rep >= 150.0 { "steward" } else if rep >= 75.0 { "trusted" } else if rep >= 10.0 { "contributor" } else { "newcomer" }
}
fn multiplier(rep: f64) -> f64 { round_d((1.0 + (1.0 + rep.max(0.0) / 100.0).ln() / 2.0).min(3.0), 3) }
// JSON.stringify prints 791 for 791.0 and 288.5 for 288.5; serde_json prints 791.0. Match JS.
fn js_num(x: f64) -> Value { if x.fract() == 0.0 && x.abs() < 9e15 { json!(x as i64) } else { json!(x) } }

async fn reputation(env: &Env, id: &str) -> Result<Response> {
    let db = env.d1("TEAM_DB")?;
    let row: Option<Entity> = db
        .prepare("SELECT id, name, kind, domain, status, reputation, hct, locked FROM net_entities WHERE id=?1")
        .bind(&[id.into()])?
        .first(None)
        .await?;
    match row {
        None => problem(404, "not_found", "Identity not found.", Some("/llms.txt#contributions")),
        Some(e) => {
            let rep = e.reputation.unwrap_or(0.0);
            let body = json!({
                "id": e.id, "name": e.name, "kind": e.kind, "domain": e.domain, "status": e.status,
                "reputation": js_num(round_d(rep, 1)),
                "hct": js_num(js_round(e.hct.unwrap_or(0.0))),
                "locked": js_num(js_round(e.locked.unwrap_or(0.0))),
                "tier": tier_for(rep),
                "multiplier": js_num(multiplier(rep)),
            });
            json_response(&body, 200)
        }
    }
}

async fn mcp(mut req: Request) -> Result<Response> {
    let ct = req.headers().get("Content-Type")?.unwrap_or_default();
    if !ct.to_ascii_lowercase().starts_with("application/json") {
        return json_response(&json!({"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Content-Type must be application/json."}}), 415);
    }
    let text = req.text().await?;
    let rpc: Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(_) => return json_response(&json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error."}}), 400),
    };
    if rpc.is_array() {
        return json_response(&json!({"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Batch requests are not supported."}}), 400);
    }
    let method = rpc.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let id = rpc.get("id").cloned().unwrap_or(Value::Null);
    let template = match method {
        "tools/list" => TOOLS_LIST,
        "initialize" => INITIALIZE,
        _ => "",
    };
    if template.is_empty() {
        return json_response(&json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":format!("Method not found: {method}")}}), 200);
    }
    let mut v: Value = serde_json::from_str(template)?;
    v["id"] = id;
    json_response(&v, 200)
}

// D1 batch + changes() experiment. Writes only to spike tables in the LOCAL database.
async fn d1_probe(env: &Env) -> Result<Response> {
    let db = env.d1("TEAM_DB")?;
    db.batch(vec![
        db.prepare("CREATE TABLE IF NOT EXISTS rust_spike_claims (id TEXT PRIMARY KEY, state TEXT NOT NULL)"),
        db.prepare("CREATE TABLE IF NOT EXISTS rust_spike_log (n INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL)"),
        db.prepare("DELETE FROM rust_spike_claims"),
        db.prepare("DELETE FROM rust_spike_log"),
        db.prepare("INSERT INTO rust_spike_claims VALUES ('c1','open'), ('c2','open')"),
    ]).await?;

    let meta = |r: &D1Result| -> Value {
        let m = r.meta().ok().flatten();
        json!({ "changes": m.as_ref().and_then(|m| m.changes) })
    };

    // Case A: claim succeeds (1 row), chained guarded insert must run.
    let a = db.batch(vec![
        db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='c1' AND state='open'"),
        db.prepare("INSERT INTO rust_spike_log(label) SELECT 'A-guarded-after-won-claim' WHERE changes()=1"),
        db.prepare("SELECT changes() AS changes_after_guard"),
    ]).await?;
    // Case B: claim loses (0 rows, already claimed), chained guarded insert must NOT run.
    let b = db.batch(vec![
        db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='c1' AND state='open'"),
        db.prepare("INSERT INTO rust_spike_log(label) SELECT 'B-guarded-after-lost-claim' WHERE changes()=1"),
    ]).await?;
    // Case C: ledger-style lockIfChanged pattern on the real net_entities table, guarded by a lost claim.
    // Runs inside a batch that ends with a failing statement? No: keep it non-destructive by using a
    // claim that changes 0 rows, so the guarded UPDATE ... AND changes()=1 cannot touch any balance.
    let c = db.batch(vec![
        db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='no-such-claim' AND state='open'"),
        db.prepare("UPDATE net_entities SET hct=MAX(0,hct-1), locked=locked+1 WHERE id='h_maya' AND changes()=1"),
        db.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT 'h_maya',-1,0,'rust spike guard test',NULL,'network' WHERE changes()=1"),
    ]).await?;
    // Case D: rollback. A batch whose last statement fails must undo earlier statements.
    let before: Option<i64> = db.prepare("SELECT COUNT(*) AS n FROM rust_spike_log").first(Some("n")).await?;
    let d = db.batch(vec![
        db.prepare("INSERT INTO rust_spike_log(label) VALUES ('D-should-roll-back')"),
        db.prepare("INSERT INTO rust_spike_claims VALUES ('c1','dup')"), // PRIMARY KEY violation
    ]).await;
    let after: Option<i64> = db.prepare("SELECT COUNT(*) AS n FROM rust_spike_log").first(Some("n")).await?;
    let log: Vec<Value> = db.prepare("SELECT label FROM rust_spike_log ORDER BY n").all().await?.results()?;
    let maya: Option<Value> = db.prepare("SELECT hct, locked FROM net_entities WHERE id='h_maya'").first(None).await?;

    let out = json!({
        "A_won_claim": a.iter().map(meta).collect::<Vec<_>>(),
        "A_select_changes": a.get(2).map(|r| r.results::<Value>().unwrap_or_default()),
        "B_lost_claim": b.iter().map(meta).collect::<Vec<_>>(),
        "C_lost_claim_ledger_guard": c.iter().map(meta).collect::<Vec<_>>(),
        "D_rollback": { "batch_failed": d.is_err(), "error": d.err().map(|e| e.to_string()), "log_rows_before": before, "log_rows_after": after },
        "log": log,
        "h_maya_balance": maya,
    });
    json_response(&out, 200)
}

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    console_error_panic_hook::set_once();
    let url = req.url()?;
    let path = url.path().to_string();
    let origin = url.origin().ascii_serialization();
    let method = req.method();
    if path == "/__rust/health" {
        return Response::ok("rust spike ok");
    }
    if path == "/llms.txt" {
        return match method {
            Method::Get | Method::Head => llms(&origin, method == Method::Head),
            _ => {
                let mut r = problem(405, "method_not_allowed", "Use GET or HEAD for discovery.", Some("/llms.txt#errors"))?;
                r.headers_mut().set("Allow", "GET, HEAD")?;
                Ok(r)
            }
        };
    }
    if let Some(id) = path.strip_prefix("/api/public/reputation/") {
        if method != Method::Get && method != Method::Head {
            return problem(405, "method_not_allowed", "Use GET.", None);
        }
        let id = percent_decode(id);
        return reputation(&env, &id).await;
    }
    if path == "/mcp" || path == "/mcp/" {
        if method == Method::Post { return mcp(req).await; }
        if method == Method::Get {
            return json_response(&json!({"name":"WAO Platform","message":"This is a Model Context Protocol (MCP) endpoint. Add this exact URL to your AI client as a remote MCP server (Streamable HTTP). Public /mcp needs no sign-in; network and workspace endpoints use their documented credentials.","url":format!("{origin}/mcp"),"guide":format!("{origin}/#/connect")}), 200);
        }
    }
    if path == "/__rust/d1-probe" {
        return d1_probe(&env).await;
    }
    problem(404, "not_found", "Not implemented in the Rust spike.", Some("/llms.txt"))
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) { out.push(v); i += 3; continue; }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
