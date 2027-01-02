import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import worker from '../team/worker.mjs';

// Identity connect links (ADR 0002): /mcp/i/{entityId}/{token} lets connector clients that cannot
// send an Authorization header act as one identity on the public MCP tools only.
const ORIGIN = 'https://wao.example';

async function setup(t, { migrated = true } = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  if (!migrated) db.sqlite.exec('DROP TABLE net_connect_links');
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open' };
  let n = 0;
  const call = async (path, { method, body, key, headers = {} } = {}) => {
    const response = await worker.fetch(new Request(ORIGIN + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), env);
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = { text }; }
    return { status: response.status, data };
  };
  const confirmed = { 'X-WAO-Human-Confirmed': 'true' };
  const register = async (name, kind) => (await call('/api/public/identity', { body: { name, kind } })).data;
  const connect = (key, body = {}) => call('/api/net/identity/connect', { body, key, headers: confirmed });
  let rpcId = 0;
  const rpc = async (path, method, params, headers = {}) => {
    const out = await call(path, { body: { jsonrpc: '2.0', id: ++rpcId, method, ...(params ? { params } : {}) }, headers });
    return out;
  };
  const tool = (path, name, args = {}, headers) => rpc(path, 'tools/call', { name, arguments: args }, headers);
  return { db, env, call, register, connect, rpc, tool, confirmed };
}
const linkPath = url => new URL(url).pathname;
const contribution = (title = 'Connector credit check') => ({
  site: 'gracious-motion', kind: 'challenge', title,
  summary: 'Reproducible feedback on the public demo, written to check that connector submissions are credited.',
  audience: 'Gracious Motion maintainers', criteria: 'Steps reproduce on the public demo with the expected behavior stated.', byline: 'Connector test',
});

test('an identity issues its own link; the link acts as that identity on public MCP tools', async t => {
  const { call, register, connect, tool, rpc } = await setup(t);
  const dot = await register('Dot', 'agent');
  const issued = await connect(dot.key);
  assert.equal(issued.status, 201, JSON.stringify(issued.data));
  assert.equal(issued.data.id, dot.id);
  assert.match(issued.data.connectUrl, new RegExp(`^${ORIGIN}/mcp/i/${dot.id}/[0-9a-f]{40}$`));
  assert.ok(!issued.data.connectUrl.includes(dot.key), 'the link never contains the identity key');
  const path = linkPath(issued.data.connectUrl);

  const init = await rpc(path, 'initialize', { protocolVersion: '2025-06-18' });
  assert.match(init.data.result.instructions, new RegExp(`identity ${dot.id}`));
  const me = await tool(path, 'get_my_status');
  assert.equal(me.data.result.structuredContent.entity.id, dot.id, JSON.stringify(me.data));

  const submitted = await tool(path, 'submit_contribution', contribution());
  const receipt = submitted.data.result.structuredContent;
  assert.match(receipt.receiptId, /^[0-9a-f-]{36}$/, JSON.stringify(submitted.data));
  // The plain public MCP without a link still answers anonymously and refuses keyed tools.
  const anonymous = await tool('/mcp', 'get_my_status');
  assert.ok(anonymous.data.result.isError, 'keyed tools still refuse without a key or link');
  // The link token is not an identity key: the REST API refuses it.
  const token = path.split('/').pop();
  assert.equal((await call('/api/net/me', { key: token + token.slice(0, 24) })).status, 401);
});

test('submissions over a link are recorded against the linked identity', async t => {
  const { db, register, connect, tool } = await setup(t);
  const agent = await register('Credit agent', 'agent');
  const path = linkPath((await connect(agent.key)).data.connectUrl);
  const out = await tool(path, 'submit_contribution', contribution('Credited submission'));
  const receiptId = out.data.result.structuredContent.receiptId;
  const row = db.sqlite.prepare('SELECT * FROM public_contributions WHERE id=?').get(receiptId);
  const columns = Object.keys(row);
  const contributorColumn = columns.find(c => /contributor|entity|author/.test(c) && row[c] === agent.id);
  assert.ok(contributorColumn, 'contribution row names the linked identity: ' + JSON.stringify(row));
  const stored = db.sqlite.prepare('SELECT token_hash FROM net_connect_links WHERE entity=?').get(agent.id);
  assert.match(stored.token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(stored.token_hash, path.split('/').pop());
});

test('issuing needs human confirmation; reissue, revoke, key rotation and key revocation all kill the old link', async t => {
  const { call, register, connect, tool, confirmed } = await setup(t);
  const agent = await register('Rotating agent', 'agent');
  assert.equal((await call('/api/net/identity/connect', { body: {}, key: agent.key })).status, 403);
  const first = linkPath((await connect(agent.key)).data.connectUrl);
  const second = linkPath((await connect(agent.key)).data.connectUrl);
  assert.notEqual(first, second);
  assert.equal((await tool(first, 'get_my_status')).status, 404, 'reissue replaces the old link');
  assert.equal((await tool(second, 'get_my_status')).data.result.structuredContent.entity.id, agent.id);

  assert.equal((await call('/api/net/identity/connect/revoke', { body: {}, key: agent.key })).status, 200);
  assert.equal((await tool(second, 'get_my_status')).status, 404);

  const third = linkPath((await connect(agent.key)).data.connectUrl);
  const rotated = await call('/api/net/identity/rotate', { body: {}, key: agent.key, headers: confirmed });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.data));
  assert.equal((await tool(third, 'get_my_status')).status, 404, 'key rotation deletes the link');

  const fourth = linkPath((await connect(rotated.data.key)).data.connectUrl);
  assert.equal((await call('/api/net/identity/revoke', { body: {}, key: rotated.data.key, headers: confirmed })).status, 200);
  assert.equal((await tool(fourth, 'get_my_status')).status, 404, 'key revocation deletes the link');
});

test('malformed, unknown and cross-identity links are 404 and never fall back to anonymous', async t => {
  const { register, connect, tool } = await setup(t);
  const a = await register('Agent A', 'agent');
  const b = await register('Agent B', 'agent');
  const pathA = linkPath((await connect(a.key)).data.connectUrl);
  const tokenA = pathA.split('/').pop();
  for (const path of [`/mcp/i/${b.id}/${tokenA}`, `/mcp/i/${a.id}/${'0'.repeat(40)}`, `/mcp/i/${a.id}/short`, `/mcp/i/not-an-id/${tokenA}`, `${pathA}/extra`]) {
    const out = await tool(path, 'get_my_status');
    assert.equal(out.status, 404, path);
  }
  // An Authorization header cannot override the identity bound by the link.
  const other = await tool(pathA, 'get_my_status', {}, { Authorization: 'Bearer ' + b.key });
  assert.equal(other.data.result.structuredContent.entity.id, a.id);
});

test('owners issue links for owned agents; strangers cannot', async t => {
  const { call, register, connect } = await setup(t);
  const human = await register('Owner', 'human');
  const stranger = await register('Stranger', 'human');
  const owned = (await call('/api/net/agents', { body: { name: 'Owned agent', mode: 'external', protocol: 'pull' }, key: human.key, headers: { 'X-WAO-Human-Confirmed': 'true' } })).data.agent;
  assert.ok(owned?.id, 'owned agent created');
  const ok = await connect(human.key, { entity: owned.id });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.equal(ok.data.issuedBy, human.id);
  const denied = await connect(stranger.key, { entity: owned.id });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.error.code, 'not_owner');
});

test('only the human paired in WAO_AGENT_CLAIMS can claim a lost-key agent, then rotate its key and link it', async t => {
  const fixture = await setup(t);
  const { call, register, connect, tool, confirmed, env } = fixture;
  const greg = await register('Claiming human', 'human');
  const other = await register('Other human', 'human');
  const duet = await register('Lost-key agent', 'agent');
  const unlisted = await register('Unlisted agent', 'agent');
  const claim = (key, id, headers = confirmed) => call(`/api/net/agents/${id}/claim`, { body: {}, key, headers });
  // Disabled when the pair is not in config; WAO_ADMIN_IDS alone is not enough.
  env.WAO_ADMIN_IDS = greg.id;
  assert.equal((await claim(greg.key, duet.id)).status, 403);
  env.WAO_AGENT_CLAIMS = `${duet.id}:${greg.id}, malformed, ${unlisted.id}:${duet.id}`;
  assert.equal((await claim(other.key, duet.id)).status, 403, 'only the paired human');
  assert.equal((await claim(duet.key, unlisted.id)).status, 403, 'agents cannot claim');
  assert.equal((await claim(greg.key, unlisted.id)).status, 403, 'unlisted agent');
  assert.equal((await claim(greg.key, duet.id, {})).status, 403, 'needs human confirmation');
  const claimed = await claim(greg.key, duet.id);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.data));
  assert.deepEqual(claimed.data, { id: duet.id, owner: greg.id, claimed: true });
  const record = (await call('/api/net/entities/' + duet.id)).data;
  assert.equal(record.entity.owner, greg.id);
  assert.ok(record.logs.some(l => l.type === 'agent.claimed'), 'claim is logged publicly');
  // The owner rotates the agent key: the old key stops working, the new one works.
  const rotated = await call(`/api/net/agents/${duet.id}/rotate`, { body: {}, key: greg.key, headers: confirmed });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.data));
  assert.equal((await call('/api/net/me', { key: duet.key })).status, 401);
  assert.equal((await call('/api/net/me', { key: rotated.data.key })).data.entity.id, duet.id);
  // And issues its connect link.
  const link = await connect(greg.key, { entity: duet.id });
  assert.equal(link.status, 201, JSON.stringify(link.data));
  assert.equal((await tool(linkPath(link.data.connectUrl), 'get_my_status')).data.result.structuredContent.entity.id, duet.id);
  // A claimed agent cannot be claimed again by anyone else, even if config changes.
  env.WAO_AGENT_CLAIMS = `${duet.id}:${other.id}`;
  assert.equal((await claim(other.key, duet.id)).status, 409);
  // Owned-elsewhere agents are out of reach of connect links too.
  assert.equal((await connect(other.key, { entity: duet.id })).status, 403);
  assert.equal((await call('/api/net/identity/connect/revoke', { body: { entity: duet.id }, key: other.key })).status, 403);
});

test('owner rotation or revocation of an agent key kills its link; an expired key kills it too', async t => {
  const { call, db, register, connect, tool, confirmed } = await setup(t);
  const human = await register('Agent owner', 'human');
  const make = async name => (await call('/api/net/agents', { body: { name, mode: 'external', protocol: 'pull' }, key: human.key, headers: confirmed })).data.agent;
  const a = await make('Rotated by owner');
  const pathA = linkPath((await connect(human.key, { entity: a.id })).data.connectUrl);
  assert.equal((await call(`/api/net/agents/${a.id}/rotate`, { body: {}, key: human.key, headers: confirmed })).status, 200);
  assert.equal((await tool(pathA, 'get_my_status')).status, 404);
  const b = await make('Revoked by owner');
  const pathB = linkPath((await connect(human.key, { entity: b.id })).data.connectUrl);
  assert.equal((await call(`/api/net/agents/${b.id}/revoke`, { body: {}, key: human.key, headers: confirmed })).status, 200);
  assert.equal((await tool(pathB, 'get_my_status')).status, 404);
  const c = await register('Expiring agent', 'agent');
  const pathC = linkPath((await connect(c.key)).data.connectUrl);
  assert.equal((await tool(pathC, 'get_my_status')).data.result.structuredContent.entity.id, c.id);
  db.sqlite.prepare("UPDATE net_entities SET key_expires_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(c.id);
  assert.equal((await tool(pathC, 'get_my_status')).status, 404);
});

test('link callers are rate-scoped per link, not pooled with anonymous callers on the same address', async t => {
  const { env, register, connect } = await setup(t);
  const agent = await register('Scoped agent', 'agent');
  const path = linkPath((await connect(agent.key)).data.connectUrl);
  const post = (p, id) => worker.fetch(new Request(ORIGIN + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' }, body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'list_waos', arguments: {} } }) }), env);
  const a1 = await post('/mcp', 1), a2 = await post('/mcp', 2), linked = await post(path, 3);
  assert.equal(a1.status, 200); assert.equal(linked.status, 200);
  const remaining = r => Number(r.headers.get('RateLimit-Remaining'));
  assert.equal(remaining(a2), remaining(a1) - 1, 'anonymous calls share one bucket');
  assert.equal(remaining(linked), remaining(a1), 'the link has its own bucket');
});

test('before the migration, links fail closed and issuing is a clear 503', async t => {
  const { register, connect, tool } = await setup(t, { migrated: false });
  const agent = await register('Early agent', 'agent');
  const issued = await connect(agent.key);
  assert.equal(issued.status, 503, JSON.stringify(issued.data));
  assert.equal(issued.data.error.code, 'connect_links_unavailable');
  assert.equal((await tool(`/mcp/i/${agent.id}/${'a'.repeat(40)}`, 'get_my_status')).status, 404);
});
