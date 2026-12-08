import test from 'node:test';
import assert from 'node:assert/strict';
import { withSafety } from '../team/safety.mjs';
import { namespaceSql, sandboxDatabase } from '../team/sandbox-db.mjs';
import { client, createHuman, environment, memoryD1, namespaceTables } from './isolation-fixtures.mjs';
import { addOpenProposal } from './helpers/proposals.mjs';

const confirmed = { 'X-WAO-Human-Confirmed': 'true' };
const taskInput = { title: 'Audit isolated local ledger', description: 'Verify local settlement semantics without changing production data.', bounty: 20 };

test('sandbox seed, identities, apps, tasks and review queues never enter production or another run', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const a = client(env, { namespace: 'alpha' }), b = client(env, { namespace: 'beta' });
  const human = await createHuman(a, 'Isolation alpha');
  const app = await a('/api/net/apps', { method: 'POST', auth: human.key, body: { name: 'Isolated daughter' } });
  assert.equal(app.status, 201, await app.clone().text());
  const created = await a('/api/net/tasks', { method: 'POST', auth: human.key, body: taskInput, headers: confirmed });
  assert.equal(created.status, 201, await created.clone().text());
  const aEntities = await (await a('/api/net/entities')).json();
  assert(aEntities.entities.some(e => e.id === human.id));
  assert(aEntities.entities.some(e => e.seed && e.demo));
  const bEntities = await (await b('/api/net/entities')).json();
  assert(!bEntities.entities.some(e => e.id === human.id));
  const prod = client(env, { namespace: '' });
  const production = await (await prod('/api/net/entities')).json();
  assert(!production.entities.some(e => e.id === human.id));
  assert.equal(env.TEAM_DB.sqlite.prepare("SELECT COUNT(*) n FROM net_apps WHERE name='Isolated daughter'").get().n, 0);
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM public_contributions').get().n, 0);
  assert(namespaceTables(env.TEAM_DB).length > 44);
  assert.equal((await a('/api/net/apps')).status, 200);
  const apps = await (await a('/api/net/apps')).json();
  assert(apps.apps.find(a => a.id === 'mother').demo);
});

test('query selection works, mismatched header/query is rejected and caller cannot enter somebody else’s sandbox', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const query = client(env, { namespace: '', owner: 'query-owner-secret-123456' });
  assert.equal((await query('/api/net/entities?sandbox=query-run')).status, 200);
  const other = client(env, { namespace: 'query-run', owner: 'another-owner-secret-1234' });
  assert.equal((await other('/api/net/entities')).status, 403);
  assert.equal((await client(env, { namespace: 'x' })('/api/net/entities?sandbox=y')).status, 400);
  assert.equal((await query('/api/net/entities?sandbox=bad%2Frun')).status, 400);
});

test('POST retry returns exactly the same body/status/headers; payload or path changes conflict', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env);
  const options = { method: 'POST', body: { name: 'Retry identity' }, headers: { 'Idempotency-Key': 'identity-once' } };
  const first = await call('/api/net/identity', options);
  const firstBody = await first.text(); const firstHeaders = [...first.headers];
  const retry = await call('/api/net/identity', options);
  assert.equal(retry.status, first.status);
  assert.equal(await retry.text(), firstBody);
  assert.equal(retry.headers.get('Idempotency-Replayed'), 'true');
  assert.deepEqual([...retry.headers].filter(([name]) => name !== 'idempotency-replayed'), firstHeaders);
  const conflict = await call('/api/net/identity', { ...options, body: { name: 'Changed payload' } });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error.code, 'idempotency_conflict');
  assert.equal((await call('/api/net/apps', options)).status, 409);
  const run = env.TEAM_DB.sqlite.prepare('SELECT prefix FROM wao_sandbox_runs').get();
  assert.equal(env.TEAM_DB.sqlite.prepare(`SELECT COUNT(*) n FROM ${run.prefix}net_entities WHERE name='Retry identity'`).get().n, 1);
});

test('concurrent same-key requests across shared DB execute once; auth and namespace bind the key', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env);
  const options = { method: 'POST', body: { name: 'Concurrent identity' }, headers: { 'Idempotency-Key': 'concurrent-once' } };
  const replies = await Promise.all([call('/api/net/identity', options), call('/api/net/identity', options)]);
  assert.equal(replies[0].status, 201); assert.equal(replies[1].status, 201);
  assert.equal(await replies[0].text(), await replies[1].text());
  const b = client(env, { namespace: 'separate-run' });
  assert.equal((await b('/api/net/identity', options)).status, 201);
  assert.equal((await call('/api/net/identity', { ...options, auth: 'a'.repeat(64) })).status, 201);
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM wao_idempotency').get().n, 3);
});

test('idempotency is bounded and pending uncertain mutations are not re-executed', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env);
  const options = { method: 'POST', body: { name: 'Pending original' }, headers: { 'Idempotency-Key': 'pending-once' } };
  await call('/api/net/identity', options);
  env.TEAM_DB.sqlite.exec("UPDATE wao_idempotency SET state='pending',response=NULL");
  const response = await call('/api/net/identity', options);
  assert.equal(response.status, 409); assert.equal(response.headers.get('Retry-After'), '1');
  assert.equal((await response.json()).error.code, 'idempotency_pending');
  const run = env.TEAM_DB.sqlite.prepare('SELECT prefix FROM wao_sandbox_runs').get();
  assert.equal(env.TEAM_DB.sqlite.prepare(`SELECT COUNT(*) n FROM ${run.prefix}net_entities WHERE name='Pending original'`).get().n, 1);
  const scope = env.TEAM_DB.sqlite.prepare('SELECT scope FROM wao_idempotency').get().scope;
  const insert = env.TEAM_DB.sqlite.prepare('INSERT INTO wao_idempotency(scope,key_hash,payload_hash,expires_at) VALUES(?,?,?,?)');
  for (let i = 0; i < 255; i++) insert.run(scope, 'fixture-' + i, 'hash', Date.now() + 60_000);
  const limited = await call('/api/net/identity', { ...options, headers: { 'Idempotency-Key': 'overflow' } });
  assert.equal(limited.status, 429); assert(limited.headers.has('Retry-After'));
});

test('dry-run validates all errors and successful schema/auth, without writes, dispatch, AI or namespace initialization', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env, { namespace: 'dry-new' });
  const before = env.TEAM_DB.writes;
  const good = await call('/api/net/identity', { method: 'POST', body: { name: 'Dry identity' }, headers: { 'X-WAO-Dry-Run': 'true', 'Idempotency-Key': 'dry' } });
  assert.equal(good.status, 200, await good.clone().text());
  const preview = await good.json(); assert.equal(preview.writes, 0); assert.equal(preview.aiCalls, 0); assert.equal(preview.valid, true);
  const bad = await call('/api/net/tasks', { method: 'POST', body: {}, headers: { 'X-WAO-Dry-Run': 'true' } });
  assert.equal(bad.status, 422); assert((await bad.json()).error.fields.length >= 2);
  assert.equal(env.TEAM_DB.writes, before); assert.equal(namespaceTables(env.TEAM_DB).length, 0); assert.equal(env.AI.calls || 0, 0);
  const initialized = client(env, { namespace: 'dry-existing' }); const human = await createHuman(initialized);
  const writes = env.TEAM_DB.writes;
  const task = await initialized('/api/net/tasks', { method: 'POST', auth: human.key, body: taskInput, headers: { 'X-WAO-Dry-Run': 'true' } });
  assert.equal(task.status, 200, await task.clone().text()); assert.equal(env.TEAM_DB.writes, writes);
  assert.equal((await initialized('/api/net/tasks', { method: 'POST', auth: 'f'.repeat(64), body: taskInput, headers: { 'X-WAO-Dry-Run': 'true' } })).status, 401);
  assert.equal(env.TEAM_DB.writes, writes);
});

test('rate headers and Retry-After accompany 429, preserving identity daily cap', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env);
  for (let i = 0; i < 10; i++) assert.equal((await call('/api/net/identity', { method: 'POST', body: { name: 'Human ' + i } })).status, 201);
  const daily = await call('/api/net/identity', { method: 'POST', body: { name: 'Eleventh human' } });
  assert.equal(daily.status, 429); assert(daily.headers.has('Retry-After')); assert(daily.headers.has('RateLimit-Limit'));
  env.TEAM_DB.sqlite.exec('UPDATE wao_safety_rate SET count=60');
  const rate = await call('/api/net/identity', { method: 'POST', body: { name: 'Rate exhausted' } });
  assert.equal(rate.status, 429); assert.equal(rate.headers.get('RateLimit-Remaining'), '0');
});

test('direct escrow, settlement/stake advance, votes and reputation-changing answers require explicit human attestation', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env); const human = await createHuman(call);
  for (const [path, body] of [
    ['/api/net/tasks', taskInput], ['/api/net/tasks/t-wao101/advance', {}],
    ['/api/net/proposals/p-cap/vote', { option: 'yes', tokens: 1 }], ['/api/net/hitl/hitl-pdu/respond', { response: 'This is a sufficiently detailed human answer.' }],
  ]) {
    const response = await call(path, { method: 'POST', auth: human.key, body });
    assert.equal(response.status, 403, await response.clone().text()); assert.equal((await response.json()).error.code, 'human_confirmation_required');
  }
});

test('prepared action is confirmed by human, committed once, bound to identity, namespace and exact input', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env); const human = await createHuman(call);
  const prepare = await call('/api/net/approvals/prepare', { method: 'POST', auth: human.key, body: { capability: 'tasks.create', params: {}, input: taskInput } });
  assert.equal(prepare.status, 201, await prepare.clone().text()); const approval = await prepare.json(); assert(approval.approvalUrl.includes('/#/net/approvals/'));
  const path = `/api/net/approvals/${approval.approvalId}`;
  const detail = await call(path, { auth: human.key });
  assert.equal(detail.status, 200, await detail.clone().text());
  assert.deepEqual((await detail.json()).action, approval.action);
  assert.equal((await call(path + '/confirm', { method: 'POST', auth: human.key, body: {} })).status, 403);
  const confirmedResponse = await call(path + '/confirm', { method: 'POST', auth: human.key, body: {}, headers: { ...confirmed, 'Idempotency-Key': 'confirmation' } });
  assert.equal(confirmedResponse.status, 200, await confirmedResponse.clone().text()); const token = (await confirmedResponse.json()).approvalToken;
  const confirmedRetry = await call(path + '/confirm', { method: 'POST', auth: human.key, body: {}, headers: { ...confirmed, 'Idempotency-Key': 'confirmation' } });
  assert.equal((await confirmedRetry.json()).approvalToken, token);
  assert.equal((await call(path + '/commit', { method: 'POST', auth: human.key, body: { approvalToken: 'wrong' } })).status, 403);
  assert.equal((await client(env, { namespace: 'other' })(path + '/commit', { method: 'POST', auth: human.key, body: { approvalToken: token } })).status, 404);
  const first = await call(path + '/commit', { method: 'POST', auth: human.key, body: { approvalToken: token } });
  assert.equal(first.status, 201, await first.clone().text());
  const retry = await call(path + '/commit', { method: 'POST', auth: human.key, body: { approvalToken: token } });
  assert.equal(retry.status, first.status); assert.equal(await retry.text(), await first.text());
  const tasks = await (await call('/api/net/tasks')).json(); assert.equal(tasks.tasks.filter(t => t.title === taskInput.title).length, 1);
});

test('agent approval can only be confirmed by its owning human, not agent or unrelated human', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env); const human = await createHuman(call); const unrelated = await createHuman(call, 'Other human');
  const agent = await (await call('/api/net/agents', { method: 'POST', auth: human.key, body: { name: 'Owned voter' } })).json();
  const prepare = await call('/api/net/approvals/prepare', { method: 'POST', auth: agent.agentKey, body: { capability: 'proposals.vote', params: { id: addOpenProposal(env.TEAM_DB.sqlite, 'test-run') }, input: { option: 'yes', tokens: 1 } } });
  assert.equal(prepare.status, 201, await prepare.clone().text()); const id = (await prepare.json()).approvalId;
  for (const key of [agent.agentKey, unrelated.key]) assert.equal((await call(`/api/net/approvals/${id}/confirm`, { method: 'POST', auth: key, body: {}, headers: confirmed })).status, 403);
  const approved = await call(`/api/net/approvals/${id}/confirm`, { method: 'POST', auth: human.key, body: {}, headers: confirmed });
  assert.equal(approved.status, 200, await approved.clone().text()); const token = (await approved.json()).approvalToken;
  assert.equal((await call(`/api/net/approvals/${id}/commit`, { method: 'POST', auth: human.key, body: { approvalToken: token } })).status, 404);
  const committed = await call(`/api/net/approvals/${id}/commit`, { method: 'POST', auth: agent.agentKey, body: { approvalToken: token } });
  assert.equal(committed.status, 200, await committed.clone().text());
});

test('cleanup deletes only the owner run; next access purges expired namespace without touching production seeds', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close()); const call = client(env); await createHuman(call);
  const count = env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM net_entities').get().n;
  const other = client(env, { namespace: 'test-run', owner: 'other-sandbox-owner-12345' });
  assert.equal((await other('/api/net/sandbox', { method: 'DELETE', headers: confirmed })).status, 403);
  const removed = await call('/api/net/sandbox', { method: 'DELETE', headers: confirmed });
  assert.equal(removed.status, 200, await removed.clone().text()); assert.equal(namespaceTables(env.TEAM_DB).length, 0);
  assert.equal((await client(env, { namespace: '' })('/api/net/sandbox', { method: 'DELETE', headers: confirmed })).status, 403);
  await createHuman(call, 'Expiring human'); env.TEAM_DB.sqlite.exec('UPDATE wao_sandbox_runs SET expires_at=0');
  const access = await call('/api/net/entities'); assert.equal(access.status, 200, await access.clone().text());
  assert(!(await access.json()).entities.some(e => e.name === 'Expiring human'));
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM net_entities').get().n, count);
});

test('namespace SQL preserves quoted text and rewrites FTS/trigger identifiers; cross-namespace batches fail closed', async t => {
  const db = memoryD1(); t.after(() => db.close());
  const prefix = 'waos_' + 'a'.repeat(24) + '_';
  const sql = namespaceSql("SELECT bm25(workspace_chunks), 'net_entities' FROM workspace_chunks WHERE workspace_chunks MATCH ?", prefix);
  assert(sql.includes('bm25(' + prefix + 'workspace_chunks)')); assert(sql.includes("'net_entities'"));
  assert.throws(() => namespaceSql('SELECT * FROM sqlite_master', prefix));
  assert.throws(() => namespaceSql('ATTACH DATABASE ? AS prod', prefix));
  const a = sandboxDatabase(db, prefix), b = sandboxDatabase(db, 'waos_' + 'b'.repeat(24) + '_');
  assert.throws(() => a.batch([b.prepare('SELECT 1')]));
  assert.throws(() => sandboxDatabase(db, prefix, true).prepare('UPDATE net_entities SET hct=999'));
});
