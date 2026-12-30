// JS control for the Rust D1 probe: same statements through the JS D1 binding, local only.
export default {
  async fetch(request, env) {
    const db = env.TEAM_DB;
    await db.batch([
      db.prepare("CREATE TABLE IF NOT EXISTS rust_spike_claims (id TEXT PRIMARY KEY, state TEXT NOT NULL)"),
      db.prepare("CREATE TABLE IF NOT EXISTS rust_spike_log (n INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL)"),
      db.prepare("DELETE FROM rust_spike_claims"),
      db.prepare("DELETE FROM rust_spike_log"),
      db.prepare("INSERT INTO rust_spike_claims VALUES ('c1','open'), ('c2','open')"),
    ]);
    const meta = r => ({ changes: r.meta?.changes });
    const a = await db.batch([
      db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='c1' AND state='open'"),
      db.prepare("INSERT INTO rust_spike_log(label) SELECT 'A-guarded-after-won-claim' WHERE changes()=1"),
      db.prepare("SELECT changes() AS changes_after_guard"),
    ]);
    const b = await db.batch([
      db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='c1' AND state='open'"),
      db.prepare("INSERT INTO rust_spike_log(label) SELECT 'B-guarded-after-lost-claim' WHERE changes()=1"),
    ]);
    const c = await db.batch([
      db.prepare("UPDATE rust_spike_claims SET state='claimed' WHERE id='no-such-claim' AND state='open'"),
      db.prepare("UPDATE net_entities SET hct=MAX(0,hct-1), locked=locked+1 WHERE id='h_maya' AND changes()=1"),
      db.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT 'h_maya',-1,0,'rust spike guard test',NULL,'network' WHERE changes()=1"),
    ]);
    const before = (await db.prepare("SELECT COUNT(*) AS n FROM rust_spike_log").first()).n;
    let dErr = null;
    try {
      await db.batch([
        db.prepare("INSERT INTO rust_spike_log(label) VALUES ('D-should-roll-back')"),
        db.prepare("INSERT INTO rust_spike_claims VALUES ('c1','dup')"),
      ]);
    } catch (e) { dErr = String(e.message || e); }
    const after = (await db.prepare("SELECT COUNT(*) AS n FROM rust_spike_log").first()).n;
    const log = (await db.prepare("SELECT label FROM rust_spike_log ORDER BY n").all()).results;
    const maya = await db.prepare("SELECT hct, locked FROM net_entities WHERE id='h_maya'").first();
    return Response.json({
      A_won_claim: a.map(meta), A_select_changes: a[2].results,
      B_lost_claim: b.map(meta), C_lost_claim_ledger_guard: c.map(meta),
      D_rollback: { batch_failed: dErr !== null, error: dErr, log_rows_before: before, log_rows_after: after },
      log, h_maya_balance: maya,
    });
  }
};
