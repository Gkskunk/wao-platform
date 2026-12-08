import test from 'node:test';
import assert from 'node:assert/strict';
import { client, createHuman, environment, dispatch } from './isolation-fixtures.mjs';
import { withSafety } from '../team/safety.mjs';
import { networkApi } from '../team/network.mjs';
import { workspaceApi } from '../team/workspaces.mjs';
import worker from '../team/worker.mjs';
import { addOpenProposal } from './helpers/proposals.mjs';
const confirmed = { 'X-WAO-Human-Confirmed': 'true' };
const uuid = '11111111-1111-4111-8111-111111111111';

test('anonymous sandbox identity/workspace transitions to returned and inherited keys without an extra owner header', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env, { owner: '' });
  const human = await createHuman(call);
  assert.equal((await call('/api/net/me', { auth: human.key })).status, 200);
  const agentResponse = await call('/api/net/agents', { method: 'POST', auth: human.key, body: { name: 'Inherited agent' } });
  assert.equal(agentResponse.status, 201, await agentResponse.clone().text()); const agent = await agentResponse.json();
  assert.equal((await call('/api/net/me', { auth: agent.agentKey })).status, 200);
  const workspaceResponse = await call('/api/workspaces', { method: 'POST', body: { name: 'Anon workspace' } });
  assert.equal(workspaceResponse.status, 201, await workspaceResponse.clone().text()); const workspace = await workspaceResponse.json();
  const view = await call('/api/workspaces/' + workspace.id, { auth: workspace.key });
  assert.equal(view.status, 200, await view.clone().text()); const details = await view.json();
  assert(new URL(details.connectUrl).searchParams.has('sandbox'));
  const mcp = await call(details.connectUrl, { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_agents', arguments: {} } } });
  assert.equal(mcp.status, 200, await mcp.clone().text()); assert((await mcp.json()).result.structuredContent);
  const memberDelete=await call('/api/net/sandbox', { method: 'DELETE', auth: agent.agentKey, headers: confirmed });
  assert.equal(memberDelete.status,403);assert.equal((await memberDelete.json()).error.code,'sandbox_cleanup_owner_required');
  // The anonymous originator can clean its own run; inherited keys cannot delete other members' records.
  assert.equal((await call('/api/net/sandbox', { method: 'DELETE', headers: confirmed })).status,200);
});

test('six-stage Arena game, human gating, HITL grading and votes remain functional in an isolated namespace', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env); const human = await createHuman(call);
  const created = await call('/api/net/tasks', { method: 'POST', auth: human.key, body: { title: 'Audit simulated ledger behavior', description: 'Check all settlement rules using local fixture data, and report assumptions.', bounty: 20 }, headers: confirmed });
  assert.equal(created.status, 201, await created.clone().text()); const id = (await created.json()).id;
  for (const expected of ['designed', 'committed', 'executed', 'verified', 'settled']) {
    const advance = await call(`/api/net/tasks/${id}/advance`, { method: 'POST', auth: human.key, body: {}, headers: { ...confirmed, 'Idempotency-Key': 'advance-' + expected } });
    assert.equal(advance.status, 200, await advance.clone().text()); assert.equal((await advance.json()).status, expected);
  }
  const task = (await (await call('/api/net/tasks/' + id)).json()).task;
  assert.equal(task.stage, 5); assert.equal(task.settlement.approvedBy, human.id); assert(task.outputs.every(o => o.demo === false));
  const answer = await call('/api/net/hitl/hitl-pdu/respond', { method: 'POST', auth: human.key, body: { response: 'Use the documented PDU rating and breaker details from a real site visit before changing any physical power cap.' }, headers: { ...confirmed, 'Idempotency-Key': 'hitl-answer' } });
  assert.equal(answer.status, 200, await answer.clone().text()); assert((await answer.json()).reputation > 0);
  const proposal = addOpenProposal(env.TEAM_DB.sqlite, 'test-run');
  const vote = await call(`/api/net/proposals/${proposal}/vote`, { method: 'POST', auth: human.key, body: { option: 'no', tokens: 1 }, headers: confirmed });
  assert.equal(vote.status, 200, await vote.clone().text());
  const duplicate = await call(`/api/net/proposals/${proposal}/vote`, { method: 'POST', auth: human.key, body: { option: 'no', tokens: 1 }, headers: confirmed });
  assert.equal(duplicate.status, 409);
  const me = await (await call('/api/net/me', { auth: human.key })).json(); assert(me.entity.multiplier > 1);
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM net_tasks WHERE id=?').get(id).n, 0);
});

test('workspace create/knowledge/agents/chat/rotate/propose/delete works locally and proposal remains isolated', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env);
  const created = await call('/api/workspaces', { method: 'POST', body: { name: 'Local business', description: 'A local test workspace for verified documentation and source-grounded conversations.' } });
  assert.equal(created.status, 201, await created.clone().text()); const workspace = await created.json(); const path = '/api/workspaces/' + workspace.id;
  const source = await call(path + '/sources', { method: 'POST', auth: workspace.key, body: { kind: 'note', title: 'Known facts', text: 'This business operates in the local fixture. It never publishes or spends automatically.' } });
  assert.equal(source.status, 201, await source.clone().text()); const sourceId = (await source.json()).source.id;
  const agentResponse = await call(path + '/agents', { method: 'POST', auth: workspace.key, body: { name: 'Local concierge', role: 'Helpful researcher', purpose: 'Answer only using documented fixture sources.' } });
  assert.equal(agentResponse.status, 201, await agentResponse.clone().text()); const agentId = (await agentResponse.json()).id;
  const chat = await call(path + '/chat', { method: 'POST', auth: workspace.key, body: { agent: agentId, messages: [{ role: 'user', content: 'What are the known facts about this business?' }] } });
  assert.equal(chat.status, 200, await chat.clone().text()); assert((await chat.json()).sources.length);
  const before = await (await call(path, { auth: workspace.key })).json();
  const rotated = await call(path + '/connect/rotate', { method: 'POST', auth: workspace.key, body: {}, headers: confirmed });
  assert.equal(rotated.status, 200, await rotated.clone().text()); assert.notEqual((await rotated.json()).connectUrl, before.connectUrl);
  const run = env.TEAM_DB.sqlite.prepare('SELECT prefix FROM wao_sandbox_runs').get();
  const brief = { business: { summary: 'A local synthetic fixture business, supported by test-only knowledge.', audiences: ['Local fixture users'] }, charter: { mission: 'Test the isolated workspaces safely.', agentActions: ['Draft'], humanDecisions: ['Publish'], firstMilestone: 'Pass local tests.', successMeasures: ['All tests pass'] } };
  env.TEAM_DB.sqlite.prepare(`UPDATE ${run.prefix}workspaces SET brief=? WHERE id=?`).run(JSON.stringify(brief), workspace.id);
  const proposal = await call(path + '/propose', { method: 'POST', auth: workspace.key, body: { byline: 'Local test owner' } });
  assert.equal(proposal.status, 202, await proposal.clone().text()); assert((await proposal.json()).receiptId);
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM public_contributions').get().n, 0);
  assert.equal((await call(path + '/sources/' + sourceId + '/delete', { method: 'POST', auth: workspace.key, body: {}, headers: confirmed })).status, 200);
  assert.equal((await call(path + '/agents/' + agentId + '/delete', { method: 'POST', auth: workspace.key, body: {}, headers: confirmed })).status, 200);
  assert.equal((await call(path + '/delete', { method: 'POST', auth: workspace.key, body: {}, headers: confirmed })).status, 200);
  assert.equal((await call(path, { auth: workspace.key })).status, 404);
});

test('workspace chat uses each selected agent and preserves the no-model boundary', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env);
  const contexts = [];
  env.AI = { async run(_model, input) {
    contexts.push(input.messages[0].content.split('\n')[0]);
    return { response: 'Deterministic fixture response' };
  } };
  async function create(name, role) {
    const response = await call('/api/workspaces', { method: 'POST', body: { name } });
    assert.equal(response.status, 201, await response.clone().text());
    const { id, key } = await response.json();
    const path = '/api/workspaces/' + id;
    const created = await call(path + '/agents', { method: 'POST', auth: key,
      body: { name: role, role, purpose: 'Answer only about this local synthetic workspace.' } });
    assert.equal(created.status, 201, await created.clone().text());
    return { path, key, agent: (await created.json()).id };
  }
  const first = await create('Fixture Alpha WAO', 'Alpha Intelligence');
  const second = await create('Fixture Beta WAO', 'Beta Coordinator');
  const chat = (wao, prompt) => call(wao.path + '/chat', { method: 'POST', auth: wao.key,
    body: { agent: wao.agent, messages: [{ role: 'user', content: prompt }] } });
  for (const wao of [first, second]) {
    const response = await chat(wao, 'What is your scope in this fixture?');
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).answer, 'Deterministic fixture response');
  }
  assert.deepEqual(contexts, [
    'You are Alpha Intelligence, the Alpha Intelligence for Fixture Alpha WAO.',
    'You are Beta Coordinator, the Beta Coordinator for Fixture Beta WAO.',
  ]);
  assert.equal((await chat({ ...second, agent: first.agent }, 'This is not an agent of this workspace.')).status, 404);
  assert.equal(contexts.length, 2);
  delete env.AI;
  const unavailable = await chat(first, 'Is this preview configured for model chat?');
  assert.equal(unavailable.status, 503, await unavailable.clone().text());
  assert.match((await unavailable.json()).error.message, /AI is not enabled/);
});

test('network and workspace unknown paths/methods return JSON 404 or 405 Allow before body parsing/storage', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env);
  for (const [path, method, status, allow] of [
    ['/api/net/nope', 'POST', 404], ['/api/net/proposals/p-cap/extra', 'GET', 404], ['/api/net/apps/nope', 'GET', 404],
    ['/api/net/identity', 'GET', 405, 'POST'], ['/api/net/tasks', 'PUT', 405, 'GET, POST'],
    ['/api/workspaces', 'GET', 405, 'POST'], ['/api/workspaces/' + uuid, 'POST', 405, 'GET'], ['/api/workspaces/' + uuid + '/wat', 'POST', 404],
  ]) {
    const before = env.TEAM_DB.writes; const response = await call(path, { method });
    assert.equal(response.status, status, await response.clone().text()); assert(response.headers.get('Content-Type').includes('application/json')); if (allow) assert.equal(response.headers.get('Allow'), allow);
    assert.equal(env.TEAM_DB.writes, before);
  }
  for (const api of [networkApi, workspaceApi]) {
    const path = api === networkApi ? '/api/net/nope' : '/api/workspaces/nope/wat'; const url = new URL(path, 'https://wao.example');
    assert.equal((await api(new Request(url), {}, url)).status, 404);
  }
});

test('actual worker MCP transport rejects batch, malformed JSON, primitive and missing content-type without DB writes', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  for (const [source, type, status, code] of [
    ['[]', 'application/json', 400, -32600], ['{', 'application/json', 400, -32700],
    ['true', 'application/json', 400, -32600], ['{}', undefined, 415, -32600],
  ]) {
    const before = env.TEAM_DB.writes;
    const response = await worker.fetch(new Request('https://wao.example/mcp?sandbox=protocol-test', { method: 'POST', body: source, headers: type ? { 'Content-Type': type } : {} }), env);
    assert.equal(response.status, status, await response.clone().text()); assert.equal((await response.json()).error.code, code); assert.equal(env.TEAM_DB.writes, before);
  }
});

test('public MCP submit_contribution dry-run retains JSON-RPC tool result shape and never writes', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env, { namespace: 'mcp-dry' });
  const args = { site: 'wao-platform', kind: 'wao', title: 'Synthetic isolated proposal', summary: 'A checkable public-only synthetic proposal for local validation.', audience: 'Local test users', criteria: 'All isolated tests must pass.', byline: 'Local test owner' };
  const before = env.TEAM_DB.writes;
  const good = await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'submit_contribution', arguments: args } }, headers: { 'X-WAO-Dry-Run': 'true' } });
  assert.equal(good.status, 200, await good.clone().text()); const result = await good.json(); assert.equal(result.id, 7); assert.equal(result.result.structuredContent.writes, 0); assert.equal(result.result.structuredContent.valid, true);
  const bad = await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'submit_contribution', arguments: {} } }, headers: { 'X-WAO-Dry-Run': 'true' } });
  assert.equal(bad.status, 200); const error = (await bad.json()).result; assert.equal(error.isError, true); assert(error.structuredContent.error.fields.length >= 7);
  assert.equal(env.TEAM_DB.writes, before); assert.equal(env.AI.calls || 0, 0);
});

test('parallel dashboard GETs queue safely instead of returning sandbox_busy; seed is applied once', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env);
  const initial = await Promise.all(['/api/net/overview', '/api/net/telemetry', '/api/net/protocol', '/api/net/leaderboard'].map(path => call(path)));
  for (const response of initial) assert.equal(response.status, 200, await response.clone().text());
  const human = await createHuman(call);
  const responses = await Promise.all(['/api/net/overview', '/api/net/me', '/api/net/protocol', '/api/net/telemetry', '/api/net/leaderboard'].map(path => call(path, { auth: human.key })));
  for (const response of responses) assert.equal(response.status, 200, await response.clone().text());
  const run = env.TEAM_DB.sqlite.prepare('SELECT prefix FROM wao_sandbox_runs').get();
  const original = env.TEAM_DB.sqlite.prepare('SELECT hct,locked FROM net_entities WHERE id=?').get('h_maya');
  const sandbox = env.TEAM_DB.sqlite.prepare(`SELECT hct,locked FROM ${run.prefix}net_entities WHERE id=?`).get('h_maya');
  assert.deepEqual({ ...sandbox }, { ...original });
});
