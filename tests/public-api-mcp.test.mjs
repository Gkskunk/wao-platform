import test from 'node:test';
import assert from 'node:assert/strict';
import { serveMcp, tool, mcpPreflight } from '../team/mcp.mjs';
import { Problem } from '../team/http.mjs';

const url = new URL('https://wao.test/mcp');
const tools = [tool('read', 'Read a public WAO.', {}), tool('submit', 'Submit for human review.', {}, [], false)];
const options = {
  tools, serverInfo: { name: 'test', title: 'Test MCP', version: '1' }, instructions: 'Humans approve consequential actions.',
  resources: [{ uri: 'wao://protocol', name: 'protocol', mimeType: 'text/plain' }],
  resourceTemplates: [{ uriTemplate: 'wao://waos/{id}', name: 'wao' }],
  prompts: [{ name: 'contribute_to_wao', arguments: [{ name: 'site', required: true }] }],
  readResource: async uri => ({ contents: [{ uri, mimeType: 'text/plain', text: 'wao/1' }] }),
  getPrompt: async (name, args) => ({ messages: [{ role: 'user', content: { type: 'text', text: name + ':' + args.site } }] }),
  invoke: async () => ({ ok: true }),
};
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
async function send(payload, overrides = {}, headers = { 'Content-Type': 'application/json' }) {
  const request = new Request(url, { method: 'POST', headers, body: typeof payload === 'string' ? payload : JSON.stringify(payload) });
  if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) request.headers.delete('Content-Type');
  return serveMcp(request, url, { ...options, ...overrides });
}

test('initialize, tools/list, tools/call and ping retain MCP 2025-06-18 behavior and annotations', async () => {
  const initialize = await (await send(rpc('initialize', { protocolVersion: '2025-06-18' }))).json();
  assert.equal(initialize.result.protocolVersion, '2025-06-18');
  assert.ok(initialize.result.capabilities.tools);
  assert.ok(initialize.result.capabilities.resources);
  assert.ok(initialize.result.capabilities.prompts);
  const list = await (await send(rpc('tools/list'))).json();
  assert.equal(list.result.tools[0].annotations.readOnlyHint, true);
  assert.equal(list.result.tools[1].annotations.readOnlyHint, false);
  assert.equal(list.result.tools[1].annotations.destructiveHint, false);
  assert.equal(list.result.tools[0].annotations.idempotentHint, true);
  const call = await (await send(rpc('tools/call', { name: 'read', arguments: {} }))).json();
  assert.deepEqual(call.result.structuredContent, { ok: true });
  assert.deepEqual(JSON.parse(call.result.content[0].text), { ok: true });
  assert.deepEqual((await (await send(rpc('ping'))).json()).result, {});
});

test('non-empty and empty JSON-RPC batches are rejected without executing any tool', async () => {
  let calls = 0;
  for (const batch of [[], [rpc('tools/call', { name: 'submit' })], [{ jsonrpc: '2.0', method: 'ping' }]]) {
    const response = await send(batch, { invoke: async () => { calls++; } });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.id, null);
    assert.equal(body.error.code, -32600);
    assert.ok(!Array.isArray(body));
  }
  assert.equal(calls, 0);
});

test('missing/non-JSON Content-Type is HTTP 415/-32600; malformed JSON is HTTP 400/-32700', async () => {
  for (const headers of [{}, { 'Content-Type': 'text/plain' }, { 'Content-Type': 'application/json-patch+json' }]) {
    const response = await send('{', {}, headers);
    assert.equal(response.status, 415);
    const body = await response.json();
    assert.equal(body.error.code, -32600);
    assert.equal(body.error.data.error.code, 'unsupported_media_type');
  }
  const malformed = await send('{');
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, -32700);
  const oversized = await send(' '.repeat(64_001));
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).error.code, -32600);
});

test('valid JSON with an invalid RPC envelope is invalid request, not parse error or empty response', async () => {
  for (const payload of ['null', 'true', '"string"', '{}', JSON.stringify({ jsonrpc: '2.0', id: 1 }), JSON.stringify({ jsonrpc: '2.0', id: {}, method: 'ping' })]) {
    const response = await send(payload);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, -32600);
  }
  const wrongParams = await send(rpc('ping', []));
  assert.equal((await wrongParams.json()).error.code, -32602);
  assert.equal((await (await send(rpc('unknown'))).json()).error.code, -32601);
  assert.equal((await (await send(rpc('tools/call', { name: 'unknown' }))).json()).error.code, -32602);
});

test('notifications and client responses return a bodyless 202', async () => {
  for (const payload of [{ jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 1, result: {} }]) {
    const response = await send(payload);
    assert.equal(response.status, 202);
    assert.equal(await response.text(), '');
  }
});

test('tool failures return isError with exactly the same normalized text and structuredContent', async () => {
  const fields = [{ field: 'title', rule: 'required', message: 'Title is required.' }];
  const failure = new Problem(400, 'Correct all fields.', { code: 'validation_failed', fields, docs: '/llms.txt#contributions' });
  const response = await send(rpc('tools/call', { name: 'submit', arguments: {} }), { invoke: async () => { throw failure; } });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent, { error: { code: 'validation_failed', message: 'Correct all fields.', fields, docs: '/llms.txt#contributions' } });
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  const notFound = await (await send(rpc('tools/call', { name: 'read' }), { invoke: async () => { throw new Problem(404, 'Public WAO not found. Run list_waos.'); } })).json();
  assert.match(notFound.result.content[0].text, /Run list_waos/);
  assert.equal(notFound.result.structuredContent.error.code, 'not_found');
});

test('unexpected tool failures are normalized without leaking internals', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const body = await (await send(rpc('tools/call', { name: 'read' }), { invoke: async () => { throw new Error('secret'); } })).json();
    assert.equal(body.result.isError, true);
    assert.equal(body.result.structuredContent.error.code, 'internal_error');
    assert.doesNotMatch(body.result.content[0].text, /secret/);
    assert.deepEqual(JSON.parse(body.result.content[0].text), body.result.structuredContent);
  } finally { console.error = original; }
});

test('resources and prompts list, read and get dispatch to supplied handlers', async () => {
  assert.deepEqual((await (await send(rpc('resources/list'))).json()).result.resources, options.resources);
  assert.deepEqual((await (await send(rpc('resources/templates/list'))).json()).result.resourceTemplates, options.resourceTemplates);
  const resource = (await (await send(rpc('resources/read', { uri: 'wao://protocol' }))).json()).result;
  assert.equal(resource.contents[0].text, 'wao/1');
  assert.deepEqual((await (await send(rpc('prompts/list'))).json()).result.prompts, options.prompts);
  const prompt = (await (await send(rpc('prompts/get', { name: 'contribute_to_wao', arguments: { site: 'wao-platform' } }))).json()).result;
  assert.equal(prompt.messages[0].content.text, 'contribute_to_wao:wao-platform');
  assert.equal((await (await send(rpc('resources/read', {}))).json()).error.code, -32602);
  assert.equal((await (await send(rpc('prompts/get', { name: 'unknown' }))).json()).error.code, -32602);
});

test('legacy workspace callers need not supply resources/prompts', async () => {
  const bare = { resources: [], resourceTemplates: [], prompts: [], readResource: undefined, getPrompt: undefined };
  const init = (await (await send(rpc('initialize', { protocolVersion: '2025-06-18' }), bare)).json()).result;
  assert.deepEqual(init.capabilities, { tools: { listChanged: false } });
  assert.deepEqual((await (await send(rpc('resources/list'), bare)).json()).result, { resources: [] });
});

test('GET guidance remains available, SSE and unsupported HTTP methods return explicit 405', async () => {
  const info = await serveMcp(new Request(url), url, options);
  assert.equal(info.status, 200);
  assert.equal((await info.json()).url, url.href);
  const sse = await serveMcp(new Request(url, { headers: { Accept: 'text/event-stream' } }), url, options);
  assert.equal(sse.status, 405);
  assert.equal(sse.headers.get('Allow'), 'POST');
  for (const method of ['DELETE', 'PUT']) {
    const response = await serveMcp(new Request(url, { method }), url, options);
    assert.equal(response.status, 405);
    assert.match(response.headers.get('Allow'), /POST/);
    assert.equal((await response.json()).error.code, 'method_not_allowed');
  }
});

test('modern discovery/version metadata and header checks remain intact', async () => {
  const discovery = (await (await send(rpc('server/discover'))).json()).result;
  assert.equal(discovery.resultType, 'complete');
  assert.ok(discovery.supportedVersions.includes('2025-06-18'));
  const response = await send(rpc('ping'), {}, { 'Content-Type': 'application/json', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, -32020);
});

test('MCP preflight returns transport errors before middleware without consuming the original request', async () => {
  for (const [body, type, status, code] of [
    ['[]', 'application/json', 400, -32600], ['{', 'text/plain', 415, -32600],
    ['{', 'application/json', 400, -32700], ['null', 'application/json', 400, -32600],
    [' '.repeat(64_001), 'application/json', 413, -32600],
  ]) {
    const request = new Request(url, { method: 'POST', headers: { 'Content-Type': type }, body });
    const response = await mcpPreflight(request, url);
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
    assert.equal(await request.text(), body);
  }
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rpc('ping')) });
  assert.equal(await mcpPreflight(request), null);
  assert.deepEqual(await request.json(), rpc('ping'));
  assert.equal(await mcpPreflight(new Request(url)), null);
});

test('explicit null or array tool arguments are invalid params, not an empty call', async () => {
  let calls = 0;
  for (const args of [null, [], true]) {
    const response = await send(rpc('tools/call', { name: 'read', arguments: args }), { invoke: async () => { calls++; } });
    assert.equal((await response.json()).error.code, -32602);
  }
  assert.equal(calls, 0);
});
