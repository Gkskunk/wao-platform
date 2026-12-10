import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { publicParticipation } from '../team/participation.mjs';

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
  const rest = async (path, { method = 'GET', body, key, headers = {} } = {}) => {
    const request = new Request('https://wao.example' + path, {
      method, headers: { 'Content-Type': 'application/json', Origin: 'https://wao.example', ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await publicParticipation(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const tool = async (name, args, { key, env: toolEnv } = {}) => {
    const request = new Request('https://wao.example/mcp', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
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
  assert.equal(rep.value.tier, 'newcomer');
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

  const queue = await tool('list_review_queue', {}, { key: reviewer.key });
  assert.equal(queue.ok, true);
  assert.ok(queue.value.reviews.some(r => r.receiptId === submitted.receiptId));
  assert.deepEqual((await tool('list_review_queue', {}, { key: outsider.key })).value.reviews, []);

  const selfReview = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: contributor.key });
  assert.equal(selfReview.ok, false);
  assert.equal(selfReview.error.code, 'reviewer_is_contributor');
  const outsiderReview = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: outsider.key });
  assert.equal(outsiderReview.ok, false);
  assert.equal(outsiderReview.error.code, 'not_a_participant');

  const reviewed = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'promoted' }, { key: reviewer.key });
  assert.equal(reviewed.ok, true, JSON.stringify(reviewed));
  assert.equal(reviewed.value.status, 'promoted');
  const status = await tool('contribution_status', { receiptId: submitted.receiptId });
  assert.equal(status.value.status, 'promoted');
  assert.equal(status.value.missionStatus, 'open');
  const again = await tool('submit_review', { receiptId: submitted.receiptId, decision: 'declined' }, { key: reviewer.key });
  assert.equal(again.ok, false);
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
