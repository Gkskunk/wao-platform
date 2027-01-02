//! Optional deterministic projections. No transport, persistence or authority.
#![forbid(unsafe_code)]
pub mod directory;
pub mod evidence;
pub mod intent;
pub mod tasks;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidIntent,
    Unsupported,
}

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Human,
    Agent,
}

/// Explicit allowlist: never serialize a complete storage row.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entity {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub domain: Option<String>,
    pub status: Option<String>,
    pub reputation: f64,
    pub hct: f64,
    pub locked: f64,
}
#[derive(Debug, Serialize, PartialEq)]
pub struct Projection {
    pub status: u16,
    pub body: Value,
}
pub(crate) fn problem(status: u16, code: &str, message: &str) -> Projection {
    Projection {
        status,
        body: json!({"error":{"code":code,"message":message,"docs":"/llms.txt#contributions"}}),
    }
}
// JS Math.round: nearest, with ties towards positive infinity, including negatives.
fn rounded(n: f64) -> i64 {
    let floor = n.floor();
    floor as i64 + i64::from(n - floor >= 0.5)
}
pub fn tier(raw: f64) -> Result<&'static str, Error> {
    if !raw.is_finite() {
        return Err(Error::Unsupported);
    }
    Ok(if raw >= 150.0 {
        "steward"
    } else if raw >= 75.0 {
        "trusted"
    } else if raw >= 10.0 {
        "contributor"
    } else {
        "newcomer"
    })
}
/// Public response projection only. JS owns routing, validation and record selection.
pub fn reputation(row: Option<&Entity>) -> Result<Projection, Error> {
    let Some(e) = row else {
        return Ok(problem(404, "not_found", "Identity not found."));
    };
    let r = e.reputation;
    if [r, e.hct, e.locked]
        .iter()
        .any(|v| !v.is_finite() || v.abs() > 1e12)
    {
        return Err(Error::Unsupported);
    }
    let power = (1.0 + (r.max(0.0) / 100.0).ln_1p() / 2.0).min(3.0);
    // Do not claim bit-for-bit libm equivalence around a rounding discontinuity.
    if ((power * 1000.0).fract() - 0.5).abs() < 1e-10 {
        return Err(Error::Unsupported);
    }
    Ok(Projection {
        status: 200,
        body: json!({"id":e.id,"name":e.name,"kind":e.kind,"domain":e.domain,"status":e.status,
 "reputation":rounded(r*10.0) as f64/10.0,"hct":rounded(e.hct),"locked":rounded(e.locked),
 "tier":tier(r)?,"multiplier":rounded(power*1000.0) as f64/1000.0}),
    })
}
