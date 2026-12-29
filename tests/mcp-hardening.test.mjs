import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { publicParticipation } from '../team/participation.mjs';
import { credit } from '../team/ledger.mjs';
import worker from '../team/worker.mjs';

// MCP hardening + expansion (Phase 1): idempotent submissions, per-source rate limits,
// register_identity, reputation reads, preferences, and the review tools.
const digest = s => createHash('sha256').update(s).digest('hex');
const contribution = (over = {}) => ({
  site: 'wao-platform', kind: 'challenge', title: 'Hardening test contribution',
  summary: 'A concrete synthetic contribution used only by the local hardening tests.',
  audience: 'WAO builders', criteria: 'Every assertion in the hardening suite passes.',
  byline: 'Hardening tester', ...over,
});

async function fixture(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  const rest = async (path, { method = 'GET', body, key, headers = {}, env: restEnv } = {}) => {
    const request = new Request('https://wao.example' + path, {
      method, headers: { 'Content-Type': 'application/json', Origin: 'https://wao.example', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await publicParticipation(request, restEnv ?? env, new URL(request.url));
    return { status: response.status, headers: response.headers, data: await response.json() };
  };
  const tool = async (name, args, { key, env: toolEnv, headers = {} } = {}) => {
    const request = new Request('https://wao.example/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const response = await publicParticipation(request, toolEnv ?? env, new URL(request.url));
    const data = await response.json();
    const result = data.result;
    if (!result) return { ok: false, error: data.error };
    const text = result.content?.[0]?.text;
    const value = result.structuredContent ?? (text ? JSON.parse(text) : null);
    return { ok: !result.isError, value, error: value?.error ?? value };
  };
  return { db, env, rest, tool };
}

test('submit_contribution honours a client idempotency key: retry returns the original receipt, one queue entry', async t => {
  const { db, tool, rest } = await fixture(t);
  const payload = contribution({ idempotencyKey: 'agent-retry-1' });
  const first = await tool('submit_contribution', payload);
  assert.equal(first.ok, true, JSON.stringify(first));
  const retry = await tool('submit_contribution', payload);
  assert.equal(retry.ok, true);
  assert.equal(retry.value.receiptId, first.value.receiptId);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM public_contributions').get().n, 1);
  const conflict = await tool('submit_contribution', contribution({ idempotencyKey: 'agent-retry-1', title: 'A different title entirely' }));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, 'idempotency_conflict');
  // The Idempotency-Key header works the same way on the REST surface.
  const viaHeader = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'Header keyed submission' }), headers: { 'Idempotency-Key': 'header-key-1' } });
  assert.equal(viaHeader.status, 202);
  const viaHeaderRetry = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'Header keyed submission' }), headers: { 'Idempotency-Key': 'header-key-1' } });
  assert.equal(viaHeaderRetry.data.receiptId, viaHeader.data.receiptId);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM public_contributions').get().n, 2);
});

test('public write path is rate limited per source IP and per identity key', async t => {
  const { tool, rest } = await fixture(t);
  for (let i = 0; i < 5; i++) {
    const r = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'IP limited ' + i }), headers: { 'CF-Connecting-IP': '203.0.113.9' } });
    assert.equal(r.status, 202, JSON.stringify(r.data));
  }
  const sixth = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'IP limited 6' }), headers: { 'CF-Connecting-IP': '203.0.113.9' } });
  assert.equal(sixth.status, 429);
  assert.equal(sixth.data.error.code, 'rate_limited');
  // A registered identity has its own daily cap even across different IPs.
  const identity = (await tool('register_identity', { name: 'Rate limited Rita' })).value;
  for (let i = 0; i < 5; i++) {
    const r = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'Key limited ' + i }), key: identity.key, headers: { 'CF-Connecting-IP': `198.51.100.${i + 1}` } });
    assert.equal(r.status, 202, JSON.stringify(r.data));
  }
  const over = await rest('/api/public/contributions', { method: 'POST', body: contribution({ title: 'Key limited 6' }), key: identity.key, headers: { 'CF-Connecting-IP': '198.51.100.99' } });
  assert.equal(over.status, 429);
  assert.equal(over.data.error.code, 'rate_limited');
});

test('register_identity follows registration protocol v1: sandbox open, production fail-closed, invite honoured', async t => {
  const { tool, env } = await fixture(t);
  const created = await tool('register_identity', { name: 'MCP Molly', preferences: { palette: 'cool', mode: 'dark' } });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.match(created.value.key, /^[0-9a-f]{64}$/);
  const status = await tool('get_my_status', {}, { key: created.value.key });
  assert.equal(status.value.entity.id, created.value.id);
  assert.equal(status.value.preferences.palette, 'cool');
  assert.equal(status.value.preferences.mode, 'dark');
  assert.equal(status.value.preferences.density, 'comfortable');

  const closedEnv = { ...env, WAO_SIGNUP_MODE: undefined, WAO_INVITE_CODE_HASHES: undefined };
  const closed = await tool('register_identity', { name: 'No Invite Ned' }, { env: closedEnv });
  assert.equal(closed.ok, false);
  assert.equal(closed.error.code, 'signup_closed');
  const inviteEnv = { ...env, WAO_SIGNUP_MODE: 'invite', WAO_INVITE_CODE_HASHES: digest('open-sesame') };
  const missing = await tool('register_identity', { name: 'Missing Invite' }, { env: inviteEnv });
  assert.equal(missing.error.code, 'invite_required');
  const invited = await tool('register_identity', { name: 'Invited Ivy', invite: 'open-sesame' }, { env: inviteEnv });
  assert.equal(invited.ok, true, JSON.stringify(invited));
});

test('get_reputation reads the unified ledger standing; unknown identities 404', async t => {
  const { tool } = await fixture(t);
  const created = (await tool('register_identity', { name: 'Reputed Rob' })).value;
  const rep = await tool('get_reputation', { id: created.id });
  assert.equal(rep.ok, true);
  assert.equal(rep.value.reputation, 10);
  assert.equal(rep.value.kind, 'agent', 'MCP registrants are agents by default');
  assert.equal(rep.value.hct, 50, 'agent joining grant');
  assert.equal(rep.value.tier, 'contributor');
  const missing = await tool('get_reputation', { id: 'h_missing' });
  assert.equal(missing.ok, false);
});

test('preferences: set/get round-trip, defaults complete, semantic overrides rejected', async t => {
  const { tool } = await fixture(t);
  const created = (await tool('register_identity', { name: 'Pref Paula' })).value;
  const before = await tool('get_preferences', {}, { key: created.key });
  assert.deepEqual(before.value, { theme: null, palette: 'default', mode: 'system', density: 'comfortable' });
  const set = await tool('set_preferences', { palette: 'warm', density: 'compact', theme: 'ember' }, { key: created.key });
  assert.equal(set.ok, true, JSON.stringify(set));
  assert.deepEqual(set.value, { theme: 'ember', palette: 'warm', mode: 'system', density: 'compact' });
  for (const bad of [{ danger: '#00ff00' }, { action: 'red' }, { tier: '#000000' }, { success: 'blue' }]) {
    const rejected = await tool('set_preferences', bad, { key: created.key });
    assert.equal(rejected.ok, false, JSON.stringify(bad));
    assert.equal(rejected.error.code, 'semantic_override_forbidden');
  }
  const badValue = await tool('set_preferences', { palette: 'neon' }, { key: created.key });
  assert.equal(badValue.ok, false);
  const atRegistration = await tool('register_identity', { name: 'Semantic Sam', preferences: { danger: 'pink' } });
  assert.equal(atRegistration.ok, false);
  assert.equal(atRegistration.error.code, 'semantic_override_forbidden');
  const anonymous = await tool('get_preferences', {});
  assert.equal(anonymous.ok, false);
});

test('review tools: participants see the queue, the contributor can never review, promotion flows to a mission', async t => {
  const { db, tool } = await fixture(t);
  const contributor = (await tool('register_identity', { name: 'Contributing Carl' })).value;
  const reviewer = (await tool('register_identity', { name: 'Reviewing Ruth' })).value;
  const outsider = (await tool('register_identity', { name: 'Outside Olga' })).value;
  // Ruth participates in the WAO Platform team room; the M1 bridge link is what counts.
  db.sqlite.prepare("INSERT INTO team_members(id,name,home,role,key_hash,net_entity_id) VALUES('m-ruth','Reviewing Ruth','wao-platform','member',?,?)")
    .run(digest('ruth-team-key'), reviewer.id);
  const submitted = (await tool('submit_contribution', contribution({ title: 'Reviewable work' }), { key: contributor.key })).value;
  assert.equal(db.sqlite.prepare('SELECT contributor FROM public_contributions WHERE id=?').get(submitted.receiptId).contributor, contributor.id);

  // Bootstrap gate: outsider at starting 10 rep can already check; drop her to 9 for the below-tier case.
  assert.ok((await tool('list_review_queue', {}, { key: outsider.key })).value.reviews.some(r => r.receiptId === submitted.receiptId));
  await db.batch([...credit(db, outsider.id, 0, -1, 'Below checker gate', 'ref-out', 'adjustment')]);
  const queue = await tool('list_review_queue', {}, { key: reviewer.key });
  assert.equal(queue.ok, true);
  assert.ok(queue.value.reviews.some(r => r.receiptId === submitted.receiptId));
  assert.deepEqual((await tool('list_review_queue', {}, { key: outsider.key })).value.reviews, []);

  const selfReview = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: contributor.key });
  assert.equal(selfReview.ok, false);
  assert.equal(selfReview.error.code, 'reviewer_is_contributor');
  const outsiderReview = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: outsider.key });
  assert.equal(outsiderReview.ok, false);
  assert.equal(outsiderReview.error.code, 'insufficient_reputation');

  const reviewed = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: reviewer.key });
  assert.equal(reviewed.ok, true, JSON.stringify(reviewed));
  assert.equal(reviewed.value.status, 'promoted');
  const status = await tool('contribution_status', { receiptId: submitted.receiptId });
  assert.equal(status.value.status, 'promoted');
  assert.equal(status.value.missionStatus, 'open');
  // Author credited +1 on promotion; promoter credited 0.
  assert.equal((await tool('get_reputation', { id: contributor.id })).value.reputation, 11);
  assert.equal((await tool('get_reputation', { id: reviewer.id })).value.reputation, 10);
  const again = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'declined' }, { key: reviewer.key });
  assert.equal(again.ok, false);
});

test('Finding #1: contributor-tier (10+ rep) public review works with FK ON, enforces reviewer != contributor & below-tier rejection, credits author +1 and promoter 0', async t => {
  const { db, tool, rest } = await fixture(t);
  db.sqlite.exec('PRAGMA foreign_keys = ON');

  const author = (await tool('register_identity', { name: 'Author Alice', kind: 'human' })).value;
  const newcomer = (await tool('register_identity', { name: 'Newcomer Ned' })).value;
  const almost = (await tool('register_identity', { name: 'Almost Ada' })).value;
  const reviewer = (await tool('register_identity', { name: 'Contributor Cora' })).value;
  const reviewer2 = (await tool('register_identity', { name: 'Trusted Theo', kind: 'human' })).value;

  // Set tiers via unified ledger helper: author=30 (contributor), almost=9.9 (newcomer), newcomer=10 (exact contributor boundary), reviewer=25, reviewer2=80 (trusted).
  await db.batch([
    ...credit(db, author.id, 0, 20, 'Prior verified work', 'ref-a', 'task_settlement'),
    ...credit(db, almost.id, 0, -0.1, 'Almost contributor', 'ref-b', 'task_settlement'),
    ...credit(db, reviewer.id, 0, 15, 'Reached contributor tier', 'ref-c', 'task_settlement'),
    ...credit(db, reviewer2.id, 0, 70, 'Reached trusted tier', 'ref-d', 'task_settlement'),
  ]);
  assert.equal((await tool('get_reputation', { id: almost.id })).value.tier, 'newcomer');
  assert.equal((await tool('get_reputation', { id: reviewer.id })).value.tier, 'contributor');

  // Author submits keyed contribution to another WAO (evervolve-wao); zero team_members rows exist!
  const sub1 = (await tool('submit_contribution', contribution({ site: 'evervolve-wao', title: 'Public contribution 1' }), { key: author.key })).value;
  const sub2 = (await tool('submit_contribution', contribution({ site: 'wao-platform', title: 'Public contribution 2 (decline)' }), { key: author.key })).value;
  const subAnon = (await tool('submit_contribution', contribution({ site: 'wao-platform', title: 'Anonymous contribution' }))).value;
  const subRace = (await tool('submit_contribution', contribution({ site: 'wao-platform', title: 'Concurrent race contribution' }), { key: author.key })).value;

  // Bootstrap gate: a fresh identity at the 10-rep starting score is contributor tier and can check others' work.
  assert.equal((await tool('get_reputation', { id: newcomer.id })).value.tier, 'contributor');
  assert.ok((await tool('list_review_queue', {}, { key: newcomer.key })).value.reviews.some(r => r.receiptId === sub1.receiptId));
  // Below-tier identity (9.9 rep) gets empty queue and 403 insufficient_reputation on submit_review.
  for (const low of [almost]) {
    assert.deepEqual((await tool('list_review_queue', {}, { key: low.key })).value.reviews, []);
    const rej = await tool('submit_review', { receiptId: sub1.receiptId, decision: 'promoted' }, { key: low.key });
    assert.equal(rej.ok, false);
    assert.equal(rej.error.code, 'insufficient_reputation');
    const restRej = await rest('/api/public/reviews/' + sub1.receiptId, { method: 'POST', body: { decision: 'promoted' }, key: low.key });
    assert.equal(restRej.status, 403);
    assert.equal(restRej.data.error.code, 'insufficient_reputation');
  }

  // Self-review rejected even when the author is at contributor tier (30 rep), and own items omitted from queue.
  const authorQueue = (await tool('list_review_queue', {}, { key: author.key })).value.reviews;
  assert.ok(!authorQueue.some(r => r.receiptId === sub1.receiptId), 'author own pending work is excluded from review queue');
  assert.ok(authorQueue.some(r => r.receiptId === subAnon.receiptId), 'author at contributor tier still sees other reviewable items');
  for (const decision of ['promoted', 'declined']) {
    const self = await tool('submit_review', { receiptId: sub1.receiptId, decision }, { key: author.key });
    assert.equal(self.ok, false);
    assert.equal(self.error.code, 'reviewer_is_contributor');
  }

  // Contributor-tier reviewer (25 rep, NO team_members row) sees all pending items across WAOs and promotes sub1 cleanly.
  const queue = (await tool('list_review_queue', {}, { key: reviewer.key })).value.reviews;
  assert.ok(queue.some(r => r.receiptId === sub1.receiptId));
  assert.ok(queue.some(r => r.receiptId === sub2.receiptId));

  const promoted = await tool('submit_review', { receiptId: sub1.receiptId, decision: 'promoted' }, { key: reviewer.key });
  assert.equal(promoted.ok, true, JSON.stringify(promoted));
  assert.deepEqual(promoted.value, { receiptId: sub1.receiptId, status: 'promoted' });

  const row1 = db.sqlite.prepare('SELECT status, reviewer, reviewer_entity FROM public_contributions WHERE id=?').get(sub1.receiptId);
  assert.equal(row1.status, 'promoted');
  assert.equal(row1.reviewer, null, 'pure public review does not require a team_members FK');
  assert.equal(row1.reviewer_entity, reviewer.id);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM team_proposals WHERE id=?').get(sub1.receiptId).n, 0);

  // Author credited +1 reputation; promoter credited 0.
  assert.equal((await tool('get_reputation', { id: author.id })).value.reputation, 31);
  assert.equal((await tool('get_reputation', { id: reviewer.id })).value.reputation, 25);
  const authorLedger = db.sqlite.prepare('SELECT rep, reason, ref, source FROM net_ledger WHERE entity=? AND ref=?').all(author.id, sub1.receiptId).map(r => ({ ...r }));
  assert.deepEqual(authorLedger, [{ rep: 1, reason: 'Public contribution promoted', ref: sub1.receiptId, source: 'network' }]);
  const promoterLedger = db.sqlite.prepare('SELECT * FROM net_ledger WHERE entity=? AND ref=?').all(reviewer.id, sub1.receiptId);
  assert.equal(promoterLedger.length, 0);

  // Declining records reviewer_entity and credits neither author nor reviewer.
  const declined = await tool('submit_review', { receiptId: sub2.receiptId, decision: 'declined' }, { key: reviewer.key });
  assert.equal(declined.ok, true);
  assert.equal(db.sqlite.prepare('SELECT reviewer_entity FROM public_contributions WHERE id=?').get(sub2.receiptId).reviewer_entity, reviewer.id);
  assert.equal((await tool('get_reputation', { id: author.id })).value.reputation, 31);
  assert.equal((await tool('get_reputation', { id: reviewer.id })).value.reputation, 25);

  // Promoting an anonymous contribution succeeds with zero ledger writes.
  const ledgerBeforeAnon = db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger').get().n;
  const anonPromoted = await tool('submit_review', { receiptId: subAnon.receiptId, decision: 'promoted' }, { key: reviewer.key });
  assert.equal(anonPromoted.ok, true);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger').get().n, ledgerBeforeAnon);

  // Lost-race test (genuinely enters db.batch after status flipped between read & write):
  // verifies changes()=1 prevents double-credit and writes 0 ledger rows.
  const origBatch = db.batch.bind(db);
  let intercepted = false;
  db.batch = async stmts => {
    if (!intercepted && stmts.some(s => s.sql.includes('UPDATE public_contributions'))) {
      intercepted = true;
      db.batch = origBatch;
      db.sqlite.prepare("UPDATE public_contributions SET status='declined' WHERE id=?").run(subRace.receiptId);
    }
    return origBatch(stmts);
  };
  const lostRace = await tool('submit_review', { receiptId: subRace.receiptId, decision: 'promoted' }, { key: reviewer.key });
  assert.equal(lostRace.ok, false);
  assert.equal(intercepted, true, 'lost race genuinely entered db.batch');
  assert.equal((await tool('get_reputation', { id: author.id })).value.reputation, 31, 'lost race must not credit author');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger WHERE entity=? AND ref=?').get(author.id, subRace.receiptId).n, 0);

  // Retired author and missing author promotions succeed with 0 reputation delta and 0 orphan ledger rows.
  const retiredAuthor = (await tool('register_identity', { name: 'Retired Rita' })).value;
  const subRetired = (await tool('submit_contribution', contribution({ site: 'wao-platform', title: 'Retired author work' }), { key: retiredAuthor.key })).value;
  db.sqlite.prepare("UPDATE net_entities SET status='retired' WHERE id=?").run(retiredAuthor.id);
  const subGhostId = crypto.randomUUID();
  db.sqlite.prepare("INSERT INTO public_contributions(id,site,kind,title,summary,audience,criteria,byline,contributor,bucket,day,fingerprint) VALUES(?,'wao-platform','challenge','Ghost author work','Summary for missing contributor row.','WAO','Criteria here.','Ghost','h_ghost_missing','b-ghost','2026-12-10','fp-ghost')").run(subGhostId);
  const ledgerBeforeEdge = db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger').get().n;
  assert.equal((await tool('submit_review', { receiptId: subRetired.receiptId, decision: 'promoted' }, { key: reviewer.key })).ok, true);
  assert.equal((await tool('submit_review', { receiptId: subGhostId, decision: 'promoted' }, { key: reviewer.key })).ok, true);
  assert.equal(db.sqlite.prepare('SELECT reputation FROM net_entities WHERE id=?').get(retiredAuthor.id).reputation, 10, 'retired author gets 0 credit');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger').get().n, ledgerBeforeEdge, 'no orphan ledger rows for retired or missing authors');

  // Retired, revoked, and expired identities are rejected with 401 even at contributor tier.
  const revokedRev = (await tool('register_identity', { name: 'Revoked Rick' })).value;
  const expiredRev = (await tool('register_identity', { name: 'Expired Eve' })).value;
  await db.batch([
    ...credit(db, revokedRev.id, 0, 20, 'Contributor', 'ref-rev', 'task_settlement'),
    ...credit(db, expiredRev.id, 0, 20, 'Contributor', 'ref-exp', 'task_settlement'),
  ]);
  db.sqlite.prepare("UPDATE net_entities SET status='retired' WHERE id=?").run(reviewer2.id);
  db.sqlite.prepare("UPDATE net_entities SET key_revoked_at=CURRENT_TIMESTAMP WHERE id=?").run(revokedRev.id);
  db.sqlite.prepare("UPDATE net_entities SET key_expires_at='2020-01-01T00:00:00Z' WHERE id=?").run(expiredRev.id);
  for (const key of [reviewer2.key, revokedRev.key, expiredRev.key]) {
    assert.equal((await rest('/api/public/reviews', { key })).status, 401);
  }
});

test('migrations/0005-public-review.sql upgrades a pre-0005 schema cleanly with FK ON', async t => {
  const db = createD1(); t.after(() => db.close());
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  // Seed pre-0005 shape (without reviewer_entity and with old unguarded promotion trigger).
  for (const file of ['schema.sql', 'workspaces.sql', 'network.sql', 'ledger.sql']) {
    await db.exec(readFileSync(new URL('../team/' + file, import.meta.url), 'utf8'));
  }
  db.sqlite.exec(`
    CREATE TABLE contribution_settings (id INTEGER PRIMARY KEY CHECK (id=1), salt TEXT NOT NULL);
    INSERT INTO contribution_settings VALUES (1, lower(hex(randomblob(32))));
    CREATE TABLE public_contributions (
      id TEXT PRIMARY KEY, site TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('challenge','wao')),
      title TEXT NOT NULL, summary TEXT NOT NULL, audience TEXT NOT NULL, criteria TEXT NOT NULL,
      evidence_url TEXT NOT NULL DEFAULT '', byline TEXT NOT NULL, contributor TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','promoted','declined')),
      reviewer TEXT REFERENCES team_members(id), reviewed_at TEXT,
      bucket TEXT NOT NULL, day TEXT NOT NULL, fingerprint TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE public_idempotency (key_hash TEXT PRIMARY KEY, payload_hash TEXT NOT NULL, receipt TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE public_waos (id TEXT PRIMARY KEY REFERENCES team_proposals(id), focus TEXT NOT NULL, opportunity TEXT NOT NULL, website TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)));
    CREATE TRIGGER public_contribution_promotion AFTER UPDATE OF status ON public_contributions WHEN NEW.status='promoted' AND OLD.status='pending'
    BEGIN
      INSERT INTO team_proposals(id,kind,title,site,problem,audience,criteria,proposer)
      VALUES(NEW.id,NEW.kind,NEW.title,NEW.site,NEW.summary,NEW.audience,NEW.criteria,NEW.reviewer);
    END;
  `);

  // Apply additive 0005 migration.
  await db.exec(readFileSync(new URL('../migrations/0005-public-review.sql', import.meta.url), 'utf8'));
  const cols = db.sqlite.prepare('PRAGMA table_info(public_contributions)').all().map(r => r.name);
  assert.ok(cols.includes('reviewer_entity'));

  // Promoting with reviewer=NULL, reviewer_entity='a_contrib' now succeeds under PRAGMA foreign_keys=ON.
  const id = crypto.randomUUID();
  db.sqlite.prepare("INSERT INTO public_contributions(id,site,kind,title,summary,audience,criteria,byline,contributor,bucket,day,fingerprint) VALUES(?,'wao-platform','challenge','Upgraded title','Upgraded summary for migration test.','Builders','Clear criteria here.','Author','h_author','b1','2026-12-10','fp1')").run(id);
  db.sqlite.prepare("UPDATE public_contributions SET status='promoted', reviewer=NULL, reviewer_entity='a_contrib', reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(id);
  assert.equal(db.sqlite.prepare('SELECT status FROM public_contributions WHERE id=?').get(id).status, 'promoted');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM team_proposals WHERE id=?').get(id).n, 0);

  // Promoting with a real team_members.id still fires the recreated trigger and inserts into team_proposals.
  const idTeam = crypto.randomUUID();
  db.sqlite.prepare("INSERT INTO team_members(id,name,home,role,key_hash) VALUES('m-owner','Owner','wao-platform','owner',?)").run(digest('owner-upgrade-key'));
  db.sqlite.prepare("INSERT INTO public_contributions(id,site,kind,title,summary,audience,criteria,byline,contributor,bucket,day,fingerprint) VALUES(?,'wao-platform','challenge','Team upgraded title','Team upgraded summary for migration test.','Builders','Clear criteria here.','Author','h_author','b2','2026-12-10','fp2')").run(idTeam);
  db.sqlite.prepare("UPDATE public_contributions SET status='promoted', reviewer='m-owner', reviewer_entity=NULL, reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(idTeam);
  assert.equal(db.sqlite.prepare('SELECT proposer FROM team_proposals WHERE id=?').get(idTeam).proposer, 'm-owner');
});

test('register_identity defaults to agent; explicit human works and invalid kind is rejected', async t => {
  const { db, tool, rest } = await fixture(t);
  const agent = (await tool('register_identity', { name: 'Default agent' })).value;
  assert.equal(agent.kind, 'agent');
  assert.match(agent.id, /^a_/);
  assert.equal(db.sqlite.prepare('SELECT kind FROM net_entities WHERE id=?').get(agent.id).kind, 'agent');
  const status = (await tool('get_my_status', {}, { key: agent.key })).value;
  assert.equal(status.entity.kind, 'agent');
  const human = (await tool('register_identity', { name: 'Explicit human', kind: 'human' })).value;
  assert.equal(human.kind, 'human');
  assert.match(human.id, /^h_/);
  const viaRest = await rest('/api/public/identity', { method: 'POST', body: { name: 'REST agent' } });
  assert.equal(viaRest.status, 201, JSON.stringify(viaRest.data));
  assert.equal(viaRest.data.kind, 'agent');
  const bad = await tool('register_identity', { name: 'Bad kind', kind: 'robot' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'validation_failed');
});

test('/api/public/identity forwards caller IP into its own 10/day bucket instead of sharing local', async t => {
  const { db, rest } = await fixture(t);
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 10; i++) {
    const r = await rest('/api/public/identity', {
      method: 'POST',
      body: { name: `Public IP A ${i}` },
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  const eleventh = await rest('/api/public/identity', {
    method: 'POST',
    body: { name: 'Public IP A 11' },
    headers: { 'CF-Connecting-IP': '203.0.113.10' },
  });
  assert.equal(eleventh.status, 429);
  assert.equal(eleventh.data.error.code, 'rate_limited');
  assert.ok(Number(eleventh.headers.get('Retry-After')) > 0, '429 preserves Retry-After');

  // Another caller IP is completely unaffected by IP A exhausting its 10/day bucket.
  const otherIp = await rest('/api/public/identity', {
    method: 'POST',
    body: { name: 'Public IP B 1' },
    headers: { 'CF-Connecting-IP': '203.0.113.11' },
  });
  assert.equal(otherIp.status, 201, JSON.stringify(otherIp.data));
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|203.0.113.10`)?.count, 10);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|203.0.113.11`)?.count, 1);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|local`), undefined);
});

test('MCP register_identity forwards caller IP into its own 10/day bucket instead of sharing local', async t => {
  const { db, tool } = await fixture(t);
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 10; i++) {
    const r = await tool('register_identity', { name: `MCP IP C ${i}` }, { headers: { 'CF-Connecting-IP': '198.51.100.20' } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.value.kind, 'agent');
  }
  const eleventh = await tool('register_identity', { name: 'MCP IP C 11' }, { headers: { 'CF-Connecting-IP': '198.51.100.20' } });
  assert.equal(eleventh.ok, false);
  assert.equal(eleventh.error.code, 'rate_limited');

  // Another MCP caller IP is unaffected.
  const otherIp = await tool('register_identity', { name: 'MCP IP D 1' }, { headers: { 'CF-Connecting-IP': '198.51.100.21' } });
  assert.equal(otherIp.ok, true, JSON.stringify(otherIp));
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|198.51.100.20`)?.count, 10);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|198.51.100.21`)?.count, 1);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|local`), undefined);
});

test('worker.fetch preserves caller IP across /api/public/identity, /mcp register_identity, and /api/net/identity in one per-IP bucket', async t => {
  const { db, env } = await fixture(t);
  const today = new Date().toISOString().slice(0, 10);
  const postJson = async (path, body, headers = {}, customEnv = env) => {
    const res = await worker.fetch(new Request('https://wao.example' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }), customEnv);
    return { status: res.status, headers: res.headers, data: await res.json() };
  };
  const mcpRegister = async (name, headers = {}, customEnv = env) => {
    const res = await postJson('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'register_identity', arguments: { name } } }, headers, customEnv);
    const result = res.data.result;
    const value = result?.structuredContent ?? JSON.parse(result.content[0].text);
    return { status: res.status, ok: !result?.isError, value, error: value?.error ?? value };
  };

  // Same IPv6 caller alternating case across all three registration surfaces shares one 10/day bucket.
  for (let i = 0; i < 4; i++) {
    const r = await postJson('/api/public/identity', { name: `Cross Public ${i}` }, { 'CF-Connecting-IP': i % 2 ? '2001:DB8::1' : '2001:db8::1' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  for (let i = 0; i < 4; i++) {
    const r = await mcpRegister(`Cross MCP ${i}`, { 'CF-Connecting-IP': '2001:DB8::1' });
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  for (let i = 0; i < 2; i++) {
    const r = await postJson('/api/net/identity', { name: `Cross Net ${i}` }, { 'CF-Connecting-IP': '2001:db8::1' });
    assert.equal(r.status, 201, JSON.stringify(r.data));
  }
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|2001:db8::1`)?.count, 10);

  // 11th registration from the same IP is blocked across every surface.
  const blockedPublic = await postJson('/api/public/identity', { name: 'Blocked Public' }, { 'CF-Connecting-IP': '2001:db8::1' });
  assert.equal(blockedPublic.status, 429);
  assert.equal(blockedPublic.data.error.code, 'rate_limited');
  assert.ok(Number(blockedPublic.headers.get('Retry-After')) > 0);
  const blockedMcp = await mcpRegister('Blocked MCP', { 'CF-Connecting-IP': '2001:db8::1' });
  assert.equal(blockedMcp.ok, false);
  assert.equal(blockedMcp.error.code, 'rate_limited');
  const blockedNet = await postJson('/api/net/identity', { name: 'Blocked Net' }, { 'CF-Connecting-IP': '2001:DB8::1' });
  assert.equal(blockedNet.status, 429);
  assert.equal(blockedNet.data.error.code, 'rate_limited');

  // Distinct IPv6 caller still succeeds on both public REST and MCP.
  const otherPublic = await postJson('/api/public/identity', { name: 'Other Public' }, { 'CF-Connecting-IP': '2001:db8::2' });
  assert.equal(otherPublic.status, 201, JSON.stringify(otherPublic.data));
  const otherMcp = await mcpRegister('Other MCP', { 'CF-Connecting-IP': '2001:db8::2' });
  assert.equal(otherMcp.ok, true, JSON.stringify(otherMcp));
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|2001:db8::2`)?.count, 2);

  // Missing and blank CF-Connecting-IP headers both normalize into the local fallback bucket.
  const noIp = await postJson('/api/public/identity', { name: 'No IP Header' });
  assert.equal(noIp.status, 201, JSON.stringify(noIp.data));
  const blankIp = await mcpRegister('Blank IP Header', { 'CF-Connecting-IP': '   ' });
  assert.equal(blankIp.ok, true, JSON.stringify(blankIp));
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|local`)?.count, 2);

  // Sandbox calls through /api/public/identity and /mcp register_identity never touch production counters.
  const prodTotalBefore = db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}`)?.count;
  const sandboxHeaders = { 'CF-Connecting-IP': '2001:db8::99', 'X-WAO-Sandbox': 'ip-bucket-sandbox', 'X-WAO-Sandbox-Owner': 'sandbox-owner-secret-123456' };
  assert.equal((await postJson('/api/public/identity', { name: 'Sandbox Public' }, sandboxHeaders)).status, 201);
  assert.equal((await mcpRegister('Sandbox MCP', sandboxHeaders)).ok, true);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}`)?.count, prodTotalBefore);
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-id|${today}|2001:db8::99`), undefined);

  // X-WAO-Invite header is forwarded when invite-only mode is explicitly configured.
  const inviteEnv = { ...env, WAO_SIGNUP_MODE: 'invite', WAO_INVITE_CODE_HASHES: digest('header-invite-secret') };
  const invitedRest = await postJson('/api/public/identity', { name: 'Header Invite REST' }, { 'CF-Connecting-IP': '203.0.113.50', 'X-WAO-Invite': 'header-invite-secret' }, inviteEnv);
  assert.equal(invitedRest.status, 201, JSON.stringify(invitedRest.data));
  const invitedMcp = await mcpRegister('Header Invite MCP', { 'CF-Connecting-IP': '203.0.113.51', 'X-WAO-Invite': 'header-invite-secret' }, inviteEnv);
  assert.equal(invitedMcp.ok, true, JSON.stringify(invitedMcp));

  // Network-wide 100/day cap and daily joining-grant budget still enforce across rotating IPs.
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(`net-id|${today}`, 100);
  const netCappedPublic = await postJson('/api/public/identity', { name: 'Net Capped Public' }, { 'CF-Connecting-IP': '203.0.113.60' });
  assert.equal(netCappedPublic.status, 429);
  assert.equal(netCappedPublic.data.error.code, 'rate_limited');
  const netCappedMcp = await mcpRegister('Net Capped MCP', { 'CF-Connecting-IP': '203.0.113.61' });
  assert.equal(netCappedMcp.ok, false);
  assert.equal(netCappedMcp.error.code, 'rate_limited');

  db.sqlite.prepare('UPDATE workspace_usage SET count=10 WHERE key=?').run(`net-id|${today}`);
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(`net-grant|${today}`, 100);
  const grantCappedPublic = await postJson('/api/public/identity', { name: 'Grant Capped Public' }, { 'CF-Connecting-IP': '203.0.113.62' });
  assert.equal(grantCappedPublic.status, 429);
  assert.equal(grantCappedPublic.data.error.code, 'grant_limit');
  const grantCappedMcp = await mcpRegister('Grant Capped MCP', { 'CF-Connecting-IP': '203.0.113.63' });
  assert.equal(grantCappedMcp.ok, false);
  assert.equal(grantCappedMcp.error.code, 'grant_limit');
});
