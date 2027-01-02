use crate::Error;
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, deny_unknown_fields)]
pub struct Declaration {
    pub seeking: Vec<Item>,
    pub offering: Vec<Item>,
    pub stakes: Option<String>,
}
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, deny_unknown_fields)]
pub struct Item {
    pub text: String,
    pub tags: Vec<String>,
    pub stake: Option<String>,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Normalized {
    seeking: Vec<Entry>,
    offering: Vec<Entry>,
    stakes: Option<String>,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
struct Entry {
    id: String,
    text: String,
    tags: Vec<String>,
    stake: Option<String>,
}
fn tag(raw: &str) -> String {
    let mut s = String::new();
    for c in raw.to_lowercase().trim().chars() {
        if c.is_ascii_alphanumeric() {
            s.push(c)
        } else if (c.is_whitespace() || "-_/.".contains(c)) && !s.is_empty() && !s.ends_with('-') {
            s.push('-')
        }
    }
    s.trim_end_matches('-').chars().take(32).collect()
}
fn clip(s: &str, n: usize) -> Option<String> {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut left = n;
    let v: String = s
        .chars()
        .take_while(|c| {
            if c.len_utf16() > left {
                return false;
            }
            left -= c.len_utf16();
            true
        })
        .collect();
    (!v.is_empty()).then_some(v)
}
fn items(raw: &[Item], prefix: char) -> Result<Vec<Entry>, Error> {
    if raw.len() > 8 {
        return Err(Error::InvalidIntent);
    }
    raw.iter()
        .enumerate()
        .map(|(i, it)| {
            if it.tags.len() > 64
                || it.tags.iter().any(|t| t.len() > 512)
                || it.text.len() > 4096
                || it.stake.as_ref().is_some_and(|s| s.len() > 1024)
            {
                return Err(Error::InvalidIntent);
            }
            let text = clip(&it.text, 300)
                .filter(|s| s.encode_utf16().count() >= 3)
                .ok_or(Error::InvalidIntent)?;
            let mut tags = vec![];
            for t in &it.tags {
                let t = tag(t);
                if !t.is_empty() && !tags.contains(&t) {
                    tags.push(t)
                }
                if tags.len() == 8 {
                    break;
                }
            }
            Ok(Entry {
                id: format!("{prefix}{}", i + 1),
                text,
                tags,
                stake: it.stake.as_deref().and_then(|s| clip(s, 200)),
            })
        })
        .collect()
}
impl Declaration {
    pub fn normalize(&self) -> Result<Normalized, Error> {
        // Keep clipping portable: never produce half a UTF-16 surrogate.
        let supported = |s: &str| {
            s.chars()
                .all(|c| c.len_utf16() == 1 && !matches!(c, '\u{85}' | '\u{feff}'))
        };
        if !self.stakes.as_deref().is_none_or(supported)
            || self.seeking.iter().chain(&self.offering).any(|i| {
                !supported(&i.text)
                    || !i.stake.as_deref().is_none_or(supported)
                    || i.tags.iter().any(|t| !t.is_ascii())
            })
        {
            return Err(Error::Unsupported);
        }
        if self.seeking.is_empty() && self.offering.is_empty()
            || self.stakes.as_ref().is_some_and(|s| s.len() > 2048)
        {
            return Err(Error::InvalidIntent);
        }
        Ok(Normalized {
            seeking: items(&self.seeking, 's')?,
            offering: items(&self.offering, 'o')?,
            stakes: self.stakes.as_deref().and_then(|s| clip(s, 500)),
        })
    }
}
impl Normalized {
    /// Deterministic v1 opportunity ranking. Scores are not reputation.
    pub fn matches(&self, other: &Self) -> Vec<Overlap> {
        let mut out = vec![];
        for (relation, a, b) in [
            ("host_offers_guest_seeks", &self.offering, &other.seeking),
            ("guest_offers_host_seeks", &self.seeking, &other.offering),
            ("shared_seeking", &self.seeking, &other.seeking),
        ] {
            for x in a {
                for y in b {
                    let mut common: Vec<_> = x
                        .tags
                        .iter()
                        .filter(|t| y.tags.contains(t))
                        .cloned()
                        .collect();
                    common.sort();
                    let a = keywords(x);
                    let b = keywords(y);
                    let words: Vec<_> = a.intersection(&b).cloned().collect();
                    if !common.is_empty() || !words.is_empty() {
                        let kw = dice(words.len(), a.len(), b.len());
                        let similarity = if x.tags.is_empty() || y.tags.is_empty() {
                            kw
                        } else {
                            0.6 * dice(common.len(), x.tags.len(), y.tags.len()) + 0.4 * kw
                        };
                        let weight = if relation == "shared_seeking" {
                            0.6
                        } else {
                            1.0
                        };
                        let bonus = match (
                            self.stakes.is_some() || x.stake.is_some(),
                            other.stakes.is_some() || y.stake.is_some(),
                        ) {
                            (true, true) => 5.0,
                            (false, false) => 0.0,
                            _ => 2.0,
                        };
                        let score = ((95.0 * weight * similarity + weight * bonus) * 100.0_f64)
                            .round()
                            / 100.0;
                        let pair_id = if relation == "guest_offers_host_seeks" {
                            format!("guest:{}<->host:{}", y.id, x.id)
                        } else {
                            format!("host:{}<->guest:{}", x.id, y.id)
                        };
                        out.push(Overlap {
                            pair_id,
                            score,
                            keywords: words,
                            relation,
                            host: x.id.clone(),
                            guest: y.id.clone(),
                            tags: common,
                        })
                    }
                }
            }
        }
        out.sort_by(|a, b| {
            b.score
                .total_cmp(&a.score)
                .then_with(|| {
                    (a.relation == "shared_seeking").cmp(&(b.relation == "shared_seeking"))
                })
                .then_with(|| b.tags.len().cmp(&a.tags.len()))
                .then_with(|| b.keywords.len().cmp(&a.keywords.len()))
                .then_with(|| a.pair_id.cmp(&b.pair_id))
        });
        out
    }
}
#[derive(Debug, Serialize)]
pub struct Overlap {
    pub score: f64,
    pub pair_id: String,
    pub keywords: Vec<String>,
    pub relation: &'static str,
    pub host: String,
    pub guest: String,
    pub tags: Vec<String>,
}
fn dice(shared: usize, a: usize, b: usize) -> f64 {
    if a == 0 || b == 0 {
        0.0
    } else {
        (2 * shared) as f64 / (a + b) as f64
    }
}
fn keywords(item: &Entry) -> std::collections::BTreeSet<String> {
    const STOP:&str="a an and are as at be been being but by can could did do does for from had has have how if in into is it its just may me might more most must my no not of on onto or our out over should so some than that the their them then there these they this those to under up us very was we were what when where which who why will with would you your about all any also";
    let useful = |w: &str| w.len() >= 2 && !STOP.split_ascii_whitespace().any(|s| s == w);
    let mut out = std::collections::BTreeSet::new();
    for s in std::iter::once(&item.text).chain(&item.tags) {
        for raw in s
            .to_lowercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|s| useful(s))
        {
            let word = if raw.len() >= 5 && raw.ends_with("ies") {
                format!("{}y", &raw[..raw.len() - 3])
            } else if raw.len() >= 4
                && raw.ends_with('s')
                && !["ss", "us", "is"].iter().any(|s| raw.ends_with(s))
            {
                raw[..raw.len() - 1].to_owned()
            } else {
                raw.to_owned()
            };
            if useful(&word) {
                out.insert(word);
            }
        }
    }
    out
}
impl Normalized {
    /// Field order is part of team/intentions.mjs canonicalDeclarationJson v1.
    pub fn canonical(&self, game: &str, identity: &str) -> Result<String, Error> {
        if [game, identity]
            .iter()
            .any(|s| s.is_empty() || s.len() > 120)
        {
            return Err(Error::Unsupported);
        }
        #[derive(Serialize)]
        struct Bound<'a> {
            v: u8,
            game: &'a str,
            identity: &'a str,
            seeking: &'a [Entry],
            offering: &'a [Entry],
            stakes: &'a Option<String>,
        }
        serde_json::to_string(&Bound {
            v: 1,
            game,
            identity,
            seeking: &self.seeking,
            offering: &self.offering,
            stakes: &self.stakes,
        })
        .map_err(|_| Error::Unsupported)
    }
    pub fn commitment(&self, game: &str, identity: &str) -> Result<String, Error> {
        Ok(crate::digest(self.canonical(game, identity)?.as_bytes()))
    }
    pub fn verifies(&self, game: &str, identity: &str, claim: &str) -> bool {
        claim.len() == 64
            && self
                .commitment(game, identity)
                .is_ok_and(|expected| expected == claim)
    }
}
