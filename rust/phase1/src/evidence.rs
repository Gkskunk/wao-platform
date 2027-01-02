//! Public receipt and idempotency projections, after JS validation and lookup.
use crate::{digest, problem, Error, Projection};
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Pending,
    Promoted,
    Declined,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub id: String,
    pub site: String,
    pub status: Status,
    pub created_at: String,
    pub reviewed_at: Option<String>,
    pub mission_status: Option<String>,
}

pub fn receipt(row: Option<&Receipt>) -> Projection {
    match row {
        None => problem(404, "not_found", "Receipt not found."),
        Some(r) => Projection {
            status: 200,
            body: json!({"receiptId":r.id,"site":r.site,"status":r.status,"receivedAt":r.created_at,"reviewedAt":r.reviewed_at,"missionStatus":r.mission_status}),
        },
    }
}

/// Canonical inputs only: team/participation.mjs trims fields and supplies
/// new URL(evidenceUrl).href (or empty). No URL resolution or request here.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Payload {
    pub site: String,
    pub kind: String,
    pub title: String,
    pub summary: String,
    pub audience: String,
    pub criteria: String,
    pub byline: String,
    #[serde(default)]
    pub evidence_url: String,
}
impl Payload {
    pub fn fingerprint(&self) -> Result<String, Error> {
        let fields = [
            &self.site,
            &self.kind,
            &self.title,
            &self.summary,
            &self.audience,
            &self.criteria,
            &self.byline,
            &self.evidence_url,
        ];
        if fields
            .iter()
            .any(|s| s.len() > 5600 || s.trim() != s.as_str())
            || !matches!(self.kind.as_str(), "challenge" | "wao")
            || (!self.evidence_url.is_empty() && !self.evidence_url.starts_with("https://"))
        {
            return Err(Error::Unsupported);
        }
        Ok(digest(
            &serde_json::to_vec(&fields).map_err(|_| Error::Unsupported)?,
        ))
    }
    /// Applies only to an existing same-key mapping selected by JS.
    /// None means the *mapped receipt* is absent, not that a key is new.
    pub fn replay(
        &self,
        prior_hash: &str,
        mapped_id: &str,
        original: Option<&Receipt>,
    ) -> Result<Projection, Error> {
        if prior_hash != self.fingerprint()? {
            return Ok(problem(
                409,
                "idempotency_conflict",
                "This idempotency key was already used for a different contribution.",
            ));
        }
        let Some(row) = original else {
            return Ok(problem(
                409,
                "idempotency_conflict",
                "The original submission for this idempotency key is no longer available.",
            ));
        };
        if row.id != mapped_id || row.site != self.site {
            return Err(Error::Unsupported);
        }
        Ok(Projection {
            status: 202,
            body: json!({"receiptId":row.id,"status":row.status}),
        })
    }
}
