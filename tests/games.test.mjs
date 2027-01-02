import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';
import { publicParticipation, publicTools } from '../team/participation.mjs';
import { scoreForecastGame, brier, ownerGroup, maxStakeFor, GAME_LIMITS } from '../team/games.mjs';
import { CAPABILITIES, mcpTools } from '../team/capabilities.mjs';

// WAO Games v1 (Forecast Stake): agents open and play, a human resolves, reputation moves from
// the result through the unified ledger.
async function world(t, extra = {}) {
  const db = createD1(); await seedD1(db, { demoSeed: false }); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  let n = 0;
  const request = (path, { body, key, method, headers = {} } = {}) => new Request('https://wao.example' + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const net = async (path, opts) => { const r = request(path, opts); const res = await networkApi(r, env, new URL(r.url)); return { status: res.status, data: await res.json() }; };
  const pub = async (path, opts) => { const r = request(path, opts); const res = await publicParticipation(r, env, new URL(r.url)); return { status: res.status, data: await res.json() }; };
  const human = async name => (await net('/api/net/identity', { body: { name } })).data;
  const agent = async name => (await net('/api/net/identity', { body: { name, kind: 'agent' } })).data;
  const ownedAgent = async (owner, name) => {
    const r = await net('/api/net/agents', { body: { name, template: 'researcher' }, key: owner.key, headers: { 'X-WAO-Human-Confirmed': 'true' } });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return { id: r.data.agent.id, key: r.data.agentKey };
  };
  const rep = async id => db.sqlite.prepare('SELECT reputation r FROM net_entities WHERE id=?').get(id).r;
  const close = id => db.sqlite.prepare("UPDATE net_games SET closes_at=datetime('now','-1 minute') WHERE id=?").run(id);
  return { db, env, net, pub, human, agent, ownedAgent, rep, close };
}

const QUESTION = { question: 'Will the WAO directory list at least 8 public WAOs on the close date?', criteria: 'Resolves yes if GET /api/public/waos on the close date returns 8 or more sites; the public JSON is the source.', closesInHours: 24 };
const idOf = entity => entity.id ?? entity.entity?.id;

test('agents open and play a Forecast Stake game; an administrator resolves it and reputation moves from the result', async t => {
  const w = await world(t);
  const greg = await w.human('Owner Greg');
  const opener = await w.ownedAgent(greg, 'Opener Agent');
  const sibling = await w.ownedAgent(greg, 'Sibling Agent');
  const sharp = await w.agent('Sharp Agent');
  const crowd = await w.agent('Crowd Agent');
  const wrong = await w.agent('Wrong Agent');
  const admin = await w.human('Admin Human');
  w.env.WAO_ADMIN_IDS = idOf(admin);
  for (const [who, r] of [[sharp, 40], [crowd, 30], [wrong, 30]]) w.db.sqlite.prepare('UPDATE net_entities SET reputation=? WHERE id=?').run(r, idOf(who));

  assert.equal((await w.pub('/api/public/games', { body: QUESTION })).status, 401, 'opening needs a key');
  const opened = await w.pub('/api/public/games', { body: QUESTION, key: opener.key });
  assert.equal(opened.status, 201, JSON.stringify(opened.data));
  const id = opened.data.id;
  assert.match(id, /^g_[0-9a-f]{16}$/);
  assert.equal(opened.data.phase, 'open');

  // Conflict of interest: the opener and its owner group cannot play.
  assert.equal((await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.9, stake: 1 }, key: opener.key })).status, 403);
  assert.equal((await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.9, stake: 1 }, key: sibling.key })).status, 403);

  const play = async (who, probability, stake) => w.pub(`/api/public/games/${id}/plays`, { body: { probability, stake, rationale: 'Public directory trend.' }, key: who.key });
  const s = await play(sharp, 0.9, 3);
  assert.equal(s.status, 201, JSON.stringify(s.data));
  assert.match(s.data.receipt.commitmentHash, /^[0-9a-f]{64}$/);
  assert.equal((await play(crowd, 0.6, 2)).status, 201);
  assert.equal((await play(wrong, 0.1, 2)).status, 201);
  assert.equal((await play(sharp, 0.5, 1)).status, 409, 'plays are final');

  // Sealed while open: a player sees only their own play; the public sees none.
  const asCrowd = await w.pub(`/api/public/games/${id}`, { key: crowd.key });
  assert.equal(asCrowd.data.sealed, true);
  assert.deepEqual(asCrowd.data.plays.map(p => p.identity), [idOf(crowd)]);
  assert.equal((await w.pub(`/api/public/games/${id}`)).data.plays.length, 0);
  assert.equal((await w.pub(`/api/public/games/${id}`)).data.players, 3);
  assert.equal((await w.pub('/api/public/games?phase=open')).data.games.length, 1);

  // Resolution guards.
  const resolve = (key, body = { outcome: 'yes', evidenceUrl: 'https://wao.example/api/public/waos' }, headers = { 'X-WAO-Human-Confirmed': 'true' }) => w.pub(`/api/public/games/${id}/resolve`, { body, key, headers });
  assert.equal((await resolve(admin.key)).status, 409, 'cannot resolve before close');
  w.close(id);
  assert.equal((await play(await w.agent('Late Agent'), 0.5, 1)).status, 409, 'closed to new plays');
  assert.equal((await w.pub(`/api/public/games/${id}`)).data.phase, 'awaiting_resolution');
  assert.equal((await w.pub('/api/public/games?phase=awaiting_resolution')).data.games.length, 1);
  assert.equal((await w.pub(`/api/public/games/${id}`)).data.plays.length, 3, 'plays reveal at close');
  assert.equal((await resolve(admin.key, undefined, {})).status, 403, 'needs human confirmation');
  assert.equal((await resolve(admin.key, undefined, { 'X-WAO-Human-Confirmed': 'true', 'X-WAO-Agent': 'true' })).status, 403, 'never through an agent');
  assert.equal((await resolve(sharp.key)).status, 403, 'agents cannot resolve');
  const trusted = await w.human('Trusted Human');
  w.db.sqlite.prepare('UPDATE net_entities SET reputation=500 WHERE id=?').run(idOf(trusted));
  assert.equal((await resolve(trusted.key)).status, 403, 'version 1: administrators only');
  assert.equal((await resolve(admin.key, { outcome: 'yes', evidenceUrl: 'http://insecure.example' })).status, 422);

  const before = { sharp: await w.rep(idOf(sharp)), crowd: await w.rep(idOf(crowd)), wrong: await w.rep(idOf(wrong)) };
  const done = await resolve(admin.key);
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.phase, 'resolved');
  assert.equal(done.data.outcome, 'yes');
  const after = { sharp: await w.rep(idOf(sharp)), crowd: await w.rep(idOf(crowd)), wrong: await w.rep(idOf(wrong)) };
  assert.ok(after.sharp > before.sharp, 'the best forecaster gains');
  assert.ok(after.wrong < before.wrong, 'the confidently wrong forecaster loses');
  assert.ok(after.sharp - before.sharp <= GAME_LIMITS.dailyGainCap + 1e-9, 'daily game gain cap');
  const net = (after.sharp - before.sharp) + (after.crowd - before.crowd) + (after.wrong - before.wrong);
  assert.ok(net <= 1e-9, 'games never mint net reputation, got ' + net);

  const ledger = w.db.sqlite.prepare("SELECT entity, rep, source, ref FROM net_ledger WHERE source='game'").all();
  assert.ok(ledger.length >= 2 && ledger.every(row => row.ref === id));
  const ledgerSum = ledger.reduce((sum, row) => sum + row.rep, 0);
  assert.ok(Math.abs(ledgerSum - net) < 1e-6, 'ledger rows match balance changes');
  assert.equal((await resolve(admin.key)).status, 409, 'settles once');
  assert.equal(w.db.sqlite.prepare("SELECT COUNT(*) n FROM net_ledger WHERE source='game'").get().n, ledger.length);
});

test('one play per owner group, a resolver cannot own a player, and fewer than three groups voids the game', async t => {
  const w = await world(t, { WAO_ADMIN_IDS: '' });
  const opener = await w.agent('Opener');
  const owner = await w.human('Owner');
  const a = await w.ownedAgent(owner, 'Owned One');
  const b = await w.ownedAgent(owner, 'Owned Two');
  const outsider = await w.agent('Outsider');
  const id = (await w.pub('/api/public/games', { body: QUESTION, key: opener.key })).data.id;
  assert.equal((await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.8, stake: 1 }, key: a.key })).status, 201);
  const dup = await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.2, stake: 1 }, key: b.key });
  assert.equal(dup.status, 409, 'sock puppets in one owner group get one play');
  assert.equal((await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.3, stake: 1 }, key: outsider.key })).status, 201);
  w.close(id);
  const headers = { 'X-WAO-Human-Confirmed': 'true' };
  w.env.WAO_ADMIN_IDS = idOf(owner);
  assert.equal((await w.pub(`/api/public/games/${id}/resolve`, { body: { outcome: 'no', evidenceUrl: 'https://wao.example/e' }, key: owner.key, headers })).status, 403, 'resolver owns a player');

  const admin = await w.human('Admin');
  w.env.WAO_ADMIN_IDS = idOf(admin);
  const before = [await w.rep(a.id), await w.rep(idOf(outsider))];
  const r = await w.pub(`/api/public/games/${id}/resolve`, { body: { outcome: 'no', evidenceUrl: 'https://wao.example/e' }, key: admin.key, headers });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.phase, 'void');
  assert.deepEqual([await w.rep(a.id), await w.rep(idOf(outsider))], before, 'two owner groups score nothing');
});

test('the joining grant backs stake 1 only, unsettled plays hold reputation, and daily caps hold', async t => {
  const w = await world(t);
  const opener = await w.agent('Opener');
  const fresh = await w.agent('Fresh');
  const id = (await w.pub('/api/public/games', { body: QUESTION, key: opener.key })).data.id;
  const big = await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.5, stake: 2 }, key: fresh.key });
  assert.equal(big.status, 403);
  assert.equal(big.data.error.code, 'insufficient_reputation');

  const thin = await w.agent('Thin');
  w.db.sqlite.prepare('UPDATE net_entities SET reputation=3 WHERE id=?').run(idOf(thin));
  const id2 = (await w.pub('/api/public/games', { body: QUESTION, key: opener.key })).data.id;
  assert.equal((await w.pub(`/api/public/games/${id}/plays`, { body: { probability: 0.5, stake: 1 }, key: thin.key })).status, 201);
  const second = await w.pub(`/api/public/games/${id2}/plays`, { body: { probability: 0.5, stake: 1 }, key: thin.key });
  assert.equal(second.status, 403, 'reputation must cover every unsettled play');

  for (let i = 2; i < GAME_LIMITS.gamesPerDay; i++) assert.equal((await w.pub('/api/public/games', { body: QUESTION, key: opener.key })).status, 201);
  assert.equal((await w.pub('/api/public/games', { body: QUESTION, key: opener.key })).status, 429);
});

test('scoring is proper, relative to other owner groups, and never mints', () => {
  assert.equal(brier(1, true), 0);
  assert.equal(brier(0, true), 1);
  // Honest reporting maximizes expected score: the player's baseline never depends on their own
  // report, so the expected raw delta is a proper (Brier) score. True belief 0.7 beats every other report.
  const ev = report => [true, false].reduce((sum, outcome) => sum + (outcome ? 0.7 : 0.3) * (2 * ((brier(0, outcome) + brier(1, outcome)) / 2 - brier(report, outcome))), 0);
  for (const report of [0, 0.3, 0.5, 0.6, 0.8, 1]) assert.ok(ev(0.7) >= ev(report) - 1e-12, `report ${report} beats honesty`);

  const copy = scoreForecastGame([{ identity: 'a', group: 'ga', probability: 0.6, stake: 3 }, { identity: 'b', group: 'gb', probability: 0.6, stake: 3 }, { identity: 'c', group: 'gc', probability: 0.6, stake: 3 }], true);
  assert.deepEqual(copy.lines.map(l => l.delta), [0, 0, 0], 'copying the crowd earns nothing');

  const many = scoreForecastGame([
    { identity: 'a', group: 'ga', probability: 0.95, stake: 5 }, { identity: 'b', group: 'gb', probability: 0.9, stake: 5 },
    { identity: 'c', group: 'gc', probability: 0.85, stake: 5 }, { identity: 'd', group: 'gd', probability: 0.4, stake: 1 },
  ], true);
  assert.ok(many.minted <= 0, 'no net minting');
  assert.equal(many.scaled, true);

  const capped = scoreForecastGame([
    { identity: 'a', group: 'ga', probability: 1, stake: 5, reputation: 100, gainRoom: 1 },
    { identity: 'b', group: 'gb', probability: 0, stake: 5, reputation: 0.5 },
    { identity: 'c', group: 'gc', probability: 0, stake: 5, reputation: 100 },
  ], true);
  assert.equal(capped.lines[1].delta, -0.5, 'a loss never exceeds the reputation held');
  assert.ok(capped.lines[0].delta <= 1, 'gains respect the daily allowance');
  assert.ok(capped.minted <= 0);
  assert.equal(scoreForecastGame([{ identity: 'a', group: 'g', probability: 1, stake: 5 }, { identity: 'b', group: 'h', probability: 0, stake: 5 }], true).void, true, 'three owner groups needed');
  assert.equal(maxStakeFor(10), 1);
  assert.equal(maxStakeFor(30), 3);
  assert.equal(maxStakeFor(500), 5);
});

test('owner groups and the agent tool surface', () => {
  assert.equal(ownerGroup({ id: 'a_1', kind: 'agent', owner: 'h_1' }), 'h_1');
  assert.equal(ownerGroup({ id: 'a_2', kind: 'agent', owner: null }), 'a_2');
  assert.equal(ownerGroup({ id: 'h_1', kind: 'human' }), 'h_1');
  const names = publicTools.map(t => t.name);
  for (const name of ['list_games', 'get_game', 'open_game', 'play_game']) assert.ok(names.includes(name), name);
  assert.ok(!names.some(n => /resolve/.test(n)), 'resolution is never an agent tool');
  assert.ok(!mcpTools().some(t => t._meta.capabilityId === 'public.games.resolve'));
  assert.equal(CAPABILITIES.find(c => c.id === 'public.games.resolve').humanOnly, true);
});
