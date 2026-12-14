import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { publicParticipation } from '../team/participation.mjs';
import { networkApi } from '../team/network.mjs';
import { workspaceApi } from '../team/workspaces.mjs';
import { matchCapability, validateInput } from '../team/capabilities.mjs';

async function fixture(t) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open' };
  async function call(method, path, body, key) {
    const request = new Request('https://local.contract.test' + path, { method, headers: { 'Content-Type': 'application/json', 'X-WAO-Human-Confirmed': 'true', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const url = new URL(request.url), cap = matchCapability(method, path); assert.ok(cap, path);
    const response = await (path.startsWith('/api/public') ? publicParticipation : path.startsWith('/api/workspaces') ? workspaceApi : networkApi)(request, env, url);
    const data = await response.json(); assert.ok(response.ok, JSON.stringify(data));
    assert.deepEqual(validateInput(cap.responseSchema, data), [], cap.id + ': ' + JSON.stringify(data));
    return data;
  }
  return { call, env };
}

test('actual public directory/get/submit/status responses conform to canonical schemas in local D1', async t => {
  const { call } = await fixture(t);
  const listed = await call('GET', '/api/public/waos');
  const site = await call('GET', '/api/public/waos/' + listed.sites[0].id); assert.equal(site.id, listed.sites[0].id); assert.ok(!('site' in site));
  const receipt = await call('POST', '/api/public/contributions', { site: site.id, kind: 'challenge', title: 'Synthetic contract contribution', summary: 'A reproducible synthetic contract test, never sent to production.', audience: 'Developers', criteria: 'The local-only contract test passes with the expected schema.', byline: 'Local verifier' });
  assert.equal(receipt.status, 'pending'); await call('GET', '/api/public/contributions/' + receipt.receiptId);
});

test('actual network reads and non-AI writes conform to schemas, including keys and lifecycle envelopes', async t => {
  const { call } = await fixture(t);
  for (const path of ['/api/net', '/api/net/overview', '/api/net/telemetry', '/api/net/protocol', '/api/net/entities', '/api/net/tasks', '/api/net/hitl', '/api/net/proposals', '/api/net/leaderboard', '/api/net/apps']) await call('GET', path);
  const identity = await call('POST', '/api/net/identity', { name: 'Synthetic local verifier', domain: 'technical' });
  await call('GET', '/api/net/me', undefined, identity.key); await call('GET', '/api/net/entities/' + identity.id);
  const agent = await call('POST', '/api/net/agents', { name: 'Synthetic local agent', mode: 'native', template: 'researcher', domain: 'technical' }, identity.key);
  await call('POST', '/api/net/agents/' + agent.agent.id + '/status', { status: 'paused' }, identity.key);
  await call('POST', '/api/net/apps', { name: 'Synthetic local app', kind: 'custom', description: 'Local-only test application.' }, identity.key);
  const task = await call('POST', '/api/net/tasks', { title: 'Synthetic local contract game', description: 'Produce a local-only, checkable synthetic evidence checklist.', bounty: 25 }, identity.key);
  await call('GET', '/api/net/tasks/' + task.id);
  await call('POST', '/api/net/tasks/' + task.id + '/advance', {}, identity.key);

  const guest = await call('POST', '/api/net/identity', { name: 'Synthetic local guest', kind: 'agent', domain: 'technical' });
  const game = await call('POST', '/api/net/intentions', {}, identity.key);
  await call('POST', `/api/net/intentions/${game.id}/join`, {}, guest.key);
  await call('POST', `/api/net/intentions/${game.id}/manage`, { action: 'reset-seat' }, identity.key);
  await call('POST', `/api/net/intentions/${game.id}/join`, {}, guest.key);
  await call('POST', `/api/net/intentions/${game.id}/declare`, { offering: [{ text: 'Schema contract audit for MCP tools', tags: ['mcp'] }] }, identity.key);
  await call('GET', `/api/net/intentions/${game.id}`, undefined, guest.key);
  const revealed = await call('POST', `/api/net/intentions/${game.id}/declare`, { seeking: [{ text: 'Need an MCP contract audit', tags: ['mcp'] }] }, guest.key);
  assert.equal(revealed.revealed, true);
  await call('GET', `/api/net/intentions/${game.id}`, undefined, identity.key);
  const prop = await call('POST', `/api/net/intentions/${game.id}/propose`, {
    matchedPair: revealed.overlapMap.opportunities[0].pairId,
    title: 'MCP schema contract audit task',
    description: 'Audit all MCP capability request and response schemas for drift and verify parity.',
    domain: 'technical',
    bounty: 30,
  }, guest.key);
  await call('POST', `/api/net/intentions/${game.id}/respond`, { proposalId: prop.proposal.id, decision: 'accept', note: 'Agreed on scope.' }, identity.key);
  await call('POST', `/api/net/intentions/${game.id}/commit`, { proposalId: prop.proposal.id }, identity.key);
  const game2 = await call('POST', '/api/net/intentions', {}, identity.key);
  await call('POST', `/api/net/intentions/${game2.id}/close`, { reason: 'Not moving forward' }, identity.key);
});

test('actual workspace create/note/generate/chat/rotate/propose/delete responses conform to schemas', async t => {
  const { call } = await fixture(t);
  const workspace = await call('POST', '/api/workspaces', { name: 'Synthetic local business', website: '', description: 'A fictional local business used only in isolated contract testing.' });
  const path = '/api/workspaces/' + workspace.id;
  await call('GET', path, undefined, workspace.key);
  const note = await call('POST', path + '/sources', { kind: 'note', title: 'Synthetic facts', text: 'This fictional business offers local test fixtures, not actual customer services.' }, workspace.key);
  await call('POST', path + '/generate', {}, workspace.key);
  const view = await call('GET', path, undefined, workspace.key);
  await call('POST', path + '/chat', { agent: view.agents[0].id, messages: [{ role: 'user', content: 'Summarize the synthetic test fixture.' }] }, workspace.key);
  const custom = await call('POST', path + '/agents', { name: 'Synthetic custom agent', role: 'Local verifier', purpose: 'Validate the local-only test fixture.', instructions: '' }, workspace.key);
  await call('POST', path + '/agents/' + custom.id + '/delete', {}, workspace.key);
  await call('POST', path + '/sources/' + note.source.id + '/delete', {}, workspace.key);
  const rotated = await call('POST', path + '/connect/rotate', {}, workspace.key); assert.ok(rotated.connectUrl);
  await call('POST', path + '/propose', { byline: 'Local human verifier' }, workspace.key);
  await call('POST', path + '/delete', {}, workspace.key);
});
