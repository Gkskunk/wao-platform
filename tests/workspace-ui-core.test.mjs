import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const original = { fetch: globalThis.fetch, location: globalThis.location, document: globalThis.document, localStorage: globalThis.localStorage };
let ui, directory;
const ID = '11111111-1111-4111-8111-111111111111';
function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}
function response(body, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }

before(async () => {
  globalThis.location = { search: '?sandbox=workspace-ui-regression', hash: '#/', origin: 'http://localhost' };
  globalThis.document = { getElementById: () => null };
  globalThis.localStorage = storage();
  directory = await mkdtemp(join(root, 'tests/.workspace-ui-core-'));
  const compiled = await build({
    stdin: { contents: 'export * from "./team/ui.tsx"; export {api,loadTeamState,checkReceipt} from "./team/team.tsx"; export {call,saveWorkspace,savedWorkspaces} from "./team/business.tsx";', resolveDir: root, sourcefile: 'workspace-ui-test-entry.ts' },
    bundle: true, write: false, format: 'esm', platform: 'node', packages: 'external', jsx: 'automatic', loader: { '.css': 'empty' }, logLevel: 'silent',
  });
  const file = join(directory, 'compiled.mjs');
  await writeFile(file, compiled.outputFiles[0].text);
  ui = await import(pathToFileURL(file));
});
after(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  for (const [key, value] of Object.entries(original)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
});

test('exact route matching rejects unknown roots, malformed workspace IDs and unknown nested paths', () => {
  for (const route of ['does-not-exist', 'w/does-not-exist', 'w/' + 'a'.repeat(36), 'w/' + ID + '/missing', 'w/' + ID + '/brief/extra', 'w/' + ID + '/agents/a/extra', 'net/does-not-exist', 'net/arena/a/extra', 'net/intentions/', 'net/intentions/gi_0123456789abcdef0123456789abcdef/extra', 'team/nope']) {
    assert.equal(ui.parseUiRoute(route).kind, 'not-found', route);
  }
  assert.deepEqual(ui.parseUiRoute('w/' + ID + '/agents/agent-1'), { kind: 'workspace', id: ID, tab: 'agents', agentId: 'agent-1' });
  assert.equal(ui.parseUiRoute('net/market/request-1').kind, 'network');
  assert.equal(ui.parseUiRoute('net/approvals/approval-1').kind, 'network');
  assert.deepEqual(ui.parseUiRoute('net/changes'), { kind: 'network', tab: 'changes', id: undefined });
  assert.deepEqual(ui.parseUiRoute('net/intentions'), { kind: 'network', tab: 'intentions', id: undefined });
  assert.deepEqual(ui.parseUiRoute('net/intentions/gi_0123456789abcdef0123456789abcdef'), { kind: 'network', tab: 'intentions/gi_0123456789abcdef0123456789abcdef', id: 'gi_0123456789abcdef0123456789abcdef' });
  assert.equal(ui.parseUiRoute('team/missions').kind, 'team');
  assert.equal(ui.parseUiRoute('missions').kind, 'team', 'legacy team link remains valid');
});

test('only team route family fetches /api/team/state, never public or unknown routes', async () => {
  const calls = [];
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return response({ member: {}, sites: [], proposals: [], ranking: [] }); };
  for (const route of ['', 'home', 'start', 'connect', 'open', 'net', 'net/arena', 'net/intentions', 'net/intentions/gi_0123456789abcdef0123456789abcdef', 'w/' + ID, 'does-not-exist', 'team/nope']) assert.equal(await ui.loadTeamState(route), undefined);
  assert.equal(calls.length, 0);
  await ui.loadTeamState('team');
  await ui.loadTeamState('team/missions');
  assert.deepEqual(calls.map(call => call.path), ['/api/team/state', '/api/team/state']);
  assert.equal(calls[0].init.headers['x-wao-sandbox'], 'workspace-ui-regression');
});

test('receipt empty and malformed IDs fail visibly actionable validation before fetch', async () => {
  globalThis.fetch = async () => { throw new Error('must not fetch'); };
  await assert.rejects(ui.checkReceipt(' '), /Enter a receipt ID/);
  await assert.rejects(ui.checkReceipt('not-a-uuid'), /must be a UUID/);
});

test('unknown receipt and structured field errors are surfaced, including soft error responses', async () => {
  globalThis.fetch = async () => response({ error: { code: 'not_found', message: 'Receipt not found.' } }, 404);
  await assert.rejects(ui.checkReceipt(ID), /Receipt not found/);
  globalThis.fetch = async () => response({ error: { message: 'Correct invalid fields.', fields: [{ message: 'title is required.' }, { message: 'summary is required.' }] } }, 422);
  await assert.rejects(ui.api('/api/public')('/contributions', {}), /title is required.*summary is required/);
  globalThis.fetch = async () => response({ error: 'Receipt not found.' });
  await assert.rejects(ui.checkReceipt(ID), /Receipt not found/);
  globalThis.fetch = async () => response({});
  await assert.rejects(ui.checkReceipt(ID), /Receipt not found or its status is unavailable/);
  globalThis.fetch = async () => response({ receiptId: ID, status: 'pending' });
  assert.equal((await ui.checkReceipt(ID)).status, 'pending');
});

test('workspace POSTs have per-call idempotency, sandbox and only explicit approved attestation', async () => {
  const calls = [];
  globalThis.fetch = async (path, init) => { calls.push({ path, init }); return response({ ok: true }); };
  await ui.call('/' + ID + '/chat', 'owner', { agent: 'a', messages: [] });
  await ui.call('/' + ID + '/chat', 'owner', { agent: 'a', messages: [] });
  await ui.call('/' + ID + '/connect/rotate', 'owner', {}, true);
  const headers = calls.map(call => new Headers(call.init.headers));
  assert.ok(headers[0].get('Idempotency-Key'));
  assert.notEqual(headers[0].get('Idempotency-Key'), headers[1].get('Idempotency-Key'));
  assert.equal(headers[0].get('X-WAO-Sandbox'), 'workspace-ui-regression');
  assert.equal(headers[0].get('Authorization'), 'Bearer owner');
  assert.equal(headers[0].get('X-WAO-Human-Confirmed'), null);
  assert.equal(headers[2].get('X-WAO-Human-Confirmed'), 'true');
  const retry = ui.sandboxHeaders({}, { post: true, idempotencyKey: 'retry-one-logical-call' });
  assert.equal(new Headers(retry).get('Idempotency-Key'), 'retry-one-logical-call');
});

test('timeout bounds an unresponsive fetch and a stalled JSON body', async () => {
  globalThis.fetch = () => new Promise(() => {});
  await assert.rejects(ui.fetchWithTimeout('/api/test', {}, 10), /timed out/);
  globalThis.fetch = async () => new Response(new ReadableStream({ start() {} }));
  await assert.rejects(ui.fetchWithTimeout('/api/test', {}, 10), /timed out/);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(ui.fetchWithTimeout('/api/test'), /Check your connection/);
});

test('owner-key dismissal stays per-workspace and survives stale reload metadata', () => {
  globalThis.localStorage = storage();
  const first = { id: ID, key: 'a'.repeat(64), name: 'First' };
  const second = { id: '22222222-2222-4222-8222-222222222222', key: 'b'.repeat(64), name: 'Second' };
  ui.saveWorkspace(first); ui.saveWorkspace(second);
  ui.saveWorkspace({ ...first, backedUp: true });
  ui.saveWorkspace({ ...first, name: 'Reloaded' }); // stale `saved` captured before dismissal
  const saved = ui.savedWorkspaces();
  assert.equal(saved.find(item => item.id === ID).backedUp, true);
  assert.equal(saved.find(item => item.id === second.id).backedUp, false);
  globalThis.localStorage.setItem('wao-workspaces', '{}');
  assert.deepEqual(ui.savedWorkspaces(), []);
});

test('NotFound recovery links, plural rules and registry-generated examples render accessibly', () => {
  const markup = renderToStaticMarkup(React.createElement(ui.NotFound, { path: '#/missing' }));
  for (const href of ['#/', '#/net', '#/connect', '/llms.txt']) assert.ok(markup.includes('href="' + href + '"'));
  assert.equal(ui.plural(1, 'task'), 'task'); assert.equal(ui.plural(0, 'task'), 'tasks'); assert.equal(ui.plural(2, 'voter'), 'voters');
  const absent = renderToStaticMarkup(React.createElement(ui.AgentActionPanel));
  assert.match(absent, /Choose an action/);
  const unknown = renderToStaticMarkup(React.createElement(ui.AgentActionPanel, { capabilityId: 'unknown' }));
  assert.match(unknown, /not present in the capability registry/);
  const known = renderToStaticMarkup(React.createElement(ui.AgentActionPanel, { capabilityId: 'workspaces.connect.rotate', params: { id: ID } }));
  assert.match(known, /MCP/); assert.match(known, /CLI/); assert.match(known, /CURL/);
  assert.match(known, /workspace connect rotate/); assert.match(known, new RegExp('/api/workspaces/' + ID + '/connect/rotate'));
});

test('static root fallback keeps manifest, alternate, noscript and direct non-JS agent links', async () => {
  const html = await readFile(join(root, 'team/index.html'), 'utf8');
  assert.match(html, /<div id="root">\s*<main>/);
  assert.match(html, /<noscript>/);
  assert.match(html, /rel="alternate" href="\/wao-cli.json"/);
  assert.match(html, /rel="manifest" href="\/manifest.json"/);
  for (const path of ['/llms.txt', '/mcp', '/wao-cli.json', '/openapi.json', '/api/public/waos']) assert.ok(html.includes('href="' + path + '"'));
  for (const path of ['team/business.tsx', 'team/team.tsx']) assert.doesNotMatch(await readFile(join(root, path), 'utf8'), /window\.confirm\s*\(/);
});

test('sandbox owner persists across anonymous/authenticated calls and is isolated by sandbox, never by bearer key', () => {
  globalThis.localStorage = storage();
  const first = new Headers(ui.sandboxHeaders());
  const authenticated = new Headers(ui.sandboxHeaders({ Authorization: 'Bearer newly-created-owner-key' }));
  assert.ok(first.get('X-WAO-Sandbox-Owner').length >= 16);
  assert.equal(first.get('X-WAO-Sandbox-Owner'), authenticated.get('X-WAO-Sandbox-Owner'));
  const other = new Headers(ui.sandboxHeaders({ 'X-WAO-Sandbox': 'another-isolated-run' }));
  assert.notEqual(first.get('X-WAO-Sandbox-Owner'), other.get('X-WAO-Sandbox-Owner'));
  const explicit = new Headers(ui.sandboxHeaders({ 'X-WAO-Sandbox-Owner': 'explicit-stable-owner-secret' }));
  assert.equal(explicit.get('X-WAO-Sandbox-Owner'), 'explicit-stable-owner-secret');
  assert.equal(globalThis.location.search.includes(first.get('X-WAO-Sandbox-Owner')), false);
  const oldSearch = globalThis.location.search;
  globalThis.location.search = '';
  assert.equal(new Headers(ui.sandboxHeaders()).has('X-WAO-Sandbox-Owner'), false);
  globalThis.location.search = oldSearch;
});

test('UI payloads omit blank optional URLs and normalize scheme-less workspace addresses before safety validation', async () => {
  const bodies = [];
  globalThis.fetch = async (_path, init) => { bodies.push(JSON.parse(init.body)); return response({ ok: true }); };
  await ui.call('', undefined, { name: 'Fixture business', website: '', description: 'A synthetic workspace description.' });
  assert.equal(Object.hasOwn(bodies[0], 'website'), false);
  await ui.call('/' + ID + '/sources', 'owner', { kind: 'url', url: 'example.org/pricing' });
  assert.equal(bodies[1].url, 'https://example.org/pricing');
  await ui.api('/api/public')('/contributions', { title: 'Synthetic contribution', evidenceUrl: '' });
  assert.equal(Object.hasOwn(bodies[2], 'evidenceUrl'), false);
});


test('workspace UI submissions use the shared registry and aggregate errors before fetching',async()=>{
  let calls=0;globalThis.fetch=async()=>{calls++;return response({ok:true})};
  await assert.rejects(ui.call('/'+ID+'/agents','a'.repeat(64),{name:'x',role:'x',purpose:'x'}),/name.*role.*purpose/i);
  assert.equal(calls,0,'invalid canonical schema input must not reach REST');
});
