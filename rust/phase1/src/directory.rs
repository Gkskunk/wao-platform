//! Offline public WAO directory projections. No network or storage adapter.
use crate::digest;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

pub const ROOT: &str = "/api/public/waos";
const ORIGIN: &str = "https://fixture.invalid";
pub const MAX_INPUT: usize = 131072;
pub const MAX_PACKET: usize = MAX_INPUT + 256;
type Result<T> = std::result::Result<T, Fault>;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Fault {
    Malformed,
    Bounds,
    Duplicate,
    Unsupported,
    Stale,
    Substitution,
    Cursor,
    Usage,
}
#[derive(Debug, Deserialize, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum Method {
    Get,
    Head,
    Options,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub method: Method,
    pub target: String,
}
#[derive(Debug, Serialize, PartialEq)]
pub struct Response {
    pub status: u16,
    pub allow: Option<&'static str>,
    pub body: Value,
}
fn reply(status: u16, body: Value) -> Response {
    Response {
        status,
        allow: None,
        body,
    }
}
fn missing(message: &str) -> Response {
    reply(404, json!({"error":{"code":"not_found","message":message}}))
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Base {
    id: String,
    name: String,
    focus: String,
    status: String,
    url: String,
}
#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum State {
    Open,
    Building,
    Review,
    Revision,
    Accepted,
    Closed,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Proposal {
    id: String,
    title: String,
    status: State,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Listing {
    id: String,
    active: u8,
    focus: String,
    opportunity: String,
    website: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Fixture {
    version: u8,
    revision: u32,
    builtins: Vec<Base>,
    proposals: Vec<Proposal>,
    listings: Vec<Listing>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub id: String,
    pub name: String,
    pub focus: String,
    pub status: String,
    pub website: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opportunity: Option<String>,
    pub contribution_url: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    All,
    Builtin,
    Listing,
}
#[derive(Serialize, Debug)]
pub struct LocalPage<'a> {
    pub view: &'static str,
    pub revision: u32,
    pub source: Source,
    pub total: usize,
    pub sites: Vec<&'a Site>,
    pub next: Option<String>,
}
pub struct Directory {
    rows: Vec<Site>,
    boundary: usize,
    revision: u32,
    pin: String,
    canonical: Vec<u8>,
}
fn bounded(s: &str, max: usize) -> bool {
    !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control)
}
fn ids<'a>(list: impl Iterator<Item = &'a str>) -> Result<()> {
    let mut seen = BTreeSet::new();
    for id in list {
        if !(1..=80).contains(&id.len())
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        {
            return Err(Fault::Malformed);
        }
        if !seen.insert(id) {
            return Err(Fault::Duplicate);
        }
    }
    Ok(())
}
// Accept only synthetic, already canonical HTTPS .invalid origins or root paths.
fn website(s: &str, base: bool) -> Result<Option<String>> {
    if s.is_empty() {
        return Ok(None);
    }
    if s.len() > 512 || !s.is_ascii() {
        return Err(Fault::Bounds);
    }
    let (origin, path) = if base && s.starts_with('/') {
        (ORIGIN.to_owned(), &s[1..])
    } else {
        let (host, path) = s
            .strip_prefix("https://")
            .and_then(|u| u.split_once('/'))
            .ok_or(Fault::Unsupported)?;
        let label = host.strip_suffix(".invalid").ok_or(Fault::Unsupported)?;
        if label.is_empty()
            || !label
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return Err(Fault::Unsupported);
        }
        (format!("https://{host}"), path)
    };
    if path.starts_with('/')
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_/".contains(&b))
    {
        return Err(Fault::Unsupported);
    }
    Ok(Some(format!("{origin}/{path}")))
}
impl Directory {
    pub fn parse(bytes: &[u8]) -> Result<Self> {
        if bytes.len() > MAX_INPUT {
            return Err(Fault::Bounds);
        }
        let f: Fixture = serde_json::from_slice(bytes).map_err(|_| Fault::Malformed)?;
        if f.version != 1 || f.revision == 0 {
            return Err(Fault::Unsupported);
        }
        if f.builtins.len() > 16 || f.proposals.len() > 128 || f.listings.len() > 128 {
            return Err(Fault::Bounds);
        }
        ids(f.builtins.iter().map(|r| r.id.as_str()))?;
        ids(f.proposals.iter().map(|r| r.id.as_str()))?;
        ids(f.listings.iter().map(|r| r.id.as_str()))?;
        let canonical = serde_json::to_vec(&f).map_err(|_| Fault::Malformed)?;
        if canonical.len() > MAX_INPUT {
            return Err(Fault::Bounds);
        }
        let pin = digest(&canonical);
        let contribution = format!("{ORIGIN}/api/public/contributions");
        let mut rows = Vec::new();
        for item in f.builtins {
            if !bounded(&item.name, 120) || !bounded(&item.focus, 240) || !bounded(&item.status, 80)
            {
                return Err(Fault::Malformed);
            }
            rows.push(Site {
                id: item.id,
                name: item.name,
                focus: item.focus,
                status: item.status,
                website: website(&item.url, true)?,
                opportunity: None,
                contribution_url: contribution.clone(),
            });
        }
        let boundary = rows.len();
        let mut accepted = BTreeMap::new();
        for p in f.proposals {
            if !bounded(&p.title, 120) {
                return Err(Fault::Malformed);
            }
            if p.status == State::Accepted {
                accepted.insert(p.id, p.title);
            }
        }
        for item in f.listings {
            if item.active > 1 || !bounded(&item.focus, 240) || !bounded(&item.opportunity, 500) {
                return Err(Fault::Malformed);
            }
            let website = website(&item.website, false)?;
            let Some(name) = accepted.get(&item.id) else {
                continue;
            };
            if item.active == 1 {
                rows.push(Site {
                    id: item.id,
                    name: name.clone(),
                    focus: item.focus,
                    status: "Public directory listing".into(),
                    website,
                    opportunity: Some(item.opportunity),
                    contribution_url: contribution.clone(),
                });
            }
        }
        // Match SQLite BINARY title ordering. Preserve adapter order for ties.
        rows[boundary..].sort_by(|a, b| a.name.cmp(&b.name));
        Ok(Self {
            rows,
            boundary,
            revision: f.revision,
            pin,
            canonical,
        })
    }
    pub fn export(&self) -> Result<Vec<u8>> {
        let data: &serde_json::value::RawValue =
            serde_json::from_slice(&self.canonical).map_err(|_| Fault::Malformed)?;
        #[derive(Serialize)]
        struct Packet<'a> {
            format: &'a str,
            sha256: &'a str,
            data: &'a serde_json::value::RawValue,
        }
        serde_json::to_vec(&Packet {
            format: "wao-directory-v1",
            sha256: &self.pin,
            data,
        })
        .map_err(|_| Fault::Malformed)
    }
    pub fn replay(&self, bytes: &[u8]) -> Result<Self> {
        if bytes.len() > MAX_PACKET {
            return Err(Fault::Bounds);
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Packet<'a> {
            format: String,
            sha256: String,
            #[serde(borrow)]
            data: &'a serde_json::value::RawValue,
        }
        let p: Packet = serde_json::from_slice(bytes).map_err(|_| Fault::Malformed)?;
        if p.format != "wao-directory-v1" {
            return Err(Fault::Unsupported);
        }
        let next = Self::parse(p.data.get().as_bytes())?;
        if next.revision != self.revision {
            return Err(Fault::Stale);
        }
        if p.sha256 != next.pin || next.canonical != self.canonical {
            return Err(Fault::Substitution);
        }
        Ok(next)
    }
    /// Local operator convenience, deliberately not part of HTTP.
    pub fn browse(
        &self,
        source: Source,
        limit: usize,
        cursor: Option<&str>,
    ) -> Result<LocalPage<'_>> {
        if !(1..=25).contains(&limit) {
            return Err(Fault::Bounds);
        }
        let selected = match source {
            Source::All => &self.rows[..],
            Source::Builtin => &self.rows[..self.boundary],
            Source::Listing => &self.rows[self.boundary..],
        };
        let stamp = |offset: usize| {
            digest(format!("wao-page-v1:{}:{source:?}:{limit}:{offset}", self.pin).as_bytes())
        };
        let start = if let Some(c) = cursor {
            if c.len() > 80 {
                return Err(Fault::Cursor);
            }
            let (n, token) = c.split_once(':').ok_or(Fault::Cursor)?;
            let n = n.parse::<usize>().map_err(|_| Fault::Cursor)?;
            if n == 0
                || n >= selected.len()
                || n % limit != 0
                || token != stamp(n)
                || !c.starts_with(&format!("{n}:"))
            {
                return Err(Fault::Cursor);
            }
            n
        } else {
            0
        };
        let end = (start + limit).min(selected.len());
        Ok(LocalPage {
            view: "offline_directory",
            revision: self.revision,
            source,
            total: selected.len(),
            sites: selected[start..end].iter().collect(),
            next: (end < selected.len()).then(|| format!("{end}:{}", stamp(end))),
        })
    }
}

/// Compare only this bounded, normalized request subset. Unsupported syntax is
/// a local fault, not a made-up HTTP status or fallback to a different route.
pub fn project(db: Option<&Directory>, request: &Request) -> Result<Response> {
    let target = &request.target;
    if target.len() > 1024 {
        return Err(Fault::Bounds);
    }
    if !target
        .bytes()
        .all(|b| b.is_ascii_graphic() && !b"#\\".contains(&b))
    {
        return Err(Fault::Unsupported);
    }
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != ROOT && !path.starts_with("/api/public/waos/") {
        return Err(Fault::Unsupported);
    }
    // Compare already serialized paths only. Reject characters that URL
    // normalization might expand before applying the 80-character limit.
    if !path
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b"/-_.%~".contains(&b))
    {
        return Err(Fault::Unsupported);
    }
    if path.split('/').any(|s| {
        matches!(
            s.to_ascii_lowercase().as_str(),
            "." | ".." | "%2e" | ".%2e" | "%2e." | "%2e%2e"
        )
    }) {
        return Err(Fault::Unsupported);
    }
    let mut dry = None;
    for term in query.split('&').filter(|s| !s.is_empty()) {
        let (key, value) = term.split_once('=').unwrap_or((term, ""));
        if !matches!(
            key,
            "limit" | "offset" | "page" | "cursor" | "filter" | "status" | "q" | "dryRun"
        ) || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        {
            return Err(Fault::Unsupported);
        }
        if key == "dryRun" && dry.is_none() {
            dry = Some(value)
        }
    }
    if request.method == Method::Options {
        return Ok(reply(204, Value::Null));
    }
    if dry == Some("true") {
        return Ok(reply(
            405,
            json!({"error":{"code":"method_not_allowed","message":"Dry-run is available for POST requests.","docs":"/llms-full.txt#safety"}}),
        ));
    }
    let Some(db) = db else {
        return Ok(reply(
            503,
            json!({"error":{"code":"unavailable","message":"Safety storage is not configured.","docs":"/llms-full.txt#safety"}}),
        ));
    };
    let detail = path.strip_prefix("/api/public/waos/");
    if detail.is_some_and(|s| s.is_empty() || s.contains('/')) {
        return Ok(missing("Public endpoint unavailable."));
    }
    if request.method != Method::Get {
        return Ok(Response {
            status: 405,
            allow: Some("GET"),
            body: json!({"error":{"code":"method_not_allowed","message":"Use GET."}}),
        });
    }
    let Some(site) = detail else {
        return Ok(reply(200, json!({"sites":db.rows})));
    };
    if site.len() > 80 {
        return Ok(reply(
            422,
            json!({"error":{"code":"validation_failed","message":"Correct all invalid fields and retry.",
 "fields":[{"field":"site","rule":"maxLength","message":"site must contain at most 80 characters.","max":80}],"docs":"/llms.txt#contributions"}}),
        ));
    }
    Ok(match db.rows.iter().find(|row| row.id == site) {
        Some(row) => reply(200, json!(row)),
        None => missing("Public WAO not found. Run list_waos."),
    })
}
