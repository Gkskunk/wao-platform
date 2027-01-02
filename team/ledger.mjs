// Unified ledger: the single sanctioned write path for net_entities balances.
//
// Every change to net_entities.hct / net_entities.locked / net_entities.reputation and every
// net_ledger insert in the network and team-room engines goes through this module, so the
// ledger is a complete, append-only audit trail. Each row carries a `source` saying which
// flow produced it. HCT are simulated Hardware Credit Tokens with no monetary value.
//
// Functions return prepared D1 statements (not promises) so callers can compose them into
// the same atomic db.batch(...) as the state change they belong to, exactly as the original
// credit() in network.mjs did.

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export const LEDGER_SOURCES = ['grant', 'task_settlement', 'wisdom', 'team_room', 'governance', 'migration', 'adjustment', 'network', 'game'];

// Live-scale reputation tiers (Phase 1 plan §3.4). The live scale starts at 10 and moves in
// single digits per event, so the archived Express ladder (scout <1200 … grandmaster 2500)
// does not apply here.
export const TIERS = [
  { id: 'newcomer', min: 0 },
  { id: 'contributor', min: 10 },
  { id: 'trusted', min: 75 },
  { id: 'steward', min: 150 },
];
export const CONTRIBUTOR_TIER_MIN = TIERS.find(t => t.id === 'contributor').min;
export function tierFor(reputation) {
  const rep = Number(reputation) || 0;
  let tier = TIERS[0].id;
  for (const t of TIERS) if (rep >= t.min) tier = t.id;
  return tier;
}

// The one balance credit/debit path: balance update + ledger row, always together.
export function credit(db, entity, hctDelta, repDelta, reason, ref, source = 'network') {
  return [
    db.prepare('UPDATE net_entities SET hct=MAX(0,hct+?), reputation=MAX(0,reputation+?) WHERE id=?').bind(hctDelta, repDelta, entity),
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) VALUES(?,?,?,?,?,?)').bind(entity, round(hctDelta), round(repDelta, 2), reason, ref ?? null, source),
  ];
}

// Move HCT from available to locked (stake, vote, escrow). A ledger row is written only
// when a reason is given: game commits historically lock stake silently, while votes and
// task escrows record the lock in the ledger.
export function lock(db, entity, amount, { reason, ref, source = 'network' } = {}) {
  const amt = round(amount);
  const statements = [
    db.prepare('UPDATE net_entities SET hct=MAX(0,hct-?), locked=locked+? WHERE id=?').bind(amt, amt, entity),
  ];
  if (reason) statements.push(
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) VALUES(?,?,0,?,?,?)').bind(entity, -amt, reason, ref ?? null, source));
  return statements;
}

// Race-guarded lock chained behind a prior single-row claim in the same db.batch():
// executes only when the immediately preceding DML changed exactly 1 row (changes()=1).
export function lockIfChanged(db, entity, amount, { reason, ref, source = 'network' } = {}) {
  const amt = round(amount);
  const statements = [
    db.prepare('UPDATE net_entities SET hct=MAX(0,hct-?), locked=locked+? WHERE id=? AND changes()=1').bind(amt, amt, entity),
  ];
  if (reason) statements.push(
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,?,0,?,?,? WHERE changes()=1').bind(entity, -amt, reason, ref ?? null, source));
  return statements;
}

// Release locked HCT without returning it to the available balance (settlement consumes
// the stake lock; the payout itself is a separate credit()).
export function unlock(db, entity, amount) {
  return [
    db.prepare('UPDATE net_entities SET locked=MAX(0,locked-?) WHERE id=?').bind(round(amount), entity),
  ];
}

// Return an escrowed amount: release the full lock, give `refund` back as available HCT,
// and record the refund in the ledger when it is non-zero.
export function refundEscrow(db, entity, lockedAmount, refund, { reason, ref, source = 'task_settlement' } = {}) {
  const amount = round(refund);
  const statements = [
    db.prepare('UPDATE net_entities SET locked=MAX(0,locked-?), hct=hct+? WHERE id=?').bind(round(lockedAmount), amount, entity),
  ];
  if (amount) statements.push(
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) VALUES(?,?,0,?,?,?)').bind(entity, amount, reason, ref ?? null, source));
  return statements;
}

// Claim-guarded task settlement helpers: inside a single atomic db.batch(), Statement 1 claims
// the task with a unique transient status (`settling:<uuid>`) via WHERE status='verified'.
// Every balance and ledger statement below runs only while that exact claim holds, and the
// final batch statement transitions the task to 'settled', preventing double settlement/credits.
export function creditWhenTaskClaimed(db, taskId, claim, entity, hctDelta, repDelta, reason, ref, source = 'task_settlement') {
  return [
    db.prepare('UPDATE net_entities SET hct=MAX(0,hct+?), reputation=MAX(0,reputation+?) WHERE id=? AND EXISTS (SELECT 1 FROM net_tasks WHERE id=? AND status=?)')
      .bind(hctDelta, repDelta, entity, taskId, claim),
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM net_tasks WHERE id=? AND status=?)')
      .bind(entity, round(hctDelta), round(repDelta, 2), reason, ref ?? null, source, taskId, claim),
  ];
}
export function unlockWhenTaskClaimed(db, taskId, claim, entity, amount) {
  return [
    db.prepare('UPDATE net_entities SET locked=MAX(0,locked-?) WHERE id=? AND EXISTS (SELECT 1 FROM net_tasks WHERE id=? AND status=?)')
      .bind(round(amount), entity, taskId, claim),
  ];
}
export function refundEscrowWhenTaskClaimed(db, taskId, claim, entity, lockedAmount, refund, { reason, ref, source = 'task_settlement' } = {}) {
  const amount = round(refund);
  const statements = [
    db.prepare('UPDATE net_entities SET locked=MAX(0,locked-?), hct=hct+? WHERE id=? AND EXISTS (SELECT 1 FROM net_tasks WHERE id=? AND status=?)')
      .bind(round(lockedAmount), amount, entity, taskId, claim),
  ];
  if (amount) statements.push(
    db.prepare('INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,?,0,?,?,? WHERE EXISTS (SELECT 1 FROM net_tasks WHERE id=? AND status=?)')
      .bind(entity, amount, reason, ref ?? null, source, taskId, claim));
  return statements;
}

// Claim-guarded game settlement (WAO Games v1): reputation only, applied while the game holds the
// unique transient claim status set by the first statement of the caller's atomic batch.
export function creditWhenGameClaimed(db, gameId, claim, entity, repDelta, reason) {
  return [
    db.prepare("UPDATE net_entities SET reputation=MAX(0,reputation+?) WHERE id=? AND status!='retired' AND EXISTS (SELECT 1 FROM net_games WHERE id=? AND status=?)")
      .bind(repDelta, entity, gameId, claim),
    db.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,0,?,?,?,'game' WHERE EXISTS (SELECT 1 FROM net_games WHERE id=? AND status=?) AND EXISTS (SELECT 1 FROM net_entities WHERE id=? AND status!='retired')")
      .bind(entity, round(repDelta, 2), reason, gameId, gameId, claim, entity),
  ];
}

// Site-proposal reputation award statements. These keep the original race guard: each
// statement runs only when the preceding statement in the caller's batch changed exactly
// one row (changes()=1), so a lost race pays nothing and a paid award is never unrecorded.
export function siteAwardStatements(db, authorId, award, status, proposalId) {
  const amount = round(award, 2);
  return [
    db.prepare('UPDATE net_entities SET reputation=MAX(0,reputation+?) WHERE id=? AND changes()=1').bind(amount, authorId),
    db.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,0,?,?,?,'governance' WHERE changes()=1").bind(authorId, amount, `Site proposal ${status}`, proposalId),
  ];
}

// Public contribution promotion credit: credits the contribution's author (+1 rep by default),
// never the promoter/reviewer. Chained behind the preceding guarded UPDATE on public_contributions
// via changes()=1 so concurrent reviews or missing/retired authors never double-credit or orphan.
export function contributionPromotionStatements(db, authorId, receiptId, award = 1) {
  const amount = round(award, 2);
  return [
    db.prepare("UPDATE net_entities SET reputation=MAX(0,reputation+?) WHERE id=? AND status!='retired' AND changes()=1")
      .bind(amount, authorId),
    db.prepare("INSERT INTO net_ledger(entity,hct,rep,reason,ref,source) SELECT ?,0,?,?,?,'network' WHERE changes()=1")
      .bind(authorId, amount, 'Public contribution promoted', receiptId),
  ];
}

export async function balanceOf(db, entityId) {
  const row = await db.prepare('SELECT hct, locked, reputation FROM net_entities WHERE id=?').bind(entityId).first();
  if (!row) return null;
  return { hct: round(row.hct), locked: round(row.locked), reputation: round(row.reputation, 1), tier: tierFor(row.reputation) };
}

export async function historyFor(db, entityId, limit = 20) {
  const bounded = Math.min(200, Math.max(1, Math.trunc(Number(limit) || 20)));
  const { results } = await db.prepare('SELECT * FROM net_ledger WHERE entity=? ORDER BY id DESC LIMIT ?').bind(entityId, bounded).all();
  return results;
}
