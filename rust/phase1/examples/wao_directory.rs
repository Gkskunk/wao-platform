//! A terminal adapter only. No socket, database, URL fetch, or user data source.
#![forbid(unsafe_code)]
use serde_json::json;
use std::{
    io::{self, Read, Write},
    process::ExitCode,
};
use wao_phase1::directory::{project, Directory, Fault, Method, Request, Source, MAX_PACKET};

fn run() -> Result<Vec<u8>, Fault> {
    let anchor = Directory::parse(include_bytes!("../tests/directory.json"))?;
    let args = std::env::args_os()
        .skip(1)
        .take(5)
        .map(|a| a.into_string().map_err(|_| Fault::Usage))
        .collect::<Result<Vec<_>, _>>()?;
    let words: Vec<_> = args.iter().map(String::as_str).collect();
    let (db, arguments) = if let Some(rest) = words.strip_prefix(&["replay"]) {
        let mut packet = Vec::new();
        io::stdin()
            .take((MAX_PACKET + 1) as u64)
            .read_to_end(&mut packet)
            .map_err(|_| Fault::Malformed)?;
        (anchor.replay(&packet)?, rest)
    } else {
        (anchor, words.as_slice())
    };
    let result = match arguments {
        ["export"] if words.len() == 1 => return db.export(),
        [verb, target] if matches!(*verb, "GET" | "HEAD" | "OPTIONS") => {
            let method = match *verb {
                "GET" => Method::Get,
                "HEAD" => Method::Head,
                _ => Method::Options,
            };
            json!(project(
                Some(&db),
                &Request {
                    method,
                    target: target.to_string()
                }
            )?)
        }
        ["browse", scope, limit, rest @ ..] if rest.len() <= 1 => {
            let source = match *scope {
                "all" => Source::All,
                "builtin" => Source::Builtin,
                "listing" => Source::Listing,
                _ => return Err(Fault::Usage),
            };
            json!(db.browse(
                source,
                limit.parse().map_err(|_| Fault::Bounds)?,
                rest.first().copied()
            )?)
        }
        _ => return Err(Fault::Usage),
    };
    serde_json::to_vec(&result).map_err(|_| Fault::Malformed)
}
fn main() -> ExitCode {
    let (mut bytes, code) = match run() {
        Ok(out) => (out, 0),
        Err(e) => (json!({"localError":e}).to_string().into_bytes(), 2),
    };
    bytes.push(b'\n');
    if io::stdout().write_all(&bytes).is_err() {
        return ExitCode::from(3);
    }
    ExitCode::from(code)
}
