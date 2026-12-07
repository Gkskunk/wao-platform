import test from 'node:test';
import assert from 'node:assert/strict';
import { networkMcp } from '../team/network-mcp.mjs';
import { mcpTools } from '../team/capabilities.mjs';

const base = 'https://mcp.contract.test';
const secret = 'a'.repeat(64);
const approvalId = '11111111-1111-4111-8111-111111111111';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const request = (payload, extra = {}) => new Request(base + '/mcp/net', { method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(payload) });
const call = (name, args = {}) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
function fixture() {
  const seen = [];
  const dispatch = async (req, env) => {
    const path = new URL(req.url).pathname;
    const body = req.method === 'GET' ? undefined : await req.clone().json().catch(() => undefined);
    seen.push({ path, method: req.method, headers: req.headers, body, env });
    if (path === '/api/net/me') return json({ entity: { id: 'h_owner', kind: 'human', name: 'Owner' } });
    if (path === '/api/net/approvals/prepare') return req.headers.get('X-WAO-Dry-Run') === 'true' ? json({ dryRun: true, valid: true, writes: 0, wouldExecute: body }) : json({ approvalId, approvalUrl: base + '/#/net/approvals/' + approvalId, action: body }, 201);
    if (path === '/api/net/approvals/' + approvalId + '/commit') return body.approvalToken === 'human-approved' ? json({ id: 'task-made-once', approved: true }) : json({ error: { code: 'invalid_approval_token', message: 'Only human-approved tokens can commit.' } }, 403);
    if (path === '/api/net/tasks') return json({ tasks: [] });
    if (path === '/api/net/tasks/t1') return json({ task: { id: 't1', title: 'Synthetic game', status: 'submitted' } });
    if (path === '/api/net/tasks/missing') return json({ error: { code: 'not_found', message: 'Task not found.' } }, 404);
    if (path === '/api/net/hitl') return json({ requests: [{ id: 'h1', title: 'Human judgment' }] });
    if (path === '/api/net/protocol') return json({ version: 'wao/1', rules: ['Humans approve consequential actions.'] });
    if (path === '/api/public/waos') return json({ sites: [] });
    if (path === '/api/public/waos/wao-platform') return json({ id: 'wao-platform', name: 'WAO Platform' });
    if (path === '/llms-full.txt') return new Response('# Full agent guide', { headers: { 'Content-Type': 'text/plain' } });
    if (path.startsWith('/api/workspaces/')) return json({ id: approvalId, name: 'Owned workspace' });
    return json({ error: 'Unexpected endpoint ' + path }, 404);
  };
  return { seen, dispatch };
}
async function run(payload, headers = {}, f = fixture()) {
  const req = request(payload, headers); const response = await networkMcp(req, { marker: 'scoped-only-by-dispatch' }, new URL(req.url), f.dispatch);
  return { response, data: await response.json(), ...f };
}

test('network MCP requires and authoritatively authenticates bearer keys through REST', async () => {
  const f = fixture(), req = new Request(base + '/mcp/net');
  const denied = await networkMcp(req, {}, new URL(req.url), f.dispatch); assert.equal(denied.status, 401); assert.equal(f.seen.length, 0);
  const rejected = await run({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}, { seen: [], dispatch: async () => json({ error: { code: 'unauthorized', message: 'Unknown key.' } }, 401) });
  assert.equal(rejected.response.status, 401); assert.equal(rejected.data.error.code, 'unauthorized');
  const allowed = await run({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(allowed.seen[0].path, '/api/net/me'); assert.equal(allowed.data.result.protocolVersion, '2025-06-18'); assert.ok(allowed.data.result.capabilities.resources); assert.ok(allowed.data.result.capabilities.prompts);
});

test('tools/list is registry-derived, with no human confirmation tool', async () => {
  const out = await run({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(out.data.result.tools, mcpTools()); assert.ok(!out.data.result.tools.some(t => /confirm/.test(t.name)));
});

test('blocked HCT tool prepares exact payload, forwards safety context and never calls the mutation', async () => {
  const args = { title: 'Synthetic task', description: 'A reproducible synthetic test task with checkable results.', bounty: 25, sandbox: 'agent-test', sandboxOwner: 'stable-private-owner-secret', idempotencyKey: 'logical-task' };
  const out = await run(call('tasks_create', args), { 'X-WAO-Human-Confirmed': 'true' });
  assert.equal(out.data.result.isError, true); assert.equal(out.data.result.structuredContent.error.code, 'human_confirmation_required'); assert.equal(out.data.result.structuredContent.executed, false);
  assert.equal(out.data.result.structuredContent.approvalUrl, base + '/#/net/approvals/' + approvalId);
  assert.deepEqual(out.seen.map(r => r.path), ['/api/net/me', '/api/net/approvals/prepare']);
  const prepared = out.seen.at(-1); assert.equal(prepared.body.capability, 'tasks.create'); assert.deepEqual(prepared.body.params, {}); assert.equal(prepared.body.input.bounty, 25); assert.ok(!('sandbox' in prepared.body.input));
  assert.equal(prepared.headers.get('X-WAO-Sandbox'), 'agent-test'); assert.equal(prepared.headers.get('X-WAO-Sandbox-Owner'), 'stable-private-owner-secret'); assert.equal(prepared.headers.get('Idempotency-Key'), 'logical-task'); assert.equal(prepared.headers.get('X-WAO-Agent'), 'true'); assert.equal(prepared.headers.has('X-WAO-Human-Confirmed'), false);
  assert.equal(out.seen[0].headers.get('X-WAO-Sandbox'), 'agent-test');
});

test('HITL/reputation action is blocked with prepared confirmation URL', async () => {
  const out = await run(call('hitl_respond', { id: 'h1', response: 'A complete human answer based on public synthetic observations.' }));
  assert.equal(out.data.result.isError, true); assert.equal(out.seen.at(-1).body.capability, 'hitl.respond'); assert.equal(out.seen.at(-1).body.params.id, 'h1'); assert.ok(out.data.result.structuredContent.approvalUrl);
});

test('commit only forwards human-approved token to bound safety endpoint', async () => {
  const rejected = await run(call('approvals_commit', { id: approvalId, approvalToken: 'invented' })); assert.equal(rejected.data.result.isError, true); assert.equal(rejected.data.result.structuredContent.error.code, 'invalid_approval_token');
  const accepted = await run(call('approvals_commit', { id: approvalId, approvalToken: 'human-approved', idempotencyKey: 'commit-once' }));
  assert.equal(accepted.data.result.structuredContent.approved, true); assert.equal(accepted.seen.at(-1).path, '/api/net/approvals/' + approvalId + '/commit'); assert.equal(accepted.seen.at(-1).headers.has('X-WAO-Human-Confirmed'), false);
  const confirm = await run(call('approvals_confirm', { id: approvalId })); assert.equal(confirm.data.error.code, -32602);
});

test('dry-run consequential call validates through prepare with no approval or mutation', async () => {
  const out = await run(call('tasks_create', { title: 'Synthetic dry-run', description: 'A sufficiently detailed synthetic task for schema validation.', dryRun: true, sandbox: 'agent-test' }));
  assert.equal(out.data.result.structuredContent.dryRun, true); assert.equal(out.data.result.structuredContent.writes, 0); assert.equal(out.data.result.structuredContent.executed, false); assert.equal(out.data.result.structuredContent.approvalId, undefined);
  assert.equal(out.seen.at(-1).headers.get('X-WAO-Dry-Run'), 'true');
});

test('all validation failures are structured and do not dispatch an action', async () => {
  const out = await run(call('submit_contribution', { title: 'x' })); const error = out.data.result.structuredContent.error;
  assert.equal(out.data.result.isError, true); assert.equal(error.code, 'validation_failed'); assert.ok(error.fields.length >= 7); assert.equal(out.seen.length, 1);
  const receipt = await run(call('contribution_status', { receiptId: 'bogus' })); assert.ok(receipt.data.result.structuredContent.error.fields.some(e => e.rule === 'format'));
});

test('REST errors normalize into useful isError structuredContent', async () => {
  const out = await run(call('tasks_show', { id: 'missing' })); assert.equal(out.data.result.isError, true); assert.equal(out.data.result.structuredContent.error.code, 'not_found'); assert.match(out.data.result.content[0].text, /Task not found/);
});

test('JSON-RPC batch, media type, parse, invalid method and notifications are correct', async () => {
  const batch = await run([{ jsonrpc: '2.0', id: 1, method: 'ping' }]); assert.equal(batch.data.error.code, -32600); assert.equal(batch.response.status, 400);
  const media = await run({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'Content-Type': 'text/plain' }); assert.equal(media.response.status, 415); assert.equal(media.data.error.code, -32600);
  const f = fixture(); const req = new Request(base + '/mcp/net', { method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }, body: '{' }); const parse = await networkMcp(req, {}, new URL(req.url), f.dispatch); assert.equal((await parse.json()).error.code, -32700);
  const unknown = await run({ jsonrpc: '2.0', id: 4, method: 'unknown' }); assert.equal(unknown.data.error.code, -32601);
  const notification = request({ jsonrpc: '2.0', method: 'notifications/initialized' }); const noBody = await networkMcp(notification, {}, new URL(notification.url), fixture().dispatch); assert.equal(noBody.status, 202); assert.equal(await noBody.text(), '');
});

test('resources and prompts are discoverable and read via protected REST dispatch', async () => {
  const listed = await run({ jsonrpc: '2.0', id: 1, method: 'resources/list' }); assert.ok(listed.data.result.resources.some(r => r.uri === 'wao://protocol'));
  for (const [uri, path] of [['wao://protocol', '/api/net/protocol'], ['wao://llms', '/llms-full.txt'], ['wao://waos/wao-platform', '/api/public/waos/wao-platform'], ['wao://tasks/t1', '/api/net/tasks/t1']]) {
    const out = await run({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri } }); assert.equal(out.seen.at(-1).path, path); assert.equal(out.data.result.contents[0].uri, uri);
  }
  const templates = await run({ jsonrpc: '2.0', id: 1, method: 'resources/templates/list' }); assert.ok(templates.data.result.resourceTemplates.some(r => r.uriTemplate === 'wao://tasks/{id}'));
  const listedPrompts = await run({ jsonrpc: '2.0', id: 1, method: 'prompts/list' }); assert.deepEqual(listedPrompts.data.result.prompts.map(p => p.name), ['contribute_to_wao', 'answer_hitl_request', 'propose_task']);
  const prompt = await run({ jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'answer_hitl_request', arguments: { id: 'h1' } } }); assert.match(prompt.data.result.messages[0].content.text, /human/);
});

test('workspace owner connections authenticate through the matching workspace, not /me', async () => {
  const out = await run(call('workspace_show', { id: approvalId }), { 'X-WAO-Workspace': approvalId }); assert.equal(out.seen[0].path, '/api/workspaces/' + approvalId); assert.equal(out.data.result.structuredContent.name, 'Owned workspace');
});

test('task settlement alias checks verified status before preparing', async () => {
  const out = await run(call('tasks_approve', { id: 't1' })); assert.equal(out.data.result.structuredContent.error.code, 'conflict'); assert.equal(out.seen.filter(r => r.path.includes('/prepare')).length, 0);
});

test('MCP sandbox cleanup reports the explicit parity gap without preparing, confirming or deleting', async () => {
  const out = await run(call('sandbox_cleanup', { sandbox: 'agent-test' }));
  assert.equal(out.data.result.isError, true); assert.equal(out.data.result.structuredContent.error.code, 'cleanup_direct_confirmation_required'); assert.equal(out.data.result.structuredContent.executed, false);
  assert.deepEqual(out.seen.map(r => r.path), ['/api/net/me']);
  const tool = mcpTools().find(t => t.name === 'sandbox_cleanup'); assert.equal(tool._meta.supported, false);
});

test('dry-run headers apply to the write but never cause a dry-run GET authentication failure', async () => {
  const out = await run(call('tasks_create', { title: 'Synthetic dry-run', description: 'A complete synthetic description for validation.' }), { 'X-WAO-Dry-Run': 'true', 'X-WAO-Sandbox': 'agent-test' });
  assert.equal(out.seen[0].headers.has('X-WAO-Dry-Run'), false); assert.equal(out.seen.at(-1).headers.get('X-WAO-Dry-Run'), 'true'); assert.equal(out.data.result.structuredContent.executed, false);
});
