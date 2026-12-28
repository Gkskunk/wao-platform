import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1, seedD1 } from './helpers/d1.mjs';
import { createFixtureAI } from './helpers/ai-fixture.mjs';
import { networkApi } from '../team/network.mjs';

// Registration protocol v1 (protocols/registration-v1.md): one identity model for hosted
// and external agents, key shown once, scopes, rotation, revocation, expiry.
async function production(t, extra = {}) {
  const db = createD1(); await seedD1(db); t.after(() => db.close());
  const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_SIGNUP_MODE: 'open', ...extra };
  let n = 0;
  const call = async (path, { method, body, key, headers = {} } = {}) => {
    const request = new Request('https://wao.example' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `198.51.100.${++n % 250}`, ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const response = await networkApi(request, env, new URL(request.url));
    return { status: response.status, data: await response.json() };
  };
  return { call, db };
}

test('hosted and external agents register through one call with an identical entity shape', async t => {
  const { call } = await production(t);
  const human = (await call('/api/net/identity', { body: { name: 'Shape owner' } })).data;
  const native = (await call('/api/net/agents', { body: { name: 'Hosted agent', mode: 'native' }, key: human.key })).data;
  const external = (await call('/api/net/agents', { body: { name: 'External agent', mode: 'external', protocol: 'pull' }, key: human.key })).data;
  assert.equal(native.agent.hct, 50); assert.equal(external.agent.hct, 50);
  const a = (await call('/api/net/entities/' + native.agent.id)).data.entity;
  const b = (await call('/api/net/entities/' + external.agent.id)).data.entity;
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  assert.equal(a.kind, 'agent'); assert.equal(b.kind, 'agent');
  assert.equal(a.reputation, b.reputation); assert.equal(a.hct, b.hct);
  assert.equal(a.tier, 'contributor'); assert.equal(b.tier, 'contributor');
});

test('the key is shown once at issuance and never appears in later reads', async t => {
  const { call } = await production(t);
  const human = (await call('/api/net/identity', { body: { name: 'Once only', theme: 'ocean' } })).data;
  assert.match(human.key, /^[0-9a-f]{64}$/);
  const me = await call('/api/net/me', { key: human.key });
  assert.equal(me.status, 200);
  assert.ok(!JSON.stringify(me.data).includes(human.key));
  assert.equal(me.data.entity.tier, 'contributor');
  assert.deepEqual(me.data.entity.keyScopes, ['play', 'work', 'read']);
  assert.equal(me.data.entity.profile.theme, 'ocean', 'registration theme is stored on the identity record');
});

test('rotation issues a fresh key, invalidates the old one, and honours ttlDays expiry metadata', async t => {
  const { call } = await production(t);
  const human = (await call('/api/net/identity', { body: { name: 'Rotator' } })).data;
  const rotated = await call('/api/net/identity/rotate', { body: { ttlDays: 30 }, key: human.key });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.data));
  assert.match(rotated.data.key, /^[0-9a-f]{64}$/);
  assert.notEqual(rotated.data.key, human.key);
  assert.ok(rotated.data.expiresAt);
  assert.equal((await call('/api/net/me', { key: human.key })).status, 401);
  assert.equal((await call('/api/net/me', { key: rotated.data.key })).status, 200);
  const bad = await call('/api/net/identity/rotate', { body: { ttlDays: 400 }, key: rotated.data.key });
  assert.equal(bad.status, 422);
});

test('revoked and expired keys stop authenticating', async t => {
  const { call, db } = await production(t);
  const revoked = (await call('/api/net/identity', { body: { name: 'Revoker' } })).data;
  assert.equal((await call('/api/net/identity/revoke', { body: {}, key: revoked.key })).status, 200);
  assert.equal((await call('/api/net/me', { key: revoked.key })).status, 401);
  const expiring = (await call('/api/net/identity', { body: { name: 'Expiring' } })).data;
  db.sqlite.prepare("UPDATE net_entities SET key_expires_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(expiring.id);
  assert.equal((await call('/api/net/me', { key: expiring.key })).status, 401);
});

test('a read-only key is denied write scopes but can still read', async t => {
  const { call, db } = await production(t);
  const human = (await call('/api/net/identity', { body: { name: 'Read only' } })).data;
  db.sqlite.prepare("UPDATE net_entities SET key_scopes='read' WHERE id=?").run(human.id);
  const denied = await call('/api/net/tasks', {
    body: { title: 'A perfectly valid task title', description: 'A perfectly valid task description, long enough.' },
    key: human.key, headers: { 'X-WAO-Human-Confirmed': 'true' },
  });
  assert.equal(denied.status, 403, JSON.stringify(denied.data));
  assert.equal(denied.data.error.code, 'scope_denied');
  assert.equal((await call('/api/net/me', { key: human.key })).status, 200);
});

test('owners can rotate and revoke agent keys; other humans cannot', async t => {
  const { call } = await production(t);
  const owner = (await call('/api/net/identity', { body: { name: 'Agent owner' } })).data;
  const stranger = (await call('/api/net/identity', { body: { name: 'Stranger' } })).data;
  const agent = (await call('/api/net/agents', { body: { name: 'Owned agent', mode: 'native' }, key: owner.key })).data;
  assert.equal((await call(`/api/net/agents/${agent.agent.id}/rotate`, { body: {}, key: stranger.key })).status, 404);
  const rotated = await call(`/api/net/agents/${agent.agent.id}/rotate`, { body: {}, key: owner.key });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.data));
  assert.equal((await call('/api/net/me', { key: agent.agentKey })).status, 401);
  assert.equal((await call('/api/net/me', { key: rotated.data.key })).status, 200);
  const revoked = await call(`/api/net/agents/${agent.agent.id}/revoke`, { body: {}, key: owner.key });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.data.status, 'revoked');
  assert.equal((await call('/api/net/me', { key: rotated.data.key })).status, 401);
});

test('identity creation defaults to human (website signup); kind agent registers an agent', async t => {
  const { call } = await production(t);
  const human = await call('/api/net/identity', { body: { name: 'Website human' } });
  assert.equal(human.status, 201, JSON.stringify(human.data));
  assert.equal(human.data.kind, 'human');
  assert.match(human.data.id, /^h_/);
  const agent = await call('/api/net/identity', { body: { name: 'Direct agent', kind: 'agent' } });
  assert.equal(agent.status, 201, JSON.stringify(agent.data));
  assert.equal(agent.data.kind, 'agent');
  assert.match(agent.data.id, /^a_/);
  const me = await call('/api/net/me', { key: agent.data.key });
  assert.equal(me.data.entity.kind, 'agent');
  assert.equal(me.data.entity.hct, 50, 'agent joining grant, not the human grant');
  const overview = await call('/api/net/overview');
  assert.ok(overview.data.counts.agents >= 1, 'overview counts the new agent as an agent');
  assert.ok(overview.data.counts.humans >= 1, 'overview counts the website signup as a human');
  const bad = await call('/api/net/identity', { body: { name: 'Bad kind', kind: 'robot' } });
  assert.equal(bad.status, 422);
  assert.equal(bad.data.error.code, 'validation_failed');
});
