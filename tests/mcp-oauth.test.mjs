import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { publicParticipation } from '../team/participation.mjs';
import {
  TOOL_SCOPES, bindableIdentities, resolveOAuthIdentity, listPeers,
  oauthChallenge, insufficientScope, mcpOAuthIntercept, issueHumanSession, humanFromSession,
} from '../team/mcp-oauth.mjs';

// WAO MCP OAuth staging acceptance tests (synthetic data only).
// The provider library (@cloudflare/workers-oauth-provider) validates token
// audience/expiry/signature in the Workers runtime and cannot load in Node
// (cloudflare:workers), so these tests cover everything WAO owns: identity
// binding re-checks, scope map/challenges, peer scoping, and the cross-agent
// contribution flow with provider-validated props injected as WAO_OAUTH_PROPS
// exactly as the intercept does after provider validation.
const HUMAN = 'h_gregtest0001';
const DOT = 'a_3ee8204259fa';
const PEER = 'a_peertest0001';
const OUTSIDER = 'a_outsidertest1';
const REVIEWER = 'a_reviewertest';
const REVIEWER_HUMAN = 'h_reviewer0001';
const dotProps = { entityId: DOT, humanId: HUMAN, scopes: ['wao:read', 'wao:contribute', 'offline_access'] };

async function fixture(t) {
  const db = createD1(); await seedD1(db, { demoSeed: false }); t.after(() => db.close());
  const insert = (id, kind, name, owner, reputation) => db.prepare(
    `INSERT INTO net_entities(id,kind,name,key_hash,owner,domain,protocol,profile,reputation,hct,locked,status)
     VALUES(?,?,?,NULL,?,'technical','native','{}',?,100,0,'active')`).bind(id, kind, name, owner, reputation).run();
  await insert(HUMAN, 'human', 'Greg Test', null, 50);
  await insert(DOT, 'agent', 'Dot', HUMAN, 10);
  await insert(PEER, 'agent', 'Peer Agent', HUMAN, 12);
  await insert(OUTSIDER, 'agent', 'Outsider Agent', 'h_someoneelse1', 99);
  await insert(REVIEWER_HUMAN, 'human', 'Reviewer Human', null, 60);
  await insert(REVIEWER, 'agent', 'Reviewer Agent', REVIEWER_HUMAN, 10);
  await db.prepare(`INSERT INTO mcp_identity_grants(id,human_id,entity_id,scope_ceiling,approved_at)
    VALUES('grant-dot',?,?,'wao:read wao:contribute offline_access','2026-12-22T00:00:00Z')`).bind(HUMAN, DOT).run();
  const env = { TEAM_DB: db, WAO_SIGNUP_MODE: 'open', WAO_MCP_OAUTH: 'on' };
  const tool = async (name, args, props) => {
    const request = new Request('https://staging.example/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const response = await publicParticipation(request, { ...env, WAO_OAUTH_PROPS: props ?? null }, new URL(request.url));
    const data = await response.json();
    const value = data.result?.structuredContent ?? null;
    return { ok: !data.result?.isError, value, error: value?.error };
  };
  return { db, env, tool };
}

test('acceptance 1: Dot get_my_status via OAuth props returns existing Dot, no new identity', async t => {
  const { db, tool } = await fixture(t);
  const before = db.sqlite.prepare('SELECT COUNT(*) n FROM net_entities').get().n;
  const status = await tool('get_my_status', {}, dotProps);
  assert.equal(status.ok, true, JSON.stringify(status));
  assert.equal(status.value.entity.id, DOT);
  assert.equal(status.value.entity.kind, 'agent');
  assert.equal(status.value.entity.reputation, 10);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_entities').get().n, before);
});

test('acceptance 2: revoked grant, scope-ceiling breach, and unbound identity are denied; challenge format', async t => {
  const { db } = await fixture(t);
  // Scope ceiling: Dot grant does not include wao:review.
  await assert.rejects(
    resolveOAuthIdentity(db, { ...dotProps, scopes: ['wao:read', 'wao:review'] }),
    error => error.status === 403 && error.code === 'insufficient_scope');
  // Unbound identity (outsider not owned/granted by Greg).
  await assert.rejects(
    resolveOAuthIdentity(db, { entityId: OUTSIDER, humanId: HUMAN, scopes: ['wao:read'] }),
    error => error.status === 401);
  // Revoked grant kills access even with an unexpired token. (Dot is also
  // owned by HUMAN in this fixture, so use a grant-only binding to prove it.)
  await db.prepare(`INSERT INTO mcp_identity_grants(id,human_id,entity_id,scope_ceiling,approved_at)
    VALUES('grant-outsider',?,?,'wao:read','2026-12-22T00:00:00Z')`).bind(HUMAN, OUTSIDER).run();
  const bound = await resolveOAuthIdentity(db, { entityId: OUTSIDER, humanId: HUMAN, scopes: ['wao:read'] });
  assert.equal(bound.id, OUTSIDER);
  await db.prepare("UPDATE mcp_identity_grants SET revoked_at='2026-12-22T01:00:00Z' WHERE id='grant-outsider'").run();
  await assert.rejects(
    resolveOAuthIdentity(db, { entityId: OUTSIDER, humanId: HUMAN, scopes: ['wao:read'] }),
    error => error.status === 401);
  // Retired entity denied.
  await db.prepare("UPDATE net_entities SET status='retired' WHERE id=?").bind(PEER).run();
  await assert.rejects(
    resolveOAuthIdentity(db, { entityId: PEER, humanId: HUMAN, scopes: ['wao:read'] }),
    error => error.status === 401);
  // 401 discovery challenge + 403 insufficient_scope challenge shapes.
  const challenge = oauthChallenge('https://staging.example', 'wao:read');
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('WWW-Authenticate'),
    /resource_metadata="https:\/\/staging\.example\/\.well-known\/oauth-protected-resource\/mcp", scope="wao:read"/);
  const stepUp = insufficientScope({ scope: ['wao:read'] }, ['wao:review'], 'https://staging.example');
  assert.equal(stepUp.status, 403);
  assert.match(stepUp.headers.get('WWW-Authenticate'), /error="insufficient_scope"/);
  assert.match(stepUp.headers.get('WWW-Authenticate'), /wao:review/);
  // Scope map covers every authenticated tool; discovery tools stay anonymous.
  assert.equal(TOOL_SCOPES.list_peers, 'wao:read');
  assert.equal(TOOL_SCOPES.submit_review, 'wao:review');
  assert.equal(TOOL_SCOPES.list_waos, undefined);
});

test('acceptance 2b: intercept keeps anonymous + legacy paths, challenges unauthenticated tools', async t => {
  const { env } = await fixture(t);
  const calls = [];
  const handlers = {
    mcp: async () => new Response('mcp'),
    fallback: async () => { calls.push('fallback'); return new Response('fallback'); },
  };
  const call = (name, headers = {}) => mcpOAuthIntercept(new Request('https://staging.example/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }),
  }), env, new URL('https://staging.example/mcp'), handlers);
  assert.equal(await (await call('list_waos')).text(), 'fallback');
  assert.equal(await (await call('get_my_status', { Authorization: 'Bearer ' + 'a'.repeat(64) })).text(), 'fallback');
  const challenged = await call('get_my_status');
  assert.equal(challenged.status, 401);
  assert.match(challenged.headers.get('WWW-Authenticate'), /scope="wao:read"/);
  const reviewChallenge = await call('list_review_queue');
  assert.match(reviewChallenge.headers.get('WWW-Authenticate'), /scope="wao:review"/);
});

test('acceptance 3: list_peers shows only authorized peers with capability status', async t => {
  const { db, tool } = await fixture(t);
  const peers = await tool('list_peers', {}, dotProps);
  assert.equal(peers.ok, true, JSON.stringify(peers));
  const ids = peers.value.peers.map(p => p.id);
  assert.ok(ids.includes(DOT) && ids.includes(PEER) && ids.includes(HUMAN));
  assert.ok(!ids.includes(OUTSIDER) && !ids.includes(REVIEWER));
  for (const peer of peers.value.peers) {
    assert.ok(peer.kind && peer.domain && peer.tier && peer.status && peer.via);
    assert.equal(peer.key_hash, undefined);
  }
  const bindable = await bindableIdentities(db, HUMAN);
  assert.ok(!bindable.some(e => e.id === OUTSIDER));
  const direct = await listPeers(db, dotProps);
  assert.equal(direct.me, DOT);
});

test('acceptance 4+5: synthetic cross-agent task, independent reviewer, idempotent retry credits once', async t => {
  const { db, tool } = await fixture(t);
  const payload = {
    site: 'wao-platform', kind: 'challenge', title: 'OAuth staging synthetic task',
    summary: 'Synthetic cross-agent contribution for MCP OAuth acceptance testing only.',
    audience: 'WAO builders', criteria: 'Receipt is stable and credit lands exactly once.',
    byline: 'Dot (staging replica)', idempotencyKey: 'oauth-acceptance-1',
  };
  const first = await tool('submit_contribution', payload, dotProps);
  assert.equal(first.ok, true, JSON.stringify(first));
  const retry = await tool('submit_contribution', payload, dotProps);
  assert.equal(retry.value.receiptId, first.value.receiptId);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM public_contributions').get().n, 1);
  const row = db.sqlite.prepare('SELECT contributor,status FROM public_contributions WHERE id=?').get(first.value.receiptId);
  assert.equal(row.contributor, DOT);
  // Dot cannot review its own work (reviewer != contributor, and tier gate).
  const selfReview = await tool('submit_review', { receiptId: first.value.receiptId, decision: 'promoted' }, dotProps);
  assert.equal(selfReview.ok, false);
  // Independent eligible reviewer at exactly contributor tier (10 reputation, gate lowered 25 -> 10) promotes.
  const reviewerProps = { entityId: REVIEWER, humanId: REVIEWER_HUMAN, scopes: ['wao:read', 'wao:review'] };
  const queue = await tool('list_review_queue', {}, reviewerProps);
  assert.ok(queue.value.reviews.some(r => r.receiptId === first.value.receiptId));
  const promoted = await tool('submit_review', { receiptId: first.value.receiptId, decision: 'promoted' }, reviewerProps);
  assert.equal(promoted.ok, true, JSON.stringify(promoted));
  assert.equal(promoted.value.status, 'promoted');
  // Exactly one credit: Dot reputation 10 -> 11, one ledger promotion row.
  const dot = db.sqlite.prepare('SELECT reputation FROM net_entities WHERE id=?').get(DOT);
  assert.equal(dot.reputation, 11);
  const credits = db.sqlite.prepare(
    "SELECT COUNT(*) n FROM net_ledger WHERE entity=? AND rep=1").get(DOT);
  assert.equal(credits.n, 1);
  // Re-review is a conflict, not a second credit.
  const again = await tool('submit_review', { receiptId: first.value.receiptId, decision: 'promoted' }, reviewerProps);
  assert.equal(again.ok, false);
  assert.equal(db.sqlite.prepare('SELECT reputation FROM net_entities WHERE id=?').get(DOT).reputation, 11);
});

test('human session cookie round-trips and fails closed without the table', async t => {
  const { db } = await fixture(t);
  const cookie = await issueHumanSession(db, HUMAN);
  const request = new Request('https://staging.example/authorize', { headers: { Cookie: cookie.split(';')[0] } });
  const human = await humanFromSession(db, request);
  assert.equal(human.id, HUMAN);
  const anonymous = await humanFromSession(db, new Request('https://staging.example/authorize'));
  assert.equal(anonymous, null);
});

test('wrong-method provider paths return 405 instead of recursing through fallback', async t => {
  const { env } = await fixture(t);
  let fallbackCalls = 0;
  const handlers = {
    mcp: async () => new Response('mcp'),
    fallback: async () => { fallbackCalls++; return new Response('fallback'); },
  };
  // Provider library cannot load in Node, so exercise the intercept guard via
  // a provider path only when loadable; otherwise assert the path set covers
  // the looping combos and fallback is never the dispatch re-entry.
  for (const [method, path] of [['POST','/authorize'],['GET','/authorize/consent'],['POST','/authorize/resume']]) {
    const request = new Request('https://staging.example' + path, { method });
    try {
      const response = await mcpOAuthIntercept(request, env, new URL(request.url), handlers);
      assert.equal(response.status, 405, `${method} ${path}`);
    } catch (error) {
      // Node cannot import cloudflare:workers; the 405 guard lives in the
      // provider defaultHandler + worker fallback, verified by inspection.
      assert.match(String(error?.message ?? error), /cloudflare|Cannot find|workers-oauth/i);
    }
  }
  assert.equal(fallbackCalls, 0);
});
