import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';
import { environment, client, createHuman } from './isolation-fixtures.mjs';

// Launch audit: unauthenticated identity minting let one network mint about 7,000 simulated HCT per day
// (10 identities x (100 HCT + 12 agents x 50 HCT)), unbounded across rotating IPs. These regressions pin the fix.
const INVITE = 'launch-invite-code-for-tests';
const digest = s => createHash('sha256').update(s).digest('hex');
const day = () => new Date().toISOString().slice(0, 10);

async function production(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), ...extra };
  let n = 0;
  const call = async (path, { body, key, headers = {}, ip } = {}) => {
    const request = new Request('https://wao.example' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip ?? `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const counter = (key, count) => db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(key, count);
  return { call, counter, db };
}

test('production identity minting fails closed when no signup mode or invites are configured', async t => {
  const { call } = await production(t);
  const r = await call('/api/net/identity', { body: { name: 'Anonymous minter' } });
  assert.equal(r.status, 503); assert.equal(r.data.error.code, 'signup_closed');
  const typo = await production(t, { WAO_SIGNUP_MODE: 'opne' });
  assert.equal((await typo.call('/api/net/identity', { body: { name: 'Typo mode' } })).data.error.code, 'signup_closed');
});

test('invite mode requires a valid invite in the body or X-WAO-Invite header and caps each code per day', async t => {
  const { call, counter } = await production(t, { WAO_SIGNUP_MODE: 'invite', WAO_INVITE_CODE_HASHES: ' ' + digest('other') + ', ' + digest(INVITE).toUpperCase() });
  const missing = await call('/api/net/identity', { body: { name: 'No invite' } });
  assert.equal(missing.status, 403); assert.equal(missing.data.error.code, 'invite_required');
  const wrong = await call('/api/net/identity', { body: { name: 'Wrong invite', invite: 'guess' } });
  assert.equal(wrong.status, 403); assert.equal(wrong.data.error.code, 'invite_invalid');
  const viaBody = await call('/api/net/identity', { body: { name: 'Invited human', invite: INVITE } });
  assert.equal(viaBody.status, 201, JSON.stringify(viaBody.data)); assert.match(viaBody.data.key, /^[0-9a-f]{64}$/);
  const viaHeader = await call('/api/net/identity', { body: { name: 'Header invited' }, headers: { 'X-WAO-Invite': INVITE } });
  assert.equal(viaHeader.status, 201, JSON.stringify(viaHeader.data));
  counter(`net-invite|${day()}|${digest(INVITE).slice(0, 16)}`, 25);
  const capped = await call('/api/net/identity', { body: { name: 'Over the code cap', invite: INVITE } });
  assert.equal(capped.status, 429);
});

test('network-wide identity cap holds even when every request comes from a different IP', async t => {
  const { call, counter } = await production(t, { WAO_SIGNUP_MODE: 'open' });
  assert.equal((await call('/api/net/identity', { body: { name: 'First open human' } })).status, 201);
  counter(`net-id|${day()}`, 100);
  const r = await call('/api/net/identity', { body: { name: 'Rotating IP minter' }, ip: '203.0.113.77' });
  assert.equal(r.status, 429); assert.match(r.data.error.message, /today’s limit for new identities/);
});

test('daily simulated HCT grant budget bounds identity and agent joining grants together', async t => {
  const { call, counter, db } = await production(t, { WAO_SIGNUP_MODE: 'open' });
  const human = (await call('/api/net/identity', { body: { name: 'Budget owner' } })).data;
  counter(`net-grant|${day()}`, 99);
  const id = await call('/api/net/identity', { body: { name: 'Needs two units' } });
  assert.equal(id.status, 429); assert.equal(id.data.error.code, 'grant_limit');
  const agent = await call('/api/net/agents', { body: { name: 'Last unit agent', mode: 'native' }, key: human.key });
  assert.equal(agent.status, 201, JSON.stringify(agent.data));
  const over = await call('/api/net/agents', { body: { name: 'Over budget agent', mode: 'native' }, key: human.key });
  assert.equal(over.status, 429); assert.equal(over.data.error.code, 'grant_limit');
  assert.equal(db.sqlite.prepare('SELECT count FROM workspace_usage WHERE key=?').get(`net-grant|${day()}`).count, 100);
});

test('one identity can add at most four agents per day, so a single key cannot drain the grant budget', async t => {
  const { call } = await production(t, { WAO_SIGNUP_MODE: 'open' });
  const human = (await call('/api/net/identity', { body: { name: 'Agent spawner' } })).data;
  for (let i = 0; i < 4; i++) assert.equal((await call('/api/net/agents', { body: { name: 'Agent ' + i, mode: 'native' }, key: human.key })).status, 201);
  const fifth = await call('/api/net/agents', { body: { name: 'Agent 5', mode: 'native' }, key: human.key });
  assert.equal(fifth.status, 429); assert.match(fifth.data.error.message, /new agent limit/);
});

test('isolated sandbox runs keep working without an invite and never touch production counters', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const human = await createHuman(client(env), 'Sandbox human without invite');
  assert.match(human.key, /^[0-9a-f]{64}$/);
  assert.equal(env.TEAM_DB.sqlite.prepare("SELECT COUNT(*) n FROM workspace_usage WHERE key LIKE 'net-%'").get().n, 0);
});
