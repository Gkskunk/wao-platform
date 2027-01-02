//! Fixed synthetic corpus only. No filenames, URLs, storage or credentials.
use std::io::{self, Read, Write};
use wao_phase1::tasks::{Snapshot, MAX_BYTES};
fn run() -> Option<Vec<u8>> {
    let baseline = Snapshot::parse(include_bytes!("../tests/tasks.json")).ok()?;
    let args: Vec<_> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [cmd] if cmd == "export" => baseline.export().ok(),
        [cmd] if cmd == "replay" => {
            let mut buf = Vec::new();
            io::stdin()
                .take((MAX_BYTES + 257) as u64)
                .read_to_end(&mut buf)
                .ok()?;
            let replay = baseline.replay(&buf).ok()?;
            serde_json::to_vec(&replay.list()).ok()
        }
        [cmd] if cmd == "list" => serde_json::to_vec(&baseline.list()).ok(),
        [cmd, id] if cmd == "detail" => serde_json::to_vec(&baseline.detail(id).ok()?).ok(),
        _ => None,
    }
}
fn main() {
    if let Some(bytes) = run() {
        if io::stdout().write_all(&bytes).is_ok() {
            return;
        }
    }
    eprintln!("Rejected fixture or usage: task_dry_run list | detail ID | export | replay");
    std::process::exit(2)
}
