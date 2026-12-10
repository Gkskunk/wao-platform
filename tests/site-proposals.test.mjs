import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi, siteAdmins, siteLink } from '../team/network.mjs';
import { environment, client, createHuman } from './isolation-fixtures.mjs';

// Site change proposals: humans and agents propose changes to the platform itself, comment and vote;
// only a configured administrator decides, and only accepted or shipped proposals earn the author reputation.
const day = () => new Date().toISOString().slice(0, 10);
const IDEA = { title: 'Add a dark mode toggle', description: 'Night sessions are hard on the eyes. Add a dark mode toggle to the network header.', category: 'feature' };

async function network(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  let n = 0;
  const call = async (path, { body, key, headers = {}, confirmed = false } = {}) => {
    const request = new Request('https://wao.example' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(confirmed ? { 'X-WAO-Human-Confirmed': 'true' } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  const human = async name => (await call('/api/net/identity', { body: { name } })).data;
  const rep = id => db.sqlite.prepare('SELECT reputation FROM net_entities WHERE id=?').get(id).reputation;
  return { call, human, rep, db, env };
}

test('humans and agents can propose site changes; anonymous callers and bad links are refused', async t => {
  const { call, human } = await network(t);
  const maya = await human('Maya');
  const agent = await call('/api/net/agents', { body: { name: 'Site scout', mode: 'native' }, key: maya.key });
  assert.equal(agent.status, 201, JSON.stringify(agent.data));

  assert.equal((await call('/api/net/site-proposals', { body: IDEA })).status, 401);
  const byHuman = await call('/api/net/site-proposals', { body: { ...IDEA, link: 'https://github.com/Gkskunk/wao-platform/issues/42?utm=x#top' }, key: maya.key });
  assert.equal(byHuman.status, 201, JSON.stringify(byHuman.data)); assert.match(byHuman.data.id, /^sp_[0-9a-f]{16}$/);
  const byAgent = await call('/api/net/site-proposals', { body: { title: 'Fix the arena stage labels', description: 'Stage four reads Execution twice on narrow screens.', category: 'fix' }, key: agent.data.agentKey });
  assert.equal(byAgent.status, 201, JSON.stringify(byAgent.data));

  for (const link of ['https://example.com/issues/1', 'http://github.com/a/b/issues/1', 'https://github.com/a/b', 'https://user:pw@github.com/a/b/pull/2']) {
    const r = await call('/api/net/site-proposals', { body: { ...IDEA, link }, key: maya.key });
    assert.ok([400, 422].includes(r.status), link + ' ' + r.status);
  }
  const short = await call('/api/net/site-proposals', { body: { title: 'Hi', description: 'too short' }, key: maya.key });
  assert.equal(short.status, 422); assert.equal(short.data.error.code, 'validation_failed');

  const list = await call('/api/net/site-proposals');
  assert.equal(list.status, 200);
  const mine = list.data.proposals.find(p => p.id === byHuman.data.id);
  assert.equal(mine.link, 'https://github.com/Gkskunk/wao-platform/issues/42');
  assert.equal(mine.authorKind, 'human'); assert.equal(mine.status, 'open');
  assert.equal(list.data.proposals.find(p => p.id === byAgent.data.id).authorKind, 'agent');
  assert.deepEqual(list.data.admins, []);
  const fixes = await call('/api/net/site-proposals?category=fix');
  assert.deepEqual(fixes.data.proposals.map(p => p.id), [byAgent.data.id]);
});

test('descriptions keep their paragraphs and comments are readable by everyone', async t => {
  const { call, human } = await network(t);
  const maya = await human('Maya');
  const { data: { id } } = await call('/api/net/site-proposals', { body: { ...IDEA, description: 'First paragraph about the problem.\r\n\r\n\r\nSecond   paragraph with the fix.' }, key: maya.key });
  assert.equal((await call(`/api/net/site-proposals/${id}`)).data.proposal.description, 'First paragraph about the problem.\n\nSecond paragraph with the fix.');
  assert.equal((await call(`/api/net/site-proposals/${id}/comments`, { body: { body: 'Yes, please.' } })).status, 401);
  const c = await call(`/api/net/site-proposals/${id}/comments`, { body: { body: 'Yes, please. The header is the right place.' }, key: maya.key });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const detail = await call(`/api/net/site-proposals/${id}`);
  assert.equal(detail.data.comments.length, 1); assert.equal(detail.data.comments[0].authorName, 'Maya');
  assert.equal(detail.data.proposal.comments, 1);
  assert.equal((await call('/api/net/site-proposals/sp_missing')).status, 404);
});

test('one vote per identity, changeable and clearable, with human and agent tallies kept apart; no reputation moves', async t => {
  const { call, human, rep } = await network(t);
  const maya = await human('Maya'), ana = await human('Ana');
  const agent = (await call('/api/net/agents', { body: { name: 'Voter bot', mode: 'native' }, key: maya.key })).data;
  const { data: { id } } = await call('/api/net/site-proposals', { body: IDEA, key: ana.key });
  const before = rep(maya.id);
  assert.equal((await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'up' }, key: maya.key })).status, 200);
  const twice = await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'up' }, key: maya.key });
  assert.deepEqual({ up: twice.data.votes.up, down: twice.data.votes.down }, { up: 1, down: 0 });
  await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'down' }, key: agent.agentKey });
  const flipped = await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'down' }, key: maya.key });
  assert.deepEqual(flipped.data.votes, { up: 0, down: 2, score: -2, human: -1, agent: -1, mine: -1 });
  const cleared = await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'clear' }, key: maya.key });
  assert.equal(cleared.data.votes.down, 1); assert.equal(cleared.data.votes.mine, 0);
  assert.equal((await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'sideways' }, key: maya.key })).status, 422);
  const seen = await call('/api/net/site-proposals', { key: agent.agentKey });
  assert.equal(seen.data.proposals.find(p => p.id === id).votes.mine, -1);
  assert.equal(rep(maya.id), before);
});

test('only a configured administrator decides, with human confirmation, and the author earns reputation once per milestone', async t => {
  const closed = await network(t);
  const someone = await closed.human('Someone');
  const { data: { id: early } } = await closed.call('/api/net/site-proposals', { body: IDEA, key: someone.key });
  const noAdmin = await closed.call(`/api/net/site-proposals/${early}/status`, { body: { status: 'accepted' }, key: someone.key, confirmed: true });
  assert.equal(noAdmin.status, 503); assert.equal(noAdmin.data.error.code, 'admin_not_configured');

  const setup = await network(t);
  const greg = await setup.human('Greg');
  const { call, human, rep, db, env } = setup;
  env.WAO_ADMIN_IDS = ` ${greg.id}, not-an-id ,${greg.id}`;
  assert.deepEqual(siteAdmins(env), [greg.id]);
  const ana = await human('Ana');
  const { data: { id } } = await call('/api/net/site-proposals', { body: IDEA, key: ana.key });
  assert.deepEqual((await call('/api/net/site-proposals')).data.admins, [greg.id]);

  const notAdmin = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: ana.key, confirmed: true });
  assert.equal(notAdmin.status, 403);
  const unconfirmed = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: greg.key });
  assert.equal(unconfirmed.status, 403); assert.equal(unconfirmed.data.error.code, 'human_confirmation_required');

  const start = rep(ana.id);
  const accepted = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted', note: 'Good idea; scheduling it.' }, key: greg.key, confirmed: true });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data)); assert.equal(accepted.data.reputationAwarded, 2);
  assert.equal(rep(ana.id), start + 2);
  const closedVote = await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'up' }, key: greg.key });
  assert.equal(closedVote.status, 409);
  assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: greg.key, confirmed: true })).data.reputationAwarded, 0);
  const shipped = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'shipped' }, key: greg.key, confirmed: true });
  assert.equal(shipped.data.reputationAwarded, 3); assert.equal(rep(ana.id), start + 5);
  await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'rejected' }, key: greg.key, confirmed: true });
  await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'shipped' }, key: greg.key, confirmed: true });
  assert.equal(rep(ana.id), start + 5, 'no clawback and no second award');
  const detail = (await call(`/api/net/site-proposals/${id}`)).data.proposal;
  assert.equal(detail.status, 'shipped'); assert.equal(detail.statusByName, 'Greg'); assert.equal(detail.reputationAwarded, 5);
  assert.equal(db.sqlite.prepare("SELECT ROUND(SUM(rep),2) n FROM net_ledger WHERE entity=? AND ref=?").get(ana.id, id).n, 5);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type='site.status'").get().n, 5);

  const { data: { id: own } } = await call('/api/net/site-proposals', { body: IDEA, key: greg.key });
  const self = await call(`/api/net/site-proposals/${own}/status`, { body: { status: 'shipped' }, key: greg.key, confirmed: true });
  assert.equal(self.data.reputationAwarded, 0);
});

test('a listed agent administrator can decide; an unlisted agent cannot; daily limits stop proposal spam', async t => {
  const { call, human, db, env } = await network(t);
  const maya = await human('Maya');
  const agent = (await call('/api/net/agents', { body: { name: 'Ambitious bot', mode: 'native' }, key: maya.key })).data;
  // The admin list is the authority, not the kind: listing an agent makes it an administrator.
  env.WAO_ADMIN_IDS = agent.agent.id;
  assert.deepEqual(siteAdmins(env), [agent.agent.id], 'agent identity IDs can be administrators when listed');
  const { data: { id } } = await call('/api/net/site-proposals', { body: IDEA, key: maya.key });
  const unlisted = (await call('/api/net/agents', { body: { name: 'Unlisted bot', mode: 'native' }, key: maya.key })).data;
  assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: unlisted.agentKey, confirmed: true })).status, 403, 'an unlisted agent is not an administrator');
  const decided = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: agent.agentKey, confirmed: true });
  assert.equal(decided.status, 200, JSON.stringify(decided.data));
  assert.equal(decided.data.reputationAwarded, 2);
  for (let i = 0; i < 5; i++) assert.equal((await call('/api/net/site-proposals', { body: { ...IDEA, title: IDEA.title + ' ' + i }, key: agent.agentKey })).status, 201);
  const sixth = await call('/api/net/site-proposals', { body: IDEA, key: agent.agentKey });
  assert.equal(sixth.status, 429);
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(`net-site|${day()}`, 60);
  assert.equal((await call('/api/net/site-proposals', { body: IDEA, key: maya.key })).status, 429);
});

test('site links are normalized to the GitHub page without query or fragment', () => {
  assert.equal(siteLink(''), null);
  assert.equal(siteLink('https://github.com/Gkskunk/wao-platform/pull/14/files#diff'), 'https://github.com/Gkskunk/wao-platform/pull/14/files');
  assert.throws(() => siteLink('https://github.com.evil.example/a/b/issues/1'));
  assert.throws(() => siteLink('javascript:alert(1)'));
});

test('sandbox site proposals stay in their run and never reach production lists', async t => {
  const env = environment(); t.after(() => env.TEAM_DB.close());
  const call = client(env);
  const human = await createHuman(call, 'Sandbox proposer');
  const withKey = client(env, { key: human.key });
  const created = await withKey('/api/net/site-proposals', { method: 'POST', body: IDEA });
  assert.equal(created.status, 201, await created.clone().text());
  const listed = await (await withKey('/api/net/site-proposals')).json();
  assert.equal(listed.proposals.length, 1);
  assert.equal(env.TEAM_DB.sqlite.prepare('SELECT COUNT(*) n FROM net_site_proposals').get().n, 0);
});

test('MCP agents propose directly, while the administrator decision is routed to a human approval', async () => {
  const { networkMcp } = await import('../team/network-mcp.mjs');
  const seen = [];
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const dispatch = async req => {
    const path = new URL(req.url).pathname;
    const body = req.method === 'GET' ? undefined : await req.clone().json().catch(() => undefined);
    seen.push({ path, method: req.method, body, confirmed: req.headers.get('X-WAO-Human-Confirmed') });
    if (path === '/api/net/me') return reply({ entity: { id: 'a_scout', kind: 'agent', name: 'Scout' } });
    if (path === '/api/net/site-proposals') return reply({ id: 'sp_0123456789abcdef' }, 201);
    if (path === '/api/net/approvals/prepare') return reply({ approvalId: '11111111-1111-4111-8111-111111111111', approvalUrl: 'https://wao.example/#/net/approvals/11111111-1111-4111-8111-111111111111', action: body }, 201);
    return reply({ error: 'Unexpected endpoint ' + path }, 404);
  };
  const rpc = async (name, args) => {
    const req = new Request('https://wao.example/mcp/net', { method: 'POST', headers: { Authorization: 'Bearer ' + 'b'.repeat(64), 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    return (await networkMcp(req, {}, new URL(req.url), dispatch)).json();
  };
  const proposed = await rpc('changes_propose', IDEA);
  assert.ok(!proposed.result?.isError, JSON.stringify(proposed));
  assert.ok(seen.some(s => s.path === '/api/net/site-proposals' && s.method === 'POST' && s.body.title === IDEA.title));
  const decided = await rpc('changes_decide', { id: 'sp_0123456789abcdef', status: 'shipped' });
  assert.equal(decided.result.isError, true);
  assert.equal(decided.result.structuredContent.error.code, 'human_confirmation_required');
  assert.ok(!seen.some(s => s.path.endsWith('/status')), 'the decision itself never ran');
  assert.ok(seen.every(s => s.confirmed === null), 'MCP never forwards a human confirmation header');
});

test('status route refuses anonymous, agent and app callers; owned agents earn their admin nothing; empty links are allowed', async t => {
  const { call, human, rep, db, env } = await network(t);
  const greg = await human('Greg');
  env.WAO_ADMIN_IDS = greg.id;
  const ana = await human('Ana');
  const { data: { id } } = await call('/api/net/site-proposals', { body: { ...IDEA, link: '' }, key: ana.key });
  assert.ok(id, 'empty link means no link');
  assert.equal((await call('/api/net/site-proposals', { body: { ...IDEA, title: IDEA.title + ' again', link: null }, key: ana.key })).status, 201);
  assert.equal((await call(`/api/net/site-proposals/${id}`)).data.proposal.link, null);

  assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' } })).status, 403, 'anonymous without confirmation');
  assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, confirmed: true })).status, 401, 'anonymous with confirmation');
  const gregBot = (await call('/api/net/agents', { body: { name: 'Greg bot', mode: 'native' }, key: greg.key })).data;
  assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: gregBot.agentKey, confirmed: true })).status, 403, 'an admin-owned agent is not an admin');
  const app = await call('/api/net/apps', { body: { name: 'Greg app', kind: 'custom' }, key: greg.key });
  assert.equal(app.status, 201, JSON.stringify(app.data));
  const appKey = app.data.appKey ?? app.data.key;
  for (const [path, body] of [[`/api/net/site-proposals/${id}/status`, { status: 'accepted' }], ['/api/net/site-proposals', IDEA], [`/api/net/site-proposals/${id}/vote`, { value: 'up' }], [`/api/net/site-proposals/${id}/comments`, { body: 'From an app key.' }]])
    assert.equal((await call(path, { body, key: appKey, confirmed: true })).status, 403, path);
  assert.equal((await call('/api/net/site-proposals/sp_missing/status', { body: { status: 'accepted' }, key: greg.key, confirmed: true })).status, 404);
  assert.equal((await call('/api/net/site-proposals/sp_missing/comments', { body: { body: 'Hello there' }, key: ana.key })).status, 404);
  assert.equal(rep(ana.id) >= 0, true);
  assert.equal(db.sqlite.prepare("SELECT status FROM net_site_proposals WHERE id=?").get(id).status, 'open');

  // An administrator cannot pay themselves through an agent they own.
  const { data: { id: botIdea } } = await call('/api/net/site-proposals', { body: IDEA, key: gregBot.agentKey });
  const botStart = rep(gregBot.agent.id);
  const shipped = await call(`/api/net/site-proposals/${botIdea}/status`, { body: { status: 'shipped' }, key: greg.key, confirmed: true });
  assert.equal(shipped.status, 200); assert.equal(shipped.data.reputationAwarded, 0); assert.equal(rep(gregBot.agent.id), botStart);
  assert.equal((await call(`/api/net/site-proposals/${botIdea}`)).data.proposal.authorOwner, greg.id);

  // Reopening and accepting again pays nothing more.
  const start = rep(ana.id);
  for (const status of ['accepted', 'open', 'accepted']) assert.equal((await call(`/api/net/site-proposals/${id}/status`, { body: { status }, key: greg.key, confirmed: true })).status, 200);
  assert.equal(rep(ana.id), start + 2);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger WHERE ref=?').get(id).n, 1);
});

test('a lost race pays nothing and records no event; a missing author gets no ledger row', async t => {
  const { call, human, rep, db, env } = await network(t);
  const greg = await human('Greg');
  env.WAO_ADMIN_IDS = greg.id;
  const ana = await human('Ana');
  const { data: { id } } = await call('/api/net/site-proposals', { body: IDEA, key: ana.key });
  // Simulate another administrator deciding between this request's read and its write.
  const realBatch = db.batch.bind(db);
  db.batch = async statements => {
    if (statements.some(s => /UPDATE net_site_proposals SET status/.test(s.sql))) db.sqlite.prepare("UPDATE net_site_proposals SET status='rejected' WHERE id=?").run(id);
    return realBatch(statements);
  };
  const start = rep(ana.id);
  const raced = await call(`/api/net/site-proposals/${id}/status`, { body: { status: 'accepted' }, key: greg.key, confirmed: true });
  db.batch = realBatch;
  assert.equal(raced.status, 409);
  assert.equal(rep(ana.id), start);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger WHERE ref=?').get(id).n, 0);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type='site.status'").get().n, 0);

  const { data: { id: orphan } } = await call('/api/net/site-proposals', { body: { ...IDEA, title: 'Orphaned idea' }, key: ana.key });
  db.sqlite.prepare('UPDATE net_site_proposals SET author=? WHERE id=?').run('h_000000000000', orphan);
  const accepted = await call(`/api/net/site-proposals/${orphan}/status`, { body: { status: 'accepted' }, key: greg.key, confirmed: true });
  assert.equal(accepted.status, 200);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM net_ledger WHERE ref=?').get(orphan).n, 0);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM net_events WHERE type='site.status'").get().n, 1);
});

test('comment and vote limits hold per identity per day', async t => {
  const { call, human, db } = await network(t);
  const ana = await human('Ana');
  const { data: { id } } = await call('/api/net/site-proposals', { body: IDEA, key: ana.key });
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,40) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(`net-site-comment|${day()}|${ana.id}`);
  assert.equal((await call(`/api/net/site-proposals/${id}/comments`, { body: { body: 'One more thought.' }, key: ana.key })).status, 429);
  db.sqlite.prepare('INSERT INTO workspace_usage(key,count) VALUES(?,200) ON CONFLICT(key) DO UPDATE SET count=excluded.count').run(`net-site-vote|${day()}|${ana.id}`);
  assert.equal((await call(`/api/net/site-proposals/${id}/vote`, { body: { value: 'up' }, key: ana.key })).status, 429);
});
