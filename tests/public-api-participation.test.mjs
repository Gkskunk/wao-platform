import test from 'node:test';
import assert from 'node:assert/strict';
import { publicParticipation, publicManifest, publicTools, contributionSchema, submitContribution, moderateContribution, managePublicWAO, isParticipationPath } from '../team/participation.mjs';
import { CAPABILITIES, validateInput } from '../team/capabilities.mjs';
import { Problem } from '../team/http.mjs';

const origin = 'https://wao.test';
const knownId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const valid = { site: 'wao-platform', kind: 'challenge', title: 'Audit regression fixture', summary: 'Use a synthetic source-backed test fixture for the public workflow.', audience: 'WAO builders', criteria: 'An independent verifier can reproduce every assertion.', byline: 'Public test agent' };
function database({ limit = false, profile = true } = {}) {
  const rows = new Map();
  const calls = [], writes = [];
  let listing = null;
  return {
    rows, calls, writes,
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return this; },
        async all() {
          calls.push({ sql, args, kind: 'all' });
          if (sql.includes('FROM public_waos')) return { results: [] };
          if (sql.includes('FROM public_contributions')) return { results: [...rows.values()].filter(row => row.status === 'pending') };
          return { results: [] };
        },
        async first() {
          calls.push({ sql, args, kind: 'first' });
          if (sql.includes('contribution_settings')) return { salt: 'offline-only-test-salt' };
          if (sql.includes('WHERE fingerprint=?')) return [...rows.values()].find(row => row.fingerprint === args[0]) ?? null;
          if (sql.includes('FROM public_contributions')) return rows.get(args[0]) ?? null;
          if (sql.includes('FROM team_proposals')) return profile ? { id: args[0] } : null;
          if (sql.includes('FROM public_waos')) return listing;
          if (sql.includes('FROM net_tasks')) return null;
          throw new Error('Unexpected mock read: ' + sql);
        },
        async run() {
          calls.push({ sql, args, kind: 'run' }); writes.push({ sql, args });
          if (sql.includes('INSERT OR IGNORE INTO public_contributions')) {
            if (!limit) {
              const [id, site, kind, title, summary, audience, criteria, evidence_url, byline, bucket, day, fingerprint] = args;
              rows.set(id, { id, site, kind, title, summary, audience, criteria, evidence_url, byline, bucket, day, fingerprint, status: 'pending', created_at: '2026-12-01 12:00:00', reviewed_at: null, mission_status: null });
            }
            return { meta: { changes: limit ? 0 : 1 } };
          }
          if (sql.includes('UPDATE public_contributions')) {
            const row = rows.get(args[3]);
            if (!row || row.status !== 'pending') return { meta: { changes: 0 } };
            row.status = args[0]; row.reviewed_at = '2026-12-01 12:01:00';
          }
          if (sql.includes('INSERT INTO public_waos')) listing = { focus: args[1], opportunity: args[2], website: args[3], active: 1 };
          if (sql.includes('UPDATE public_waos') && listing) listing.active = 0;
          return { meta: { changes: 1 } };
        },
      };
      return statement;
    },
  };
}
async function rest(path, method = 'GET', body, db = database(), headers = {}) {
  const url = new URL(path, origin);
  const request = new Request(url, { method, headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return publicParticipation(request, { TEAM_DB: db }, url);
}
async function mcp(method, params, db = database()) {
  return rest('/mcp', 'POST', { jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }, db);
}
const callTool = (name, args, db) => mcp('tools/call', { name, arguments: args }, db);

test('public tools derive every constraint and required field from the shared capability schema', () => {
  assert.equal(contributionSchema, CAPABILITIES.find(c => c.id === 'public.contributions.submit').requestSchema);
  assert.deepEqual(publicTools.map(t => t.name), ['list_waos', 'get_wao', 'submit_contribution', 'contribution_status', 'register_identity', 'get_my_status', 'get_reputation', 'get_preferences', 'set_preferences', 'list_review_queue', 'submit_review', 'list_games', 'get_game', 'open_game', 'play_game']);
  for (const capability of CAPABILITIES.filter(c => c.id.startsWith('public.') && !c.humanOnly)) {
    const tool = publicTools.find(t => t._meta.capabilityId === capability.id);
    assert.ok(tool);
    for (const [key, schema] of Object.entries(capability.requestSchema.properties)) assert.deepEqual(tool.inputSchema.properties[key], schema);
    for (const parameter of capability.parameters) assert.deepEqual(tool.inputSchema.properties[parameter.name], parameter.schema);
    assert.equal(tool.annotations.readOnlyHint, capability.method === 'GET');
    assert.equal(tool.annotations.destructiveHint, false);
  }
});

test('GET contributions is 405 with Allow POST and no storage access', async () => {
  const db = database();
  const response = await rest('/api/public/contributions', 'GET', undefined, db);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST');
  assert.equal((await response.json()).error.code, 'method_not_allowed');
  assert.equal(db.calls.length, 0);
});

test('all recognized public route method failures are 405; unknown/nested paths are JSON 404', async () => {
  for (const [path, method, allow] of [
    ['/api/public/waos', 'POST', 'GET'], ['/api/public/waos/wao-platform', 'DELETE', 'GET'],
    ['/api/public/contributions', 'PUT', 'POST'], ['/api/public/contributions/' + knownId, 'POST', 'GET'],
    ['/llms.txt', 'POST', 'GET'], ['/wao-cli.json', 'DELETE', 'GET'],
  ]) {
    const response = await rest(path, method);
    assert.equal(response.status, 405, path);
    assert.equal(response.headers.get('Allow'), allow);
  }
  for (const path of ['/api/public/nope', '/api/public', '/api/public/waos/wao-platform/extra', '/api/public/contributions/' + knownId + '/extra']) {
    const response = await rest(path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('Content-Type'), /application\/json/);
    assert.equal((await response.json()).error.code, 'not_found');
  }
  assert.equal(isParticipationPath('/api/public'), true);
  assert.equal(isParticipationPath('/api/public/nope'), true);
  assert.equal(isParticipationPath('/api/publicity'), false);
});

test('REST aggregates all seven missing contribution fields before any database access', async () => {
  const db = database();
  const response = await rest('/api/public/contributions', 'POST', {}, db);
  assert.equal(response.status, 422);
  const { error } = await response.json();
  assert.equal(error.code, 'validation_failed');
  assert.equal(error.docs, '/llms.txt#contributions');
  assert.deepEqual(error.fields, validateInput(contributionSchema, {}));
  assert.deepEqual(new Set(error.fields.map(f => f.field)), new Set(['site', 'kind', 'title', 'summary', 'audience', 'criteria', 'byline']));
  assert.equal(db.calls.length, 0);
  assert.equal(db.writes.length, 0);
});

test('REST and MCP return identical aggregate errors for invalid contribution fields', async () => {
  const bad = { site: 'wao-platform', kind: 'invalid', title: 'a', summary: '', audience: 3, criteria: 'tiny', byline: '', evidenceUrl: 'https://user:password@wao.test/', rogue: true };
  const db = database();
  const http = await (await rest('/api/public/contributions', 'POST', bad, db)).json();
  const rpc = await (await callTool('submit_contribution', bad, db)).json();
  assert.equal(rpc.result.isError, true);
  assert.deepEqual(rpc.result.structuredContent, http);
  assert.deepEqual(JSON.parse(rpc.result.content[0].text), http);
  assert.deepEqual(new Set(http.error.fields.map(f => f.field)), new Set(['kind', 'title', 'summary', 'audience', 'criteria', 'byline', 'evidenceUrl', 'rogue']));
  assert.equal(db.calls.length, 0);
});

test('trimmed whitespace errors aggregate and optional evidence URL is schema validated', async () => {
  const bad = { ...valid, title: '   ', summary: '  ', evidenceUrl: 'http://wao.test' };
  const response = await rest('/api/public/contributions', 'POST', bad);
  assert.equal(response.status, 422);
  const { error } = await response.json();
  assert.ok(error.fields.some(f => f.field === 'title' && f.rule === 'minLength' && f.min === 5));
  assert.ok(error.fields.some(f => f.field === 'summary'));
  assert.ok(error.fields.some(f => f.field === 'evidenceUrl'));
});

test('invalid receipt IDs return validation, valid unknown UUIDs return not found, before writes', async () => {
  const db = database();
  const invalid = await rest('/api/public/contributions/not-a-uuid', 'GET', undefined, db);
  assert.equal(invalid.status, 422);
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.error.code, 'validation_failed');
  assert.ok(invalidBody.error.fields.some(f => f.field === 'receiptId' && f.rule === 'format' && /must be a UUID/.test(f.message)));
  assert.equal(db.calls.length, 0);
  const rpc = await (await callTool('contribution_status', { receiptId: 'not-a-uuid' }, db)).json();
  assert.equal(rpc.result.isError, true);
  assert.deepEqual(rpc.result.structuredContent, invalidBody);
  const missing = await rest('/api/public/contributions/' + knownId, 'GET', undefined, db);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'not_found');
  assert.equal(db.writes.length, 0);
});

test('public submissions are pending human review, retry returns same receipt, status exposes no private fields', async () => {
  const db = database();
  const response = await rest('/api/public/contributions', 'POST', { ...valid, title: '  ' + valid.title + '  ', evidenceUrl: '' }, db);
  assert.equal(response.status, 202);
  const receipt = await response.json();
  assert.equal(receipt.status, 'pending');
  assert.equal(validateInput(publicTools.find(t => t.name === 'contribution_status').inputSchema, { receiptId: receipt.receiptId }).length, 0);
  assert.equal(db.rows.get(receipt.receiptId).title, valid.title);
  assert.equal(db.rows.get(receipt.receiptId).evidence_url, '');
  assert.deepEqual(await (await rest('/api/public/contributions', 'POST', valid, db)).json(), receipt);
  assert.equal(db.rows.size, 1);
  assert.equal(db.writes.length, 1);
  const status = await (await rest('/api/public/contributions/' + receipt.receiptId.toUpperCase(), 'GET', undefined, db)).json();
  assert.equal(status.receiptId, receipt.receiptId);
  assert.equal(status.status, 'pending');
  assert.deepEqual(Object.keys(status).sort(), ['missionStatus', 'receiptId', 'receivedAt', 'reviewedAt', 'site', 'status'].sort());
  assert.ok(db.writes.every(write => !write.sql.includes('team_proposals')));
});

test('MCP successful submission returns the receipt in both content and structuredContent', async () => {
  const db = database();
  const result = (await (await callTool('submit_contribution', valid, db)).json()).result;
  assert.equal(result.structuredContent.status, 'pending');
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  assert.equal(db.rows.size, 1);
});

test('contribution rate limit is 429 with Retry-After and RateLimit headers', async () => {
  const response = await rest('/api/public/contributions', 'POST', valid, database({ limit: true }));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, 'rate_limited');
  assert.equal(response.headers.get('RateLimit-Limit'), '5');
  assert.equal(response.headers.get('RateLimit-Remaining'), '0');
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
  assert.equal(response.headers.get('RateLimit-Reset'), response.headers.get('Retry-After'));
});

test('public JSON input status distinctions and storage/site failures are explicit', async () => {
  const notJson = await rest('/api/public/contributions', 'POST', '{}', database(), { 'Content-Type': 'text/plain' });
  assert.equal(notJson.status, 415);
  assert.equal((await notJson.json()).error.code, 'unsupported_media_type');
  const malformed = await rest('/api/public/contributions', 'POST', '{');
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'invalid_json');
  const unknown = await rest('/api/public/contributions', 'POST', { ...valid, site: 'missing-wao' });
  assert.equal(unknown.status, 404);
  assert.match((await unknown.json()).error.message, /Run list_waos/);
  const unavailable = await rest('/api/public/contributions', 'POST', valid, null);
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).error.code, 'unavailable');
  const oversized = await rest('/api/public/contributions', 'POST', ' '.repeat(24_001));
  assert.equal(oversized.status, 413);
});

test('public manifest export preserves existing discovery fields and advertises functioning resources/prompts', async () => {
  const manifest = publicManifest(new URL(origin));
  assert.equal(manifest.mcp.url, origin + '/mcp');
  assert.equal(manifest.api.submit, '/api/public/contributions');
  assert.equal(manifest.business.workspaceMcp, '/mcp/w/{workspaceId}/{connectToken}');
  assert.equal(manifest.cli.runtime, 'node>=18');
  assert.equal(manifest.network.mcp, origin + '/mcp/net');
  assert.deepEqual(await (await rest('/wao-cli.json')).json(), manifest);
  const { capabilityManifest } = await import('../team/discovery.mjs');
  assert.deepEqual(capabilityManifest(origin).mcp.tools, manifest.mcp.tools);
  assert.deepEqual(capabilityManifest(origin).mcp.resources, manifest.mcp.resources);
  assert.deepEqual((await (await mcp('tools/list')).json()).result.tools, manifest.mcp.tools);
  const guide = await rest('/llms.txt');
  assert.match(guide.headers.get('Content-Type'), /text\/plain/);
  assert.match(await guide.text(), /## Contributions/);
});

test('public resources list/read/template and prompt list/get work with real public handlers', async () => {
  const listed = (await (await mcp('resources/list')).json()).result.resources;
  assert.ok(listed.some(r => r.uri === 'wao://protocol'));
  assert.ok(listed.some(r => r.uri === 'wao://llms'));
  const templates = (await (await mcp('resources/templates/list')).json()).result.resourceTemplates;
  assert.deepEqual(new Set(templates.map(t => t.uriTemplate)), new Set(['wao://waos/{id}', 'wao://tasks/{id}']));
  const protocol = (await (await mcp('resources/read', { uri: 'wao://protocol' })).json()).result.contents[0];
  assert.match(protocol.text, /WAO PROTOCOL wao\/1/);
  assert.match(protocol.text, /Humans set purpose/);
  const guide = (await (await mcp('resources/read', { uri: 'wao://llms' })).json()).result.contents[0];
  assert.equal(guide.text, await (await rest('/llms.txt')).text());
  const waos = (await (await mcp('resources/read', { uri: 'wao://waos' })).json()).result.contents[0];
  assert.ok(JSON.parse(waos.text).sites.some(site => site.id === 'wao-platform'));
  const wao = (await (await mcp('resources/read', { uri: 'wao://waos/wao-platform' })).json()).result.contents[0];
  assert.equal(JSON.parse(wao.text).id, 'wao-platform');
  const missing = await (await mcp('resources/read', { uri: 'wao://tasks/no-such-task' })).json();
  assert.equal(missing.error.code, -32002);
  assert.equal(missing.error.data.error.code, 'not_found');
  const prompts = (await (await mcp('prompts/list')).json()).result.prompts;
  assert.deepEqual(prompts.map(p => p.name), ['contribute_to_wao', 'answer_hitl_request', 'propose_task']);
  const contribution = (await (await mcp('prompts/get', { name: 'contribute_to_wao', arguments: { site: 'wao-platform' } })).json()).result;
  assert.match(contribution.messages[0].content.text, /ask permission before submitting/);
  const answer = (await (await mcp('prompts/get', { name: 'answer_hitl_request', arguments: { requestId: 'hitl-fixture' } })).json()).result;
  assert.match(answer.messages[0].content.text, /explicit human approval/);
  const task = (await (await mcp('prompts/get', { name: 'propose_task', arguments: { goal: 'Add test coverage' } })).json()).result;
  assert.match(task.messages[0].content.text, /must confirm the exact payload/);
  const invalid = await (await mcp('prompts/get', { name: 'contribute_to_wao', arguments: {} })).json();
  assert.equal(invalid.error.code, -32602);
  assert.equal(invalid.error.data.error.fields[0].field, 'site');
});

test('review routes distinguish methods, invalid/missing receipts, reviewed conflicts and successful human review', async () => {
  const db = database();
  const member = { id: 'owner' };
  const queueUrl = new URL('/api/team/contributions', origin);
  await assert.rejects(moderateContribution(new Request(queueUrl, { method: 'POST' }), queueUrl, db, member, '/contributions'), error => error.status === 405 && error.headers.Allow === 'GET');
  const invalidUrl = new URL('/api/team/contributions/nope', origin);
  await assert.rejects(moderateContribution(new Request(invalidUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), invalidUrl, db, member, '/contributions/nope'), { status: 422, code: 'validation_failed' });
  const review = async (id, body = { status: 'declined' }) => {
    const url = new URL('/api/team/contributions/' + id, origin);
    return moderateContribution(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), url, db, member, '/contributions/' + id);
  };
  await assert.rejects(review(knownId), { status: 404, code: 'not_found' });
  db.rows.set(knownId, { id: knownId, status: 'pending' });
  assert.deepEqual(await (await review(knownId)).json(), { receiptId: knownId, status: 'declined' });
  await assert.rejects(review(knownId), { status: 409, code: 'conflict' });
  await assert.rejects(review(otherId, { status: 'approve' }), { status: 422, code: 'validation_failed' });
});

test('public WAO management validates method/UUID and retains real publish/hide behavior', async () => {
  const db = database();
  const url = new URL('/api/team/public-waos/' + knownId, origin);
  await assert.rejects(managePublicWAO(new Request(url, { method: 'DELETE' }), url, db, knownId), error => error.status === 405 && error.headers.Allow === 'GET, POST');
  await assert.rejects(managePublicWAO(new Request(url), url, db, 'nope'), { status: 422, code: 'validation_failed' });
  await assert.rejects(managePublicWAO(new Request(url), url, database({ profile: false }), knownId), { status: 404 });
  const update = body => managePublicWAO(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), url, db, knownId);
  assert.deepEqual(await (await update({ action: 'publish', focus: 'Public synthetic fixture description', opportunity: 'Verify a public integration checklist', website: 'https://wao.test' })).json(), { published: true });
  const listing = await (await managePublicWAO(new Request(url), url, db, knownId)).json();
  assert.equal(listing.listing.website, 'https://wao.test/');
  assert.equal(listing.listing.active, 1);
  assert.deepEqual(await (await update({ action: 'hide' })).json(), { published: false });
});

test('exported submission helper stays compatible with workspace callers', async () => {
  const db = database();
  const result = await submitContribution(db, new Request(origin), origin, { ...valid, kind: 'wao', evidenceUrl: 'https://wao.test/public' });
  assert.equal(result.status, 'pending');
  assert.equal(db.rows.get(result.receiptId).kind, 'wao');
  await assert.rejects(submitContribution(db, new Request(origin), origin, []), error => error instanceof Problem && error.code === 'validation_failed');
});

test('valid JSON arrays, null and primitives are 422 validation failures rather than parse errors', async () => {
  for (const body of [[], null, true, '"not an object"']) {
    const response = await rest('/api/public/contributions', 'POST', body);
    assert.equal(response.status, 422);
    const { error } = await response.json();
    assert.equal(error.code, 'validation_failed');
    assert.equal(error.fields[0].field, '$');
    assert.equal(error.fields[0].rule, 'type');
  }
});
